"""Check the registered Arch desktop handler and a user profile across pacman transactions."""

import argparse
import json
from pathlib import Path
import subprocess

from linux_upgrade_fixture import check_api, create_profile, open_window, profile_paths
from upgrade_files import snapshot, verify


def check_association(data):
    design = next((data / "Projects").rglob("*.tfs"))
    mime = "application/x-tfstudio-design"
    info = subprocess.check_output(["gio", "info", "-a", "standard::content-type", design], text=True)
    handlers = subprocess.check_output(["gio", "mime", mime], text=True)
    if mime not in info or "tfstudio.desktop" not in handlers:
        raise AssertionError(f"TFStudio file association missing: {info}, {handlers}")


def check(home, version):
    manifest = home / "protected.json"
    if manifest.exists():
        protected = {Path(path): state for path, state in json.loads(manifest.read_bytes()).items()}
        verify(protected)
        data, settings, env = profile_paths(home)
    elif version:
        data, settings, env = create_profile(home)
        protected = snapshot([data / "Projects", data / "Materials/user"])
    else:
        raise FileNotFoundError(manifest)

    if version:
        exe = Path("/usr/bin/tfstudio")
        check_association(data)
        check_api(exe, env, data, version)
        open_window(exe, env, data / "Materials/refractiveindex-db/manifest.json")
        verify(protected)
        if not manifest.exists():
            # First launch adds the current Documents and data locations to settings.
            protected.update(snapshot([settings]))
            manifest.write_text(json.dumps({str(path): state for path, state in protected.items()}))
    print(f"Verified {len(protected)} user entries after {version or 'removal'}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("home", type=Path)
    phase = parser.add_mutually_exclusive_group(required=True)
    phase.add_argument("version", nargs="?")
    phase.add_argument("--removed", action="store_true")
    args = parser.parse_args()
    check(args.home, args.version)
