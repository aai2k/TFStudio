"""Exercise a Debian package upgrade on a disposable Ubuntu runner with an isolated home."""

import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic, sleep

from upgrade_files import NATIVE_PREDECESSOR, newer_than, sha256, snapshot, verify


OLD_VERSION = "2.1.0"
OLD_SHA256 = "ead8b2ebaae8b9416202f11ba328d80389cea4fab920ab8aa820c9802f56b793"
NATIVE_SHA256 = "e5cd96e9148dfb46856676cfd3edb432bfe23bb057292be5d6f6f72a3443400f"
FIXTURES = Path(__file__).resolve().parents[1] / "crates/tf-design/tests/data"


def command(*args):
    return subprocess.check_output(args, text=True).strip()


def ensure_clean_runner():
    if os.geteuid() == 0:
        raise RuntimeError("Run as the desktop user. Only package installation uses sudo.")
    for name in ("tfstudio", "tf-studio"):
        status = subprocess.run(["dpkg-query", "-W", "-f=${Status}", name], capture_output=True, text=True)
        if "ok installed" in status.stdout:
            raise RuntimeError(f"The upgrade test needs a runner without {name} installed")
    if Path("/opt/TFStudio").exists():
        raise RuntimeError("The old TFStudio installation directory already exists")


def install(package, version, downgrade=False):
    flags = ["--allow-downgrades"] if downgrade else []
    subprocess.run(["sudo", "-n", "apt-get", "install", "-y", *flags, str(package)], check=True, timeout=240)
    if command("dpkg-query", "-W", "-f=${Version}", "tfstudio") != version:
        raise AssertionError(f"Expected installed Debian package tfstudio {version}")


def create_profile(home):
    data = home / "Documents/TFStudio/Laboratoire покрытия"
    designs = data / "Projects/Сохранённые"
    shutil.copytree(FIXTURES / "designs", designs)
    catalogs = data / "Materials/user"
    catalogs.mkdir(parents=True)
    source = FIXTURES / "catalogs/user-catalog-no-copy/catalog-present/user/user_lab.catalog.json"
    shutil.copyfile(source, catalogs / source.name)
    (data / "Qualifiers/empty").mkdir(parents=True)
    (data / "results.dat").write_bytes(bytes(range(256)))
    config = home / ".config"
    profile = config / "TFStudio"
    profile.mkdir(parents=True)
    (config / "user-dirs.dirs").write_text('XDG_DOCUMENTS_DIR="$HOME/Documents"\n', encoding="utf-8")
    settings = profile / "settings.json"
    preferences = {"locale": "it", "folders": {"root": str(data)}, "updateCheckEnabled": False}
    settings.write_text(json.dumps(preferences), encoding="utf-8")
    env = {key: val for key, val in os.environ.items() if not key.startswith("TFSTUDIO_")}
    env.update(HOME=str(home), XDG_CONFIG_HOME=str(config), XDG_DATA_HOME=str(home / ".local/share"))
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


def upgrade(old, new, home, *, native=False):
    version = command("dpkg-deb", "-f", new, "Version")
    old_version, old_sha = (NATIVE_PREDECESSOR, NATIVE_SHA256) if native else (OLD_VERSION, OLD_SHA256)
    if native and not newer_than(version, old_version):
        print(f"{version} is not newer than the published {old_version} predecessor", flush=True)
        return
    if sha256(old) != old_sha or command("dpkg-deb", "-f", new, "Package") != "tfstudio":
        raise ValueError(f"Expected the published {old_version} .deb and its tfstudio successor")
    data, settings, env = create_profile(home)
    install(old, old_version)
    exe = Path("/usr/bin/tfstudio")
    check_api(exe, env, data, old_version)
    open_window(exe, env, data / "Materials/refractiveindex-db/manifest.json")

    # An operator can add these files after closing the old app.
    for path in (data / ".tfstudio-write-test", settings.parent / ".write-test"):
        path.write_bytes(b"operator note")
    saved = json.loads(settings.read_bytes())
    saved["laboratory"] = {"operator": "night shift"}
    settings.write_text(json.dumps(saved), encoding="utf-8")
    created_on_start = data / "ReportPresets"
    created_on_start.rmdir()
    paths = [data, settings, settings.parent / ".write-test"]
    if not native:
        paths.append(settings.parent / "Local Storage")
    protected = snapshot(paths)

    install(new, version)
    verify(protected)
    desktop = Path("/usr/share/applications/tfstudio.desktop")
    association = Path("/usr/share/mime/packages/tfstudio.xml")
    if not desktop.is_file() or "application/x-tfstudio-design" not in association.read_text():
        raise AssertionError("The system file association is missing")
    check_api(exe, env, data, version)
    open_window(exe, env, created_on_start)
    preferences = json.loads(settings.read_bytes())
    for key in ("locale", "folders", "laboratory"):
        if preferences.get(key) != saved.get(key):
            raise AssertionError(f"Preference changed: {key}")
    check_api(exe, env, data, version)
    verify(protected)
    print(f"Debian upgraded from {old_version} to {version} and opened the custom folder. "
          f"All {len(protected)} saved entries passed.", flush=True)

    install(old, old_version, downgrade=True)
    verify(protected)
    # 2.1.0 uses fixed write-probe filenames. Open a copy with the restored program.
    copy_home = home / "rollback"
    copy_data, _, copy_env = create_profile(copy_home)
    shutil.copytree(data, copy_data, dirs_exist_ok=True)
    check_api(exe, copy_env, copy_data, old_version)
    subprocess.run(["sudo", "-n", "apt-get", "remove", "-y", "tfstudio"], check=True, timeout=120)
    verify(protected)
    print(f"The published {old_version} app read the saved data after rollback. Removing the app preserved it.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("old", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--native-predecessor", action="store_true")
    options = parser.parse_args()
    ensure_clean_runner()
    with TemporaryDirectory(prefix="tfstudio-deb-upgrade-") as name:
        upgrade(options.old.resolve(strict=True), options.candidate.resolve(strict=True), Path(name),
                native=options.native_predecessor)


if __name__ == "__main__":
    main()
