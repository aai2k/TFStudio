"""Build and run the WebView console check without a browser inspector.

Run from the repository root after building the desktop frontend.
Only the temporary copy of the desktop page embeds the test.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time


def build(dist):
    config = json.loads(Path("app/src-tauri/tauri.conf.json").read_text())
    shutil.copytree(Path("app/src-tauri") / config["build"]["frontendDist"], dist)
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
    (dist / "smoke.js").write_text(script.replace("CHECKS", checks_js), encoding="utf-8")
    page = dist / "index.html"
    html = page.read_text(encoding="utf-8")
    tag = '<script type="module" src="/smoke.js"></script>'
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
    subprocess.run([sys.executable, "tools/check-appearance-clients.py", exe,
                    "--console-result", data / "console-appearance.json"], check=True)


if __name__ == "__main__":
    Path("target").mkdir(exist_ok=True)
    with TemporaryDirectory(dir="target", prefix="console-test-") as folder:
        root = Path(folder).absolute()
        run(build(root / "dist"), root)
