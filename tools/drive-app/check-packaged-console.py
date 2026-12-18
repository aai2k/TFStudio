"""Build and run the WebView console check without a browser inspector.

Run from the repository root after building the webview-console Vite assets.
Only the temporary copy of the desktop page embeds the test.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import time


def build(dist):
    config = json.loads(Path("app/src-tauri/tauri.webview-scripts.conf.json").read_text())
    shutil.copytree(Path("app/src-tauri") / config["build"]["frontendDist"], dist)
    check = Path(__file__).with_name("check-webview-console.js").read_text(encoding="utf-8")
    # Report through the host even when JavaScript workers cannot start.
    script = """
        const api = window.electronAPI;
        if ((await api.loadSettings()).settings.consoleSmoke === 'pending') {
            const result = await (
                CHECK
            ).catch(error => ({error: String(error), stack: error.stack}));
            await api.saveSettings({consoleSmoke: { ...result, userAgent: navigator.userAgent,
                isolated: globalThis.crossOriginIsolated, shared: typeof SharedArrayBuffer }});
        }
    """
    (dist / "smoke.js").write_text(script.replace("CHECK", check), encoding="utf-8")
    page = dist / "index.html"
    html = page.read_text(encoding="utf-8")
    tag = '<script type="module" src="/smoke.js"></script>'
    page.write_text(html.replace("</body>", tag + "</body>"), encoding="utf-8")
    config["build"]["frontendDist"] = str(dist)
    env = dict(os.environ, TAURI_CONFIG=json.dumps(config))
    subprocess.run(["cargo", "build", "--locked", "-p", "tf-app", "--bin", "tf-app",
                    "--features", "webview-scripts,tauri/custom-protocol"], env=env, check=True)
    return Path(env.get("CARGO_TARGET_DIR", "target")).resolve() / "debug/tf-app"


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


def run(exe, root):
    profile, data = root / "profile", root / "data"
    profile.mkdir()
    (data / "Materials").mkdir(parents=True)
    settings = profile / "settings.json"
    settings.write_text(json.dumps({"updateCheckEnabled": False, "consoleSmoke": "pending"}))
    env = dict(os.environ, TFSTUDIO_USER_DATA_DIR=str(profile), TFSTUDIO_DATA_DIR=str(data))
    with subprocess.Popen([exe], cwd=root, env=env) as app:
        try:
            wait_for_result(app, settings)
        finally:
            app.kill()


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        root = Path(folder).resolve()
        run(build(root / "dist"), root)
