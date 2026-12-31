"""Check the staged or installed executable with isolated data and no Node on PATH."""

import argparse
import ctypes
from ctypes import wintypes
import json
from math import isclose
import os
from pathlib import Path
from shutil import copyfile
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory, TemporaryFile
from time import monotonic, sleep
from zipfile import ZipFile


REPO = Path(__file__).resolve().parents[1]


def headless(exe, mode, data, env, messages):
    run = subprocess.run(
        [exe, mode, "--data", data],
        cwd=data.parent,
        env=env,
        input="".join(json.dumps(message) + "\n" for message in messages).encode(),
        capture_output=True,
        timeout=30,
    )
    if run.returncode:
        raise RuntimeError(f"{mode} exited with {run.returncode}: {run.stderr.decode(errors='replace')}")
    return [json.loads(line) for line in run.stdout.splitlines()]


def check_api(exe, data, env):
    hello, reply = headless(exe, "--api", data, env, [{"id": 1, "call": "rehearsalUnknownCall", "args": []}])
    if hello.get("hello") != "tfstudio-api" or hello.get("protocol") != 1 or "spectrum" not in hello.get("calls", []):
        raise RuntimeError(f"Unexpected API hello: {hello}")
    if reply.get("id") != 1 or "unknown call" not in reply.get("error", {}).get("message", ""):
        raise RuntimeError(f"Unexpected API reply: {reply}")


def api_result(exe, data, env, call, args):
    _, reply = headless(exe, "--api", data, env, [{"id": call, "call": call, "args": args}])
    if reply.get("id") != call or "result" not in reply:
        raise RuntimeError(f"Unexpected {call} reply: {reply}")
    return reply["result"]


def check_design_roundtrip(exe, data, env):
    source = REPO / "crates/tf-optics/tests/data/spectra.json"
    records = json.loads(source.read_text(encoding="utf-8"))["designs"]
    reference = next(record for record in records if record["fixture"] == "builtin-bare-ids-qw-mirror")
    source_fixture = REPO / "crates/tf-design/tests/data/designs" / reference["file"]
    fixture = data / source_fixture.name
    copyfile(source_fixture, fixture)
    design = api_result(exe, data, env, "openDesign", [str(fixture)])
    saved = data / "Saved mirror.tfs"
    api_result(exe, data, env, "saveDesign", [design, str(saved)])
    reopened = api_result(exe, data, env, "openDesign", [str(saved)])
    if reopened["frontLayers"] != design["frontLayers"]:
        raise RuntimeError("The reference mirror's layers changed after saving and reopening it")

    grid = {**reference["grid"], "angles": reference["angles_deg"]}
    spectrum = api_result(exe, data, env, "spectrum", [reopened, grid])
    mode = reference["eval_mode"]
    if spectrum["evalMode"] != mode or spectrum["lambda"] != reference["wavelengths_nm"]:
        raise RuntimeError("Unexpected evaluation mode or wavelength grid for the reference mirror")
    for angle, curves in reference["modes"][mode].items():
        for curve in ("R", "T", "A"):
            expected = curves[curve]
            actual = spectrum["angles"][angle][curve]
            if len(actual) != len(expected) or not all(
                isclose(a, b, rel_tol=0, abs_tol=1e-13) for a, b in zip(actual, expected)
            ):
                raise RuntimeError(f"The reference mirror's {curve} curve differs at {angle} degrees")
    print("Passed packaged design open, save, reopen and spectrum comparison")


def check_mcp(exe, data, env):
    version = "2025-11-25"
    initialize = {
        "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {"protocolVersion": version, "capabilities": {}, "clientInfo": {"name": "rehearsal", "version": "1"}},
    }
    initialized = {"jsonrpc": "2.0", "method": "notifications/initialized"}
    tools = {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
    method = {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "designMethod"}}
    hello, listed, guide = headless(exe, "--mcp", data, env, [initialize, initialized, tools, method])
    if hello.get("id") != 1 or hello.get("result", {}).get("protocolVersion") != version:
        raise RuntimeError(f"Unexpected MCP initialize reply: {hello}")
    if listed.get("id") != 2 or not listed.get("result", {}).get("tools"):
        raise RuntimeError(f"Unexpected MCP tools/list reply: {listed}")
    skill = REPO / "skills/coating-design/SKILL.md"
    guide_text = guide.get("result", {}).get("structuredContent", {}).get("method")
    if guide.get("id") != 3 or guide_text != skill.read_text(encoding="utf-8").split("---", 2)[2].strip():
        raise RuntimeError("The packaged MCP design method differs from the Coating Design skill")


def macos_window_visible(pid):
    # Window titles can be unavailable without Screen Recording access. Use the owner PID and level.
    script = """
function run(argv) {
    ObjC.import('CoreFoundation');
    ObjC.import('CoreGraphics');
    const windows = $.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, $.kCGNullWindowID);
    if (!windows) throw Error('No macOS window server is available');
    for (let i = 0; i < $.CFArrayGetCount(windows); ++i) {
        const window = ObjC.castRefToObject($.CFArrayGetValueAtIndex(windows, i));
        const owner = ObjC.unwrap(window.objectForKey('kCGWindowOwnerPID'));
        const layer = ObjC.unwrap(window.objectForKey('kCGWindowLayer'));
        if (owner === Number(argv[0]) && layer === 0) return true;
    }
    return false;
}
"""
    match = subprocess.run(
        ["/usr/bin/osascript", "-l", "JavaScript", "-e", script, str(pid)],
        capture_output=True, text=True, timeout=5,
    )
    if match.returncode:
        raise RuntimeError(f"Could not inspect macOS windows: {match.stderr.strip()}")
    return match.stdout.strip() == "true"


def window_visible(pid, launcher):
    if sys.platform == "darwin":
        return macos_window_visible(pid)
    if os.name != "nt":
        selectors = [] if launcher else ["--pid", str(pid)]
        match = subprocess.run(
            ["xdotool", "search", "--all", "--onlyvisible", *selectors, "--name", "^TFStudio$"],
            capture_output=True,
            timeout=5,
        )
        return match.returncode == 0

    user32 = ctypes.windll.user32
    user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
    user32.FindWindowW.restype = wintypes.HWND
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.IsWindowVisible.argtypes = [wintypes.HWND]
    window = user32.FindWindowW(None, "TFStudio")
    if not window or not user32.IsWindowVisible(window):
        return False
    owner = wintypes.DWORD()
    user32.GetWindowThreadProcessId(window, ctypes.byref(owner))
    return owner.value == pid


def webview2_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def check_windows_console(port):
    # Only the test driver has Node on PATH. The entire sequence must finish
    # in the original WebView2 context, which a page reload would destroy.
    driver = REPO / "tools/drive-app"
    result = subprocess.run(
        ["node", driver / "cdp.mjs", str(port), driver / "check-webview-console.js"],
        stdout=subprocess.PIPE, check=True, timeout=120,
    )
    try:
        report = json.loads(result.stdout)
    except ValueError as error:
        raise RuntimeError(f"WebView2 console did not finish: {result.stdout!r}") from error
    if report.get("passed") is not True:
        raise RuntimeError(f"WebView2 console failed: {report}")
    print(f"Passed WebView2 JavaScript console: {report}")


def check_gui(exe, materials, profile, seed, env, launcher):
    expected = [
        (materials / path.relative_to(seed), path.read_bytes())
        for directory in ("agf", "library")
        for path in sorted((seed / directory).iterdir())
    ]
    expected.append((materials / "refractiveindex-db/manifest.json", (seed / "rii-db.manifest.json").read_bytes()))
    schott_catalog = materials / "agf/schott2025.catalog.json"
    has_schott_seed = (seed / "agf/schott2025.AGF").is_file()
    settings = profile / "settings.json"
    profile.mkdir()
    settings.write_text('{"updateCheckEnabled":false}', encoding="utf-8")
    port = webview2_port() if os.name == "nt" else None
    if port:
        flags = f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"
        env = {**env, "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": flags}
    with subprocess.Popen([exe], cwd=profile.parent, env=env) as app:
        try:
            deadline = monotonic() + 90
            while app.poll() is None and monotonic() < deadline:
                # TFStudio reveals its initially hidden window when the renderer is ready.
                catalogs_ready = not has_schott_seed or schott_catalog.is_file()
                if catalogs_ready and window_visible(app.pid, launcher) and all(
                    path.is_file() and path.read_bytes() == content for path, content in expected
                ):
                    if port:
                        check_windows_console(port)
                    return
                sleep(0.5)
            missing = [str(path) for path, content in expected if not path.is_file() or path.read_bytes() != content]
            if has_schott_seed and not schott_catalog.is_file():
                missing.append(str(schott_catalog))
            raise RuntimeError(f"Desktop smoke timed out or exited ({app.poll()}). Settings: {settings.read_text()}. Missing or different seed files: {missing}")
        finally:
            if os.name == "nt" and app.poll() is None:
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(app.pid)], capture_output=True, timeout=10)
            app.kill()


def check_rii_mirror(materials, seed):
    mirror = materials / "refractiveindex-db"
    with ZipFile(seed / "rii-db.zip") as archive:
        files = [member for member in archive.infolist() if not member.is_dir()]
        if "catalog-nk.yml" not in archive.namelist():
            raise RuntimeError("The offline refractiveindex.info seed has no catalog index")
        for member in files:
            path = mirror / member.filename
            if not path.is_file() or path.read_bytes() != archive.read(member):
                raise RuntimeError(f"Missing or different offline refractiveindex.info file: {member.filename}")
    print(f"Verified all {len(files)} files in the embedded refractiveindex.info database")


def check_appimage_console(exe):
    # Scripts start the API in their own folder. Exercise the bundled WebKit
    # helpers there with a fresh cache. GStreamer can fall back to scanning
    # in-process, so a working console alone can miss a broken scanner.
    driver = REPO / "tools/drive-app"
    for script in ("check-webview-console.js", "check-python-console.js"):
        with TemporaryFile() as log:
            result = subprocess.run(["node", driver / "check-webkit-console.mjs", exe, driver / script],
                                    stderr=log, timeout=180)
            log.seek(0)
            output = log.read().decode(errors="replace")
        sys.stderr.write(output)
        result.check_returncode()
        if "External plugin loader failed" in output:
            raise RuntimeError("The AppImage could not start the GStreamer plugin scanner")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--launcher", action="store_true", help="check a Linux launcher under an isolated Xvfb display")
    parser.add_argument("--headless-only", action="store_true", help="check the packaged API and MCP commands only")
    parser.add_argument("exe", type=Path)
    parser.add_argument("seed", type=Path)
    options = parser.parse_args()
    exe = options.exe.resolve(strict=True)
    seed = options.seed.resolve(strict=True)
    with TemporaryDirectory(prefix="tfstudio-rehearsal-") as folder:
        # macOS can spell its temp directory through the /var symlink. The automatic
        # catalog scan refuses to write through links.
        root = Path(folder).resolve()
        data = root / "data"
        materials = data / "Materials"
        profile = root / "profile"
        materials.mkdir(parents=True)
        env = {key: value for key, value in os.environ.items() if not key.startswith(("TFSTUDIO_", "WEBVIEW2_"))}
        env["TFSTUDIO_DATA_DIR"] = str(data)
        env["TFSTUDIO_USER_DATA_DIR"] = str(profile)
        if os.name == "nt":
            env["PATH"] = str(Path(os.environ["SystemRoot"]) / "System32")
        else:
            env["PATH"] = "/usr/bin:/bin" if options.launcher else "/usr/sbin:/sbin"
        check_api(exe, data, env)
        check_design_roundtrip(exe, data, env)
        check_mcp(exe, data, env)
        if options.headless_only:
            print("Passed packaged API and MCP checks")
            return
        check_gui(exe, materials, profile, seed, env, options.launcher)
        check_rii_mirror(materials, seed)
    if exe.suffix == ".AppImage":
        check_appimage_console(exe)
    print(f"Passed API, MCP, window launch and embedded materials: {exe}")


if __name__ == "__main__":
    main()
