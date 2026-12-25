"""User data and application checks shared by installed Linux package tests."""

import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
from time import monotonic, sleep


FIXTURES = Path(__file__).resolve().parents[1] / "crates/tf-design/tests/data"


def profile_paths(home):
    data = home / "Documents/TFStudio/Laboratoire покрытия"
    config = home / ".config"
    settings = config / "TFStudio/settings.json"
    env = {key: val for key, val in os.environ.items() if not key.startswith("TFSTUDIO_")}
    env.update(HOME=str(home), XDG_CONFIG_HOME=str(config), XDG_DATA_HOME=str(home / ".local/share"))
    return data, settings, env


def create_profile(home):
    data, settings, env = profile_paths(home)
    designs = data / "Projects/Сохранённые"
    shutil.copytree(FIXTURES / "designs", designs)
    catalogs = data / "Materials/user"
    catalogs.mkdir(parents=True)
    source = FIXTURES / "catalogs/user-catalog-no-copy/catalog-present/user/user_lab.catalog.json"
    shutil.copyfile(source, catalogs / source.name)
    (data / "Qualifiers/empty").mkdir(parents=True)
    (data / "results.dat").write_bytes(bytes(range(256)))
    config = home / ".config"
    settings.parent.mkdir(parents=True)
    (config / "user-dirs.dirs").write_text('XDG_DOCUMENTS_DIR="$HOME/Documents"\n', encoding="utf-8")
    preferences = {"locale": "it", "folders": {"root": str(data)}, "updateCheckEnabled": False}
    settings.write_text(json.dumps(preferences), encoding="utf-8")
    return data, settings, env


def check_api(exe, env, data, version):
    requests = json.dumps({"id": 1, "call": "findMaterials", "args": ["user_lab:Ta2O5"]}) + "\n"
    result = subprocess.run([str(exe), "--api"], env=env, input=requests, capture_output=True,
                            text=True, check=True, timeout=45)
    hello, material = [json.loads(line) for line in result.stdout.splitlines()]
    if hello.get("version") != version or hello.get("dataDir") != str(data):
        raise AssertionError(f"Expected {version} with the original data folder, received {hello.get('dataDir')}")
    if not any(item.get("id") == "user_lab:Ta2O5" for item in material.get("result", [])):
        raise AssertionError(f"User catalog not loaded: {material}")


def open_window(exe, env, expected):
    app = subprocess.Popen([str(exe)], env=env, start_new_session=True)
    try:
        end = monotonic() + 75
        while app.poll() is None and monotonic() < end:
            window = subprocess.run(["xdotool", "search", "--onlyvisible", "--name", "^TFStudio$"],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if window.returncode == 0 and expected.exists():
                sleep(1)
                return
            sleep(.25)
        raise RuntimeError(f"Window or renderer settings missing for {exe} (exit {app.poll()})")
    finally:
        if app.poll() is None:
            os.killpg(app.pid, signal.SIGTERM)
            try:
                app.wait(5)
            except subprocess.TimeoutExpired:
                os.killpg(app.pid, signal.SIGKILL)
                app.wait(5)
