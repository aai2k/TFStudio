"""Compare headless Appearance results and call times for two TFStudio executables."""

import argparse
import base64
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
from time import perf_counter
import zlib

APP = Path(__file__).resolve().parents[1] / "app"
CUBE = APP / "node_modules/occt-import-js/test/testfiles/cube-units/cube-mm.step"


def pixels(image, quality):
    """Both encoders write sRGB, 8-bit RGBA and unfiltered scanlines. Deflate can vary."""
    data = base64.b64decode(image.pop("pngBase64"), validate=True)
    assert image == dict(width=64, height=48, quality=quality, backend="cpu"), image
    assert data.startswith(bytes.fromhex("89504e470d0a1a0a"))
    chunks = {}
    offset = 8
    while offset < len(data):
        length, kind = struct.unpack_from(">I4s", data, offset)
        end = offset + 8 + length
        assert zlib.crc32(data[offset + 4:end]) == int.from_bytes(data[end:end + 4], "big")
        chunks.setdefault(kind, bytearray()).extend(data[offset + 8:end])
        offset = end + 4
    assert chunks[b"IHDR"] == struct.pack(">IIBBBBB", 64, 48, 8, 6, 0, 0, 0)
    assert chunks[b"sRGB"] == b"\0" and chunks[b"IEND"] == b""
    rows = zlib.decompress(chunks[b"IDAT"])
    stride = 1 + 4 * image["width"]
    assert len(rows) == stride * image["height"] and not any(rows[::stride])
    return b"".join(rows[i + 1:i + stride] for i in range(0, len(rows), stride))


def run(tf, error_type):
    design = tf.new_design("Appearance")
    design.stack("(HL)^4 H")
    start = perf_counter()
    coatings = tf.list_appearance_coatings()
    yield "coatings", coatings, perf_counter() - start
    scenes = [
        dict(quality="draft", surround="dark", sample_tilt_deg=15, reflection_only=True),
        dict(quality="balanced", surround="studio", shape="b6", exterior_medium="H2O"),
        dict(quality="high", surround="room", assignments={"rim": coatings[0]["id"]}),
        dict(quality="draft", surround="softbox", step_path=CUBE, assignments={"1": "front", "3": "ground"}),
    ]
    for options in scenes:
        start = perf_counter()
        image = design.render_appearance(width=64, height=48, **options)
        elapsed = perf_counter() - start
        label = f"{options['quality']} {options['surround']}" + (" STEP" if "step_path" in options else "")
        yield label, pixels(image, options["quality"]), elapsed
    for options in [dict(shape="cad"), dict(assignments={"unknown": "front"})]:
        start = perf_counter()
        try:
            design.render_appearance(**options)
        except error_type as error:
            yield "invalid " + next(iter(options)), str(error), perf_counter() - start
        else:
            raise AssertionError(f"Expected a refusal for {options}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(APP / "src-tauri/script-runtime/source/python"))
    import tfstudio

    results = []
    for exe in (args.reference, args.candidate):
        with TemporaryDirectory() as folder:
            (Path(folder) / "Materials").mkdir()
            with tfstudio.TFStudio(exe=exe.resolve(), data_dir=folder) as tf:
                results.append(list(run(tf, tfstudio.TFStudioError)))
    print(f"{'Call':24} {'Reference':>10} {'Candidate':>10}")
    for (name, expected, before), (_, actual, after) in zip(*results):
        print(f"{name:24} {before * 1000:7.0f} ms {after * 1000:7.0f} ms")
        if isinstance(expected, bytes):
            changed = sum(a != b for a, b in zip(expected, actual))
            assert not changed, f"{name} differs in {changed} RGBA channels"
        else:
            assert actual == expected, f"{name} differs between builds"
    print(f"Matched {len(results[0][0][1])} coatings, PNG metadata, RGBA pixels and errors.")


if __name__ == "__main__":
    main()
