"""Pack Appearance Simulator surrounds. The photographic presets also require OpenEXR."""

import argparse
import gzip
from hashlib import md5
from pathlib import Path

import numpy as np


ASSETS = {
    # Lebombo by Greg Zaal, CC0. https://polyhaven.com/a/lebombo
    'room': ('1815ec076ba2f6a07ebe9ef3a04244b1', .35),
    # Studio Small 09 by Sergej Majboroda, CC0. https://polyhaven.com/a/studio_small_09
    'studio': ('0e5684ac996f76f32a5658afb0d2e13a', .24),
}
LEVELS = {'draft': 8, 'balanced': 4, 'high': 1}
OUTPUT = Path(__file__).resolve().parents[1] / 'app/src/features/coatingAppearance/environments'


def load_capture(path, preset):
    import OpenEXR

    expected, gain = ASSETS[preset]
    if md5(path.read_bytes(), usedforsecurity=False).hexdigest() != expected:
        raise ValueError(f'{path} does not match the 4K Poly Haven EXR')
    image = OpenEXR.File(str(path)).channels()['RGB'].pixels.astype(np.float32)
    if image.shape != (2048, 4096, 3) or not np.isfinite(image).all():
        raise ValueError(f'Invalid panorama in {path}')
    # One scalar exposure per capture places diffuse surfaces near middle gray.
    # Negative RGB noise cannot represent emitted radiance.
    image = np.maximum(0, image * gain)
    if preset == 'studio':
        # Studio uses measured Rec. 709 luminance as a spectrally neutral fixture.
        image = np.broadcast_to((image @ np.array([.2126, .7152, .0722], dtype=np.float32))[..., None], image.shape)
    return image


def rgb9e5(rgb):
    peak = rgb.max(axis=-1)
    if np.max(peak) > 65024:
        raise ValueError('Capture exceeds the radiance range of RGB9_E5')
    # OpenGL ES 3.0 shared-exponent encoding, exponent bias 15 and 9-bit mantissas.
    exponent = np.maximum(np.frexp(peak)[1] + 15, 0).astype(np.int32)
    scale = np.ldexp(np.ones_like(peak), 24 - exponent)
    # Keep seven significant bits for storage. Relative rounding stays below 0.8%
    # in the brightest channel, and the light sources retain their original range.
    exponent += (np.floor(peak * scale / 4 + .5) >= 128).astype(np.int32)
    scale = np.ldexp(np.ones_like(peak), 24 - exponent)
    values = np.floor(rgb * scale[..., None] / 4 + .5).astype(np.uint32) << 2
    return ((exponent.astype(np.uint32) << 27) | values[..., 0] | (values[..., 1] << 9) |
            (values[..., 2] << 18)).astype('<u4', copy=False)


def softbox_studio():
    """Linear radiance of the four softboxes and diffuse fills used for the coated crown."""
    az = ((np.arange(4096, dtype=np.float32)[None, :] + .5) / 4096 - .5) * 360
    el = (.5 - (np.arange(2048, dtype=np.float32)[:, None] + .5) / 2048) * 180

    def offset(center):
        return (az - center + 180) % 360 - 180

    def edge(distance):
        return 1 / (1 + np.exp(-np.clip(distance, -80, 80)))

    def panel(x, y, half_size, softness, power):
        w, h = half_size
        return power * edge((w - np.abs(offset(x))) / softness) * edge((h - np.abs(el - y)) / softness)

    def glow(x, y, w, h, power):
        return power * np.exp(-((offset(x) / w) ** 2 + ((el - y) / h) ** 2))

    backdrop = .018 + .035 * np.exp(-((el + 7) / 40) ** 2) + glow(-148, -20, 32, 28, .09)
    lights = (panel(-43, 21, (24, 24), 2.4, 1.8) + panel(72, 10, (7, 43), 1.2, 2.6)
              + panel(143, 52, (40, 9), 2, 2.8) + panel(-121, 18, (8, 37), 2, 1.3)
              + glow(-8, 72, 80, 40, 1.4) + glow(45, -38, 26, 10, .65) + glow(-120, -30, 45, 24, .34))
    # All longitudes meet at the pole. Beyond the highest fill's center,
    # fade the azimuth variation to zero while preserving each row's mean.
    t = np.clip((np.abs(el) - 72) / (90 - 72), 0, 1)
    blend = t * t * (3 - 2 * t)
    for field in (backdrop, lights):
        field += blend * (field.mean(axis=1, keepdims=True) - field)
    return np.stack([backdrop * tint + lights for tint in (.82, .96, 1.24)], axis=-1)


def encode_rows(pixels, preset):
    """Rearrange the existing RGB9_E5 bits before gzip. See environmentMaps.ts."""
    if np.any(pixels & ((3 << 18) | (3 << 9) | 3)):
        raise ValueError('Expected seven significant bits per mantissa')
    red, green, blue = [((pixels >> shift) & 127).astype(np.uint8) for shift in (2, 11, 20)]
    exponent = (pixels >> 27).astype(np.uint8)
    if preset == 'studio':
        if np.any(red != green) or np.any(blue != green) or np.any((exponent > 0) & (green < 64)):
            raise ValueError('Studio must contain normalized grayscale texels')
        # A normalized mantissa spans 64..127, so adjacent exponents meet without a gap.
        level = (exponent.astype(np.uint16) << 6) + green
        level[:, 1:] -= level[:, :-1]
        # Zigzag the signed differences so the upper byte is usually zero.
        code = (level << 1) ^ -(level >> 15)
        return code.astype(np.uint8).tobytes() + (code >> 8).astype(np.uint8).tobytes()

    # Store color differences relative to green, then horizontal deltas modulo 256.
    # Exponents change rarely, so group them at the end of each scanline.
    color = np.stack((red - green, green, blue - green), axis=-1)
    color[:, 1:] -= color[:, :-1]
    exponent[:, 1:] -= exponent[:, :-1]
    return np.concatenate((color.reshape(len(pixels), -1), exponent), axis=1).tobytes()


def pack(preset, image):
    height, width, _ = image.shape
    for level, block in LEVELS.items():
        # Filter radiance before encoding so direct lights survive the smaller maps.
        level_image = image.reshape(height // block, block, width // block, block, 3).mean(axis=(1, 3))
        data = encode_rows(rgb9e5(level_image), preset)
        # A custom extension lets the reader handle gzip independently of HTTP headers.
        destination = OUTPUT / f'{preset}-{level}.rgb9e5'
        destination.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
        print(f'{destination.name} {level_image.shape[1]}x{level_image.shape[0]} {destination.stat().st_size:,} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('room', nargs='?', type=Path, help='Lebombo 4K EXR from Poly Haven')
    parser.add_argument('studio', nargs='?', type=Path, help='Studio Small 09 4K EXR from Poly Haven')
    args = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True)
    if bool(args.room) != bool(args.studio):
        parser.error('Supply both photographic EXRs, or omit both to generate just the softbox studio.')
    if args.room:
        pack('room', load_capture(args.room, 'room'))
        pack('studio', load_capture(args.studio, 'studio'))
    pack('softbox', softbox_studio())
