"""Rehearse the transition from the published Rust Windows installer to a newer candidate."""

import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from upgrade_files import NATIVE_PREDECESSOR, newer_than, sha256, snapshot, verify
from windows_upgrade_fixture import json_file, user_data, verify_install_tree, write
from windows_upgrade_host import (
    candidate_version, desktop, hosted_account, installed, registrations, run_setup, verify_separate_registration, wait_removed,
)


NATIVE_SHA256 = "1d60f1bfa43cd2e6b567a28e91558bdfa4e3f56c5342fb41ec4ea70e1bb82652"


def check_side_by_side(setup, prior, separate, output, version):
    from windows_upgrade_wizard import drive_wizard

    original = registrations()
    before = snapshot([prior])
    wizard = drive_wizard(setup, prior, output, "new-location", separate)
    exe, uninstaller = installed(version, separate, "user", alongside=True)
    installed(NATIVE_PREDECESSOR, prior, "user", alongside=True)
    entries = verify_separate_registration(original)
    verify_install_tree(prior, before)
    run_setup(setup, "/currentuser", "/D=" + str(separate))
    installed(version, separate, "user", alongside=True)
    if verify_separate_registration(original) != entries:
        raise AssertionError("Repair in the second directory changed the install registrations")
    run_setup(uninstaller)
    wait_removed(exe, remaining=original)
    return {"wizard": wizard, "registrations": entries, "protected": verify_install_tree(prior, before)}


def check_unavailable_predecessor(setup, prior, separate, version):
    original = registrations()
    unavailable = prior.with_name("Unavailable Rust installation")
    prior.rename(unavailable)
    try:
        run_setup(setup, "/currentuser", "/D=" + str(separate))
        exe, uninstaller = installed(version, separate, "user", alongside=True)
        entries = verify_separate_registration(original)
        run_setup(setup, "/currentuser")
        if prior.exists() or verify_separate_registration(original) != entries:
            raise AssertionError("Setup did not select the available installation by default")
        run_setup(uninstaller)
        wait_removed(exe, remaining=original)
    finally:
        if not prior.exists():
            unavailable.rename(prior)
    return entries


def native_upgrade(options, report):
    new = options.installer.resolve(strict=True)
    version = candidate_version(new)
    if not newer_than(version, NATIVE_PREDECESSOR):
        reason = f"{version} is not newer than the published {NATIVE_PREDECESSOR} predecessor"
        report["skipped"] = reason
        print(reason, flush=True)
        return

    profile, _ = hosted_account()
    from windows_upgrade_wizard import drive_wizard

    old = options.native_predecessor.resolve(strict=True)
    if sha256(old) != NATIVE_SHA256:
        raise ValueError(f"Expected the published Windows x64 TFStudio {NATIVE_PREDECESSOR} installer")
    report["inputs"] = {"previousVersion": NATIVE_PREDECESSOR, "candidateVersion": version,
                        "previousInstallerSha256": NATIVE_SHA256, "candidateInstallerSha256": sha256(new)}
    with TemporaryDirectory(prefix="tfstudio-native-upgrade-", dir=os.environ["RUNNER_TEMP"]) as folder:
        work = Path(folder).resolve()
        install = work / "Existing Rust installation"
        data = install / "Field coatings"
        run_setup(old, "/currentuser", "/D=" + str(install))
        exe, _ = installed(NATIVE_PREDECESSOR, install, "user")
        sample, count = user_data(data, options.legacy.resolve(strict=True))
        fixture = (data, sample, work / "session.json", str(count))
        note = write(install / "Operator note.dat", b"Keep beside the program.")
        settings = profile / "settings.json"
        config = {"folders": {"root": data.name}, "locale": "en", "theme": "Charcoal",
                  "updateCheckEnabled": False, "laboratoryExtension": {"operator": "night shift"}}
        json_file(settings, config)
        report["before"] = desktop("rust", exe, fixture, NATIVE_PREDECESSOR)
        protected = snapshot([data, note])
        before_install = snapshot([settings])
        output = options.report.with_suffix(".wizard") if options.report else work / "wizard"
        report["sideBySide"] = check_side_by_side(new, install, work / "Second Rust installation", output, version)
        report["unavailablePredecessor"] = check_unavailable_predecessor(new, install, work / "Available Rust installation", version)
        wizard = drive_wizard(new, install, output, "native-upgrade")
        report["wizard"] = wizard
        exe, uninstaller = installed(version, install, "user")
        if exe.with_name("tf-app.exe").exists():
            raise AssertionError("The in-place upgrade left the previous Rust executable installed")
        verify(before_install)
        verify(protected)
        report["after"] = desktop("relocated", exe, fixture, version)
        saved = json.loads(settings.read_bytes())
        if any(saved.get(key) != value for key, value in config.items()):
            raise AssertionError("Native upgrade changed preferences or the selected data folder")
        protected.update(snapshot([settings]))
        run_setup(uninstaller)
        wait_removed(exe)
        report["protected"] = verify(protected)
        print(json.dumps(report, ensure_ascii=True), flush=True)
