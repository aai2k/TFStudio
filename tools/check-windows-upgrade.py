"""Exercise an actual Electron-to-Rust installer upgrade on an empty GitHub-hosted Windows runner."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from windows_upgrade_host import (
    association_executable, desktop, external_association, first_legacy_launch, hosted_account, installed,
    registrations, session_database, verify_external_association, wait_removed,
)
from windows_upgrade_fixture import (
    changes_since_last_launch, check_install_collisions, install_canaries, json_file, sha256, snapshot,
    user_data, verify, verify_install_tree, write,
)


LEGACY_SHA256 = "42bb293a7c9646d7a9b65883639a4c17ff9f07d1f80bf0d8f7ce670603b32a5a"


def run_setup(installer, *args):
    # NSIS requires /D as the final, unquoted argument, including paths with spaces.
    command = f'"{installer}" /S' + "".join(" " + arg for arg in args)
    subprocess.run(command, executable=str(installer), check=True, timeout=240)


def locations(layout, scope, work, default):
    if layout == "default":
        base = Path(os.environ["ProgramFiles"]) if scope == "machine" else Path(os.environ["LOCALAPPDATA"]) / "Programs"
        return base / "TFStudio", default
    install = work / "TFStudio custom install"
    if layout == "relocated-install":
        return install, install / "Field coatings"
    return install, (install / "a/b/Coating data" if layout == "inside" else work / "User coating data")


def upgrade(options, setup, old_uninstaller, record, check_files):
    install = old_uninstaller.parent
    flags = ["/allusers"] if options.scope == "machine" else []
    if options.layout == "interrupted":
        from windows_upgrade_retry import check_locked, check_redirected_retry, interrupt

        record("locked-legacy-upgrade", installer=check_locked(old_uninstaller, lambda: run_setup(setup, *flags)), **check_files())
        record("interrupted-legacy-retirement", installer=interrupt(setup, old_uninstaller, options.scope), **check_files())
        other = install.parent / "Other destination"
        record("rejected-new-retry-location", **check_redirected_retry(
            lambda path: run_setup(setup, *flags, "/D=" + str(path)), other, options.scope))
    if options.wizard:
        from windows_upgrade_wizard import drive_wizard

        if options.scope != "user":
            raise ValueError("The interactive wizard test selects the current user")
        output = options.report.with_suffix(".wizard") if options.report else Path(os.environ["RUNNER_TEMP"]) / "wizard"
        original = snapshot([install])
        record("upgrade-wizard-cancel", wizard=drive_wizard(setup, install, output, "cancel"),
               installation=verify_install_tree(install, original), **check_files())
        installed("2.1.0", install, options.scope)
        record("upgrade-wizard-finish", wizard=drive_wizard(setup, install, output, "install"))
    else:
        if options.layout == "relocated-install":
            flags.append("/D=" + str(install.with_name("Rust custom install")))
        run_setup(setup, *flags)
    record("2.2.0-install", registrations=registrations(), **check_files())
    if options.layout == "interrupted":
        from windows_upgrade_retry import pending

        if pending(options.scope):
            raise AssertionError("Completed retry left the recovery marker behind")


def relocated_install(exe, fixture, settings):
    data, *_ = fixture
    registered = association_executable("TFStudio.Design")
    if registered != exe:
        raise AssertionError(f"TFStudio.Design points to {registered}, expected {exe}")
    gui = desktop("relocated", exe, fixture)
    cfg = json.loads(settings.read_bytes())
    if Path(cfg["folders"]["root"]) != data or Path(cfg["lastDataFolder"]) != data or (exe.parent / data.name).exists():
        raise AssertionError(f"Installed move failed to keep the old absolute data location: {cfg['folders']}")
    return {"desktop": gui, "registeredOpenCommand": str(registered)}


def repair(setup, options, exe, before, record):
    expected = None
    if options.layout == "default":
        from windows_upgrade_retry import hold_registered_exe

        held, expected = hold_registered_exe(exe, exe.parent)
        before.update(snapshot([held]))
        record("repair-with-missing-program", missing=str(exe), heldSha256=expected)
    run_setup(setup, *(["/allusers"] if options.scope == "machine" else []))
    exe, uninstaller = installed("2.2.0", exe.parent, options.scope)
    if expected is not None:
        if sha256(exe) != expected:
            raise AssertionError("Repair did not restore the missing program byte for byte")
        from windows_upgrade_retry import check_previous_rust_name

        flag = "/allusers" if options.scope == "machine" else "/currentuser"
        check_previous_rust_name(exe, options.scope, lambda: run_setup(setup, flag))
        installed("2.2.0", exe.parent, options.scope)
        record("previous-native-executable-renamed", filename=exe.name)
    return uninstaller


def main(options, report):
    profile, default = hosted_account()
    old = options.legacy_installer.resolve(strict=True)
    new = options.installer.resolve(strict=True)
    report["inputs"] = {"legacyInstallerSha256": sha256(old), "rustInstallerSha256": sha256(new)}
    if report["inputs"]["legacyInstallerSha256"] != LEGACY_SHA256:
        raise ValueError("Expected the published Windows x64 TFStudio 2.1.0 installer")
    base = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    work = Path(tempfile.mkdtemp(dir=base, prefix="tfstudio-upgrade-")).resolve(strict=True)
    install, data = locations(options.layout, options.scope, work, default)
    state = work / "old-session.json"
    scope_switch = "/allusers" if options.scope == "machine" else "/currentuser"
    steps = report["steps"] = []
    check_association = False

    def record(step, **values):
        if check_association:
            values.update(verify_external_association())
        steps.append({"step": step, **values})
        print(json.dumps(steps[-1], ensure_ascii=True), flush=True)

    if options.layout == "collision":
        check_install_collisions(work, lambda dest: run_setup(new, scope_switch, "/D=" + str(dest)), registrations, record)
        return

    if install.exists():
        raise RuntimeError(f"Expected a clean install destination: {install}")
    destination = [] if options.layout == "default" else ["/D=" + str(install)]
    run_setup(old, scope_switch, *destination)
    exe, old_uninstaller = installed("2.1.0", install, options.scope)
    record("installed-2.1.0", registrations=registrations())
    sample, count = user_data(data, options.legacy.resolve(strict=True))
    fixture = (data, sample, state, str(count))
    canaries = install_canaries(install, work)
    fallback = write(default / "Projects/Other folder/keep.dat", b"the default folder is also protected")
    outside = write(work / "External viewer/Unrelated saved coating.tfs", sample.read_bytes())
    owned = snapshot([data, fallback, outside, *canaries])
    settings = profile / "settings.json"
    configured = str(data.relative_to(install)) if data.is_relative_to(install) else str(data)
    initial_settings = {"theme": "Charcoal", "locale": "en", "updateCheckEnabled": False}
    if options.layout != "default":
        initial_settings["folders"] = {"root": configured}
    json_file(settings, initial_settings)
    first, legacy_owned = first_legacy_launch(exe, fixture, owned)
    record("2.1.0-first-launch", **first)
    changed_offline, extension = changes_since_last_launch(data, settings)
    owned.update(changed_offline)
    electron = session_database(profile)
    if options.layout == "relocated-install":
        external_association(create=True)
        check_association = True
    install_only = snapshot([settings])
    def check_files():
        return {"protected": verify(owned), "electron": verify(electron), "settings": verify(install_only)}

    upgrade(options, new, old_uninstaller, record, check_files)
    target = install.with_name("Rust custom install") if options.layout == "relocated-install" else install
    exe, _ = installed("2.2.0", target, options.scope)
    record("2.2.0-first-launch", desktop=desktop("rust", exe, fixture),
           protected=verify(owned), electron=verify(electron))
    if json.loads(settings.read_bytes()).get("laboratoryExtension") != extension:
        raise AssertionError("2.2.0 first launch discarded pre-existing settings")
    if options.layout == "relocated-install":
        record("2.2.0-new-program-folder-restart", **relocated_install(exe, fixture, settings),
               protected=verify(owned), electron=verify(electron))
    before_repair = snapshot([settings, data / "Projects/Upgrade checks/Saved by Rust.tfs"])
    uninstaller = repair(new, options, exe, before_repair, record)
    record("2.2.0-repair", protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    if options.layout == "interrupted":
        from windows_upgrade_retry import check_locked

        record("locked-2.2.0-uninstall", installer=check_locked(exe, lambda: run_setup(uninstaller, "_?=" + str(target))),
               protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    run_setup(uninstaller)
    wait_removed(exe)
    record("2.2.0-uninstall", protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    check_association = False  # The published Electron installer has its own association policy on rollback.
    run_setup(old, scope_switch, *destination)
    exe, _ = installed("2.1.0", install, options.scope)
    record("2.1.0-rollback-install", protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    # Electron may assign the foreign ID and consume its probe files again when it runs.
    # They were all verified through rollback installation. Everything else is checked on exit.
    record("2.1.0-rollback-launch", desktop=desktop("rollback", exe, fixture), protected=verify(legacy_owned))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--legacy-installer", required=True, type=Path)
    parser.add_argument("--installer", required=True, type=Path)
    parser.add_argument("--legacy", required=True, type=Path)
    parser.add_argument("--layout", choices=("external", "inside", "default", "collision", "interrupted", "relocated-install"), default="external")
    parser.add_argument("--scope", choices=("user", "machine"), default="user")
    parser.add_argument("--wizard", action="store_true", help="drive and capture the current-user installer pages")
    parser.add_argument("--report", type=Path)
    options = parser.parse_args()
    report = {"layout": options.layout, "scope": options.scope}
    try:
        main(options, report)
        report["passed"] = True
    except Exception as error:
        report.update(passed=False, error=str(error))
        raise
    finally:
        if options.report:
            json_file(options.report, report)
