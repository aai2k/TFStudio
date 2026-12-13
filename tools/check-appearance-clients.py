"""Check Script Console, Python and MCP against a TFStudio build with the appearance renderer staged."""

import argparse
import base64
from contextlib import contextmanager
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Timer

SOURCE = Path(__file__).resolve().parents[1] / "app/src-tauri/script-runtime/source"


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


def check_javascript(node, calls, design, coatings, image):
    script = """
        const entries = tf.listAppearanceCoatings();
        if (!entries[0].id) throw Error('Expected built-in coatings');
        const result = tf.design.copy().renderAppearance({
            width: 32, height: 24, quality: 'draft', sampleTiltDeg: 15, reflectionOnly: true,
            assignments: {rim: 'front'}, exteriorMedium: 'H2O'
        });
        if (!result.pngBase64) throw Error('Expected a PNG');
    """
    command = [node, SOURCE / "javascript/runner.mjs"]
    with process(command) as child:
        send(child, {"text": script, "fileName": "appearance.js", "design": design})
        send(child, calls.info)
        for name, expected in [("listAppearanceCoatings", coatings), ("renderAppearance", image)]:
            request = json.loads(child.stdout.readline())
            assert request.get("call") == name, request
            result = calls._call(name, *request["args"])
            assert result == expected, name
            send(child, {"id": request["id"], "result": result})
        end = json.loads(child.stdout.readline())
        assert end == {"end": {}}, end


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
    parser.add_argument("--node", default="node", help="Node.js executable for the Script Console")
    args = parser.parse_args()
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(SOURCE / "python"))
    import tfstudio

    with TemporaryDirectory() as folder:
        (Path(folder) / "Materials").mkdir()
        with tfstudio.TFStudio(exe=args.exe.resolve(), data_dir=folder) as tf:
            coatings, image = check_clients(args.node, folder, tf)
        check_mcp(args.exe.resolve(), Path(folder) / "Appearance.tfs", coatings, image)
        print("Python, JavaScript and MCP returned the same appearance PNG and built-in coatings.")


def check_clients(node, folder, tf):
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
    check_javascript(node, tf._calls, design._data, coatings, image)
    return coatings, image


if __name__ == "__main__":
    main()
