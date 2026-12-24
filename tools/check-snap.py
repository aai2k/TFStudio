"""Install and upgrade two local snaps on a disposable Ubuntu runner under Xvfb."""

import argparse
import os
from pathlib import Path
import runpy
import shutil
import subprocess
from tempfile import TemporaryDirectory

from linux_upgrade_fixture import check_api, create_profile, open_window
from upgrade_files import newer_than, snapshot, verify

CHECK = runpy.run_path(str(Path(__file__).with_name("check-rehearsal-package.py")))
EXE = Path("/snap/bin/tfstudio")
MOUNT = Path("/snap/tfstudio/current")


def require_clean_runner():
    if os.geteuid() == 0 or MOUNT.exists() or (Path.home() / "snap/tfstudio").exists():
        raise RuntimeError("Run as a regular user on a fresh Ubuntu runner without TFStudio installed")
    if subprocess.check_output(["snap", "debug", "confinement"], text=True).strip() != "strict":
        raise RuntimeError("Strict snap confinement is unavailable")


def install(package):
    # --dangerous permits an unsigned local file. AppArmor and seccomp still apply.
    subprocess.run(["sudo", "-n", "snap", "install", "--dangerous", package.resolve(strict=True)], check=True)
    desktop = Path("/var/lib/snapd/desktop/applications/tfstudio_tfstudio.desktop")
    if not desktop.is_file() or "confinement: strict" not in (MOUNT / "meta/snap.yaml").read_text():
        raise RuntimeError("Missing desktop launcher or strict confinement")
    subprocess.run(
        ["sudo", "-n", "grep", "-Fxq", "snap.tfstudio.tfstudio (enforce)", "/sys/kernel/security/apparmor/profiles"],
        check=True,
    )
    return subprocess.check_output(["snap", "list", "tfstudio"], text=True).splitlines()[1].split()[1]


def check_upgrade(previous, candidate, root):
    data, settings, _ = create_profile(root)
    env = {key: value for key, value in os.environ.items() if not key.startswith("TFSTUDIO_")}
    old = install(previous)
    # Use the actual revision's config so that snapd must migrate the data folder choice.
    profile = Path.home() / "snap/tfstudio" / MOUNT.resolve().name / ".config/TFStudio"
    profile.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(settings, profile / settings.name)
    check_api(EXE, env, data, old)
    CHECK["check_design_roundtrip"](EXE, data, env)
    design = data / "Saved mirror.tfs"
    before = snapshot([design, data / "Projects", data / "Materials/user"])

    new = install(candidate)
    if not newer_than(new, old):
        raise RuntimeError(f"Expected an upgrade from {old}, found {new}")
    check_api(EXE, env, data, new)
    CHECK["check_mcp"](EXE, data, env)
    CHECK["api_result"](EXE, data, env, "openDesign", [str(design)])
    open_window(EXE, env, data / "Materials/refractiveindex-db/catalog-nk.yml")
    verify(before)
    print(f"Passed confined Snap upgrade {old} to {new}, API, MCP, WebKitGTK and offline materials")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("candidate", type=Path)
    options = parser.parse_args()
    require_clean_runner()
    # Snap's private /tmp is invisible to the test process.
    with TemporaryDirectory(prefix="tfstudio-snap-", dir=Path.home()) as folder:
        check_upgrade(options.previous, options.candidate, Path(folder))
