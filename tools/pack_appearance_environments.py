"""Pack the 4K source EXRs for Coating Appearance. Requires numpy and OpenEXR."""

import argparse
import gzip
from hashlib import md5
from pathlib import Path

import numpy as np
import OpenEXR


ASSETS = {
    # Lebombo by Greg Zaal, CC0. https://polyhaven.com/a/lebombo
    'room': ('1815ec076ba2f6a07ebe9ef3a04244b1', .35),
    # Studio Small 09 by Sergej Majboroda, CC0. https://polyhaven.com/a/studio_small_09
    'studio': ('0e5684ac996f76f32a5658afb0d2e13a', .24),
}
LEVELS = {'draft': 8, 'balanced': 4, 'high': 1}
OUTPUT = Path(__file__).resolve().parents[1] / 'app/src/features/coatingAppearance/environments'


def load_capture(path, preset):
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


def pack(preset, path):
    image = load_capture(path, preset)
    height, width, _ = image.shape
    for level, block in LEVELS.items():
        # Filter radiance before encoding so direct lights survive the smaller maps.
        level_image = image.reshape(height // block, block, width // block, block, 3).mean(axis=(1, 3))
        pixels = rgb9e5(level_image)
        # Store horizontal differences modulo 2**32 to improve gzip compression.
        pixels[:, 1:] -= pixels[:, :-1]
        # A custom extension lets the reader handle gzip independently of HTTP headers.
        destination = OUTPUT / f'{preset}-{level}.rgb9e5'
        destination.write_bytes(gzip.compress(pixels.tobytes(), compresslevel=9, mtime=0))
        print(f'{destination.name} {level_image.shape[1]}x{level_image.shape[0]} {destination.stat().st_size:,} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('room', type=Path, help='Lebombo 4K EXR from Poly Haven')
    parser.add_argument('studio', type=Path, help='Studio Small 09 4K EXR from Poly Haven')
    args = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True)
    pack('room', args.room)
    pack('studio', args.studio)
