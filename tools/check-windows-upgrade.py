"""Exercise an installer upgrade on an empty GitHub-hosted Windows runner."""

import argparse
import json
import os
from pathlib import Path
import tempfile

from windows_upgrade_host import (
    LEGACY_VERSION, candidate_version, desktop, external_association, first_legacy_launch,
    hosted_account, installed,
    registrations, run_setup, session_database, verify_external_association, verify_separate_registration, wait_removed,
)
from windows_upgrade_fixture import (
    changes_since_last_launch, check_install_collisions, install_canaries, json_file, locations, sha256, snapshot,
    user_data, verify, verify_install_tree, write,
)


LEGACY_SHA256 = "42bb293a7c9646d7a9b65883639a4c17ff9f07d1f80bf0d8f7ce670603b32a5a"


def upgrade(options, setup, old_uninstaller, record, check_files):
    version = candidate_version(setup)
    install = old_uninstaller.parent
    flags = ["/allusers"] if options.scope == "machine" else []
    if options.layout == "interrupted":
        from windows_upgrade_retry import check_locked, check_redirected_retry, interrupt

        record("locked-legacy-upgrade", installer=check_locked(old_uninstaller, lambda: run_setup(setup, *flags)), **check_files())
        record("interrupted-legacy-retirement", installer=interrupt(setup, old_uninstaller, options.scope, version), **check_files())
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
        installed(LEGACY_VERSION, install, options.scope)
        record("upgrade-wizard-finish", wizard=drive_wizard(setup, install, output, "install"))
    elif options.layout == "inside":
        from windows_upgrade_retry import upgrade_with_reader

        upgrade_with_reader(install / "TFStudio.exe", lambda: run_setup(setup, *flags))
        record("legacy-program-delete-pending")
    else:
        if options.layout == "relocated-install":
            flags.append("/D=" + str(install.with_name("Rust custom install")))
        run_setup(setup, *flags)
    record(f"{version}-install", registrations=registrations(), **check_files())
    if options.layout == "interrupted":
        from windows_upgrade_retry import pending

        if pending(options.scope):
            raise AssertionError("Completed retry left the recovery marker behind")


def relocated_install(exe, fixture, settings, version):
    data, *_ = fixture
    gui = desktop("relocated", exe, fixture, version)
    cfg = json.loads(settings.read_bytes())
    recorded_folders = (Path(cfg["folders"]["root"]), Path(cfg["lastDataFolder"]))
    if recorded_folders != (data, data) or (exe.parent / data.name).exists():
        raise AssertionError(f"Separate installation failed to keep the old absolute data location: {cfg['folders']}")
    return {"desktop": gui}


def repair(setup, options, exe, before, record):
    version = candidate_version(setup)
    expected = None
    if options.layout == "default":
        from windows_upgrade_retry import hold_registered_exe

        held, expected = hold_registered_exe(exe, exe.parent)
        before.update(snapshot([held]))
        record("repair-with-missing-program", missing=str(exe), heldSha256=expected)
    flags = ["/allusers"] if options.scope == "machine" else []
    alongside = options.layout == "relocated-install"
    if alongside:
        flags.append("/D=" + str(exe.parent))
    run_setup(setup, *flags)
    exe, uninstaller = installed(version, exe.parent, options.scope, alongside=alongside)
    if expected is not None:
        if sha256(exe) != expected:
            raise AssertionError("Repair did not restore the missing program byte for byte")
        from windows_upgrade_retry import check_previous_rust_name

        flag = "/allusers" if options.scope == "machine" else "/currentuser"
        check_previous_rust_name(exe, options.scope, lambda: run_setup(setup, flag))
        installed(version, exe.parent, options.scope)
        record("previous-native-executable-renamed", filename=exe.name)
    return uninstaller


def main(options, report):
    profile, default = hosted_account()
    old = options.legacy_installer.resolve(strict=True)
    new = options.installer.resolve(strict=True)
    version = candidate_version(new)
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
    exe, old_uninstaller = installed(LEGACY_VERSION, install, options.scope)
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
    alongside = options.layout == "relocated-install"
    remaining, old_tree, old_program = [], {}, {}
    if alongside:
        external_association(create=True)
        check_association = True
        remaining = registrations()
        old_tree = snapshot([install])
        old_program = snapshot([exe, old_uninstaller])
    install_only = snapshot([settings])
    def check_files():
        return {"protected": verify(owned), "electron": verify(electron), "settings": verify(install_only)}

    upgrade(options, new, old_uninstaller, record, check_files)
    target = install.with_name("Rust custom install") if alongside else install
    exe, _ = installed(version, target, options.scope, alongside=alongside)
    if alongside:
        verify_separate_registration(remaining)
        installed(LEGACY_VERSION, install, options.scope, alongside=True)
        record("2.1.0-kept-in-its-original-directory", installation=verify_install_tree(install, old_tree))
    record(f"{version}-first-launch", desktop=desktop("rust", exe, fixture, version),
           protected=verify(owned), electron=verify(electron))
    if json.loads(settings.read_bytes()).get("laboratoryExtension") != extension:
        raise AssertionError(f"{version} first launch discarded pre-existing settings")
    if options.layout == "relocated-install":
        record(f"{version}-new-program-folder-restart", **relocated_install(exe, fixture, settings, version),
               protected=verify(owned), electron=verify(electron))
    before_repair = snapshot([settings, data / "Projects/Upgrade checks/Saved by Rust.tfs"])
    uninstaller = repair(new, options, exe, before_repair, record)
    record(f"{version}-repair", protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    if options.layout == "interrupted":
        from windows_upgrade_retry import check_locked

        record(f"locked-{version}-uninstall", installer=check_locked(exe, lambda: run_setup(uninstaller, "_?=" + str(target))),
               protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    run_setup(uninstaller)
    wait_removed(exe, remaining=remaining)
    record(f"{version}-uninstall", protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    if alongside:
        record("2.1.0-remains-after-uninstalling-the-new-version", protected=verify(old_program))
    else:
        check_association = False  # The published Electron installer has its own association policy on rollback.
        run_setup(old, scope_switch, *destination)
        record("2.1.0-rollback-install", protected=verify(owned), electron=verify(electron), settingsAndSave=verify(before_repair))
    exe, _ = installed(LEGACY_VERSION, install, options.scope)
    # Electron may assign the foreign ID and consume its probe files again when it runs.
    # They were all verified through rollback installation. Everything else is checked on exit.
    record("2.1.0-rollback-launch", desktop=desktop("rollback", exe, fixture), protected=verify(legacy_owned))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    predecessor = parser.add_mutually_exclusive_group(required=True)
    predecessor.add_argument("--legacy-installer", type=Path)
    predecessor.add_argument("--native-predecessor", type=Path)
    parser.add_argument("--installer", required=True, type=Path)
    parser.add_argument("--legacy", required=True, type=Path)
    parser.add_argument("--layout", choices=("external", "inside", "default", "collision", "interrupted", "relocated-install"), default="external")
    parser.add_argument("--scope", choices=("user", "machine"), default="user")
    parser.add_argument("--wizard", action="store_true", help="drive and capture the current-user installer pages")
    parser.add_argument("--report", type=Path)
    options = parser.parse_args()
    report = {"layout": options.layout, "scope": options.scope}
    try:
        if options.native_predecessor:
            from windows_upgrade_native import native_upgrade

            report["layout"] = "native-predecessor"
            native_upgrade(options, report)
        else:
            main(options, report)
        report["passed"] = True
    except Exception as error:
        report.update(passed=False, error=str(error))
        raise
    finally:
        if options.report:
            json_file(options.report, report)
