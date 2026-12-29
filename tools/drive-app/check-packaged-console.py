"""Build and run the WebView console or macOS window check without a browser inspector.

Run from the repository root after building the desktop frontend.
Only the temporary copy of the desktop page embeds the test.
"""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time


def console_check():
    checks = ["check-webview-console.js", "check-script-compat.js", "check-appearance-console.js"]
    sources = [Path(__file__).with_name(name).read_text(encoding="utf-8") for name in checks]
    # Report through the host even when JavaScript workers cannot start.
    script = """
        const api = window.electronAPI;
        if ((await api.loadSettings()).settings.consoleSmoke === 'pending') {
            const result = await (async () => {
                for (const check of [CHECKS]) {
                    const answer = await check();
                    if (!answer.passed) throw Error(JSON.stringify(answer));
                }
                return {passed: true};
            })().catch(error => ({error: String(error), stack: error.stack}));
            await api.saveSettings({consoleSmoke: { ...result, userAgent: navigator.userAgent,
                isolated: globalThis.crossOriginIsolated, shared: typeof SharedArrayBuffer }});
        }
    """
    checks_js = ",\n".join(f"() => (\n{source}\n)" for source in sources)
    return script.replace("CHECKS", checks_js)


def build(dist, windows):
    config = json.loads(Path("app/src-tauri/tauri.conf.json").read_text())
    shutil.copytree(Path("app/src-tauri") / config["build"]["frontendDist"], dist)
    script = Path(__file__).with_name("window-probe.js").read_text(encoding="utf-8") if windows else console_check()
    (dist / "smoke.js").write_text(script, encoding="utf-8")
    page = dist / "index.html"
    html = page.read_text(encoding="utf-8")
    # The window probe registers before any app module can open a child.
    tag = '<script src="/smoke.js"></script>' if windows else '<script type="module" src="/smoke.js"></script>'
    page.write_text(html.replace("</body>", tag + "</body>"), encoding="utf-8")
    # Tauri parses a drive letter such as C: as a URL scheme. A relative path
    # makes the test use the embedded frontend on Windows as well as WebKit.
    frontend = Path(os.path.relpath(dist, "app/src-tauri")).as_posix()
    env = dict(os.environ, TAURI_CONFIG=json.dumps({"build": {"frontendDist": frontend}}))
    subprocess.run(["cargo", "build", "--locked", "-p", "tf-app", "--bin", "tf-app",
                    "--features", "tauri/custom-protocol"], env=env, check=True)
    name = "tf-app.exe" if os.name == "nt" else "tf-app"
    return Path(env.get("CARGO_TARGET_DIR", "target")).resolve() / "debug" / name


def wait_for_result(app, settings):
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        if app.poll() is not None:
            raise RuntimeError(f"TFStudio exited with status {app.returncode}")
        result = json.loads(settings.read_text(encoding="utf-8"))["consoleSmoke"]
        if result != "pending":
            print(json.dumps(result, indent=2))
            if not result.get("passed"):
                raise RuntimeError("The WebView console check failed")
            return
        time.sleep(0.1)
    raise TimeoutError("The WebView console did not report a result")


def run(exe, root, pointer):
    profile, data = root / "profile", root / "data"
    profile.mkdir()
    (data / "Materials").mkdir(parents=True)
    settings = profile / "settings.json"
    options = {"updateCheckEnabled": False}
    if pointer:
        import macos_windows
        macos_windows.prepare(data)
    else:
        options["consoleSmoke"] = "pending"
    settings.write_text(json.dumps(options))
    env = dict(os.environ, TFSTUDIO_USER_DATA_DIR=str(profile), TFSTUDIO_DATA_DIR=str(data))
    with subprocess.Popen([exe], cwd=root, env=env) as app:
        try:
            if pointer:
                return macos_windows.check(app, settings, pointer)
            wait_for_result(app, settings)
        finally:
            app.kill()
    subprocess.run([sys.executable, "tools/check-appearance-clients.py", exe,
                    "--console-result", data / "console-appearance.json"], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--windows", type=Path, help="compiled macOS pointer driver")
    args = parser.parse_args()
    Path("target").mkdir(exist_ok=True)
    with TemporaryDirectory(dir="target", prefix="webview-test-") as folder:
        root = Path(folder).absolute()
        run(build(root / "dist", args.windows), root, args.windows)
