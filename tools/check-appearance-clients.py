"""Compare Appearance results from Python, MCP and an optional desktop console run."""

import argparse
import base64
from contextlib import contextmanager
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Timer
from time import monotonic, sleep

SOURCE = Path(__file__).resolve().parents[1] / "app/src-tauri/script-runtime/source"


@contextmanager
def temporary_data():
    folder = TemporaryDirectory()
    try:
        yield Path(folder.name)
    finally:
        # WebView2 can keep the profile cache open briefly after the host exits.
        deadline = monotonic() + 10
        while True:
            try:
                folder.cleanup()
                break
            except OSError as error:
                # Cache files may still be locked or created during removal.
                if getattr(error, "winerror", None) not in (5, 32, 145) or monotonic() >= deadline:
                    raise
                sleep(0.1)


def send(child, message):
    child.stdin.write(json.dumps(message).encode("ascii") + b"\n")
    child.stdin.flush()


@contextmanager
def process(command):
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
        timeout = Timer(60, child.kill)
        timeout.start()
        try:
            yield child
        finally:
            timeout.cancel()
            child.kill()


def check_mcp(exe, design_path, coatings, image):
    with process([exe, "--mcp", "--data", design_path.parent]) as child:
        def request(number, method, **params):
            send(child, dict(jsonrpc="2.0", id=number, method=method, params=params))
            reply = json.loads(child.stdout.readline())
            assert reply["id"] == number and "result" in reply, reply
            assert not reply["result"].get("isError"), reply
            return reply["result"]

        request(1, "initialize", protocolVersion="2025-11-25", capabilities={},
                clientInfo=dict(name="appearance-test", version="1"))
        send(child, dict(jsonrpc="2.0", method="notifications/initialized"))
        items = request(2, "tools/call", name="listAppearanceCoatings", arguments={})
        assert items["structuredContent"]["coatings"] == coatings
        opened = request(3, "tools/call", name="openDesign", arguments={"path": str(design_path)})
        design_id = json.loads(opened["content"][0]["text"])["designId"]
        options = dict(designId=design_id, width=32, height=24, quality="draft", sampleTiltDeg=15, reflectionOnly=True)
        options["assignments"] = {"rim": "front"}
        options["exteriorMedium"] = "H2O"
        result = request(4, "tools/call", name="renderAppearance", arguments=options)
        assert result["structuredContent"]["designId"] == design_id
        pictures = [item for item in result["content"] if item["type"] == "image"]
        assert pictures == [dict(type="image", mimeType="image/png", data=image["pngBase64"])]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("--console-result", type=Path, help="Output of drive-app/check-appearance-console.js")
    args = parser.parse_args()
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(SOURCE / "python"))
    import tfstudio

    with temporary_data() as folder:
        os.environ["TFSTUDIO_USER_DATA_DIR"] = str(folder / "profile")
        (folder / "Materials").mkdir()
        with tfstudio.TFStudio(exe=args.exe.resolve(), data_dir=folder) as tf:
            coatings, image = check_python(folder, tf)
        check_mcp(args.exe.resolve(), folder / "Appearance.tfs", coatings, image)
        clients = "Python and MCP"
        if args.console_result:
            result = json.loads(args.console_result.read_text(encoding="utf-8"))
            assert result["coatings"] == coatings, "Script Console coatings differ"
            assert result["image"] == image, "Script Console image differs"
            clients = "Python, the WebView Script Console and MCP"
        print(f"{clients} returned the same appearance PNG and built-in coatings.")


def check_python(folder, tf):
    coatings = tf.list_appearance_coatings()
    assert coatings and all(item["id"] and item["name"] for item in coatings)
    design = tf.new_design("Appearance")
    design.stack("(HL)^4 H")
    design.exit_medium = "BK7"
    design.save(Path(folder) / "Appearance.tfs")
    options = dict(width=32, height=24, quality="draft", sample_tilt_deg=15, reflection_only=True)
    options["assignments"] = {"rim": "front"}
    air = design.render_appearance(**options)
    assert design.render_appearance(exterior_medium="Air", **options) == air
    options["exterior_medium"] = "H2O"
    image = design.render_appearance(**options)
    assert image["pngBase64"] != air["pngBase64"]
    assert design.exit_medium == "BK7"
    assert (image["width"], image["height"], image["backend"], image["quality"]) == (32, 24, "cpu", "draft")
    png = base64.b64decode(image["pngBase64"], validate=True)
    assert png[:8] == bytes.fromhex("89504e470d0a1a0a")
    target = Path(folder) / "Appearance.png"
    saved = design.render_appearance(path=target, **options)
    assert Path(saved["path"]) == target and "pngBase64" not in saved and target.read_bytes() == png
    return coatings, image


if __name__ == "__main__":
    main()
