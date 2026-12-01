"""Replace the released Electron portable launcher with the Rust portable, then move it and roll back."""

import argparse
import json
import os
from pathlib import Path
import shutil
import tempfile
from time import monotonic, sleep

from windows_upgrade_fixture import changes_since_last_launch, json_file, sha256, snapshot, user_data, verify, write
from windows_upgrade_host import candidate_version, desktop, first_legacy_launch, hosted_account, registrations, session_database


LEGACY_PORTABLE_SHA256 = "a58922a97f187ee85b1e90bcfc1d35f7d9736401b8f87a78d1767f93146dc7a2"


def copy_binary(source, target, expected):
    if expected is None:
        if target.exists():
            raise FileExistsError(target)
    elif sha256(target) != expected:
        raise AssertionError("Only the verified disposable executable may be replaced")
    shutil.copyfile(source, target)
    if sha256(target) != sha256(source):
        raise AssertionError(f"Copy of {source.name} differs from its release file")


def moved(manifest, previous, new):
    return {new / path.relative_to(previous): digest for path, digest in manifest.items()}


def move_portable(current, destination, work):
    # Only directories immediately under the temporary runner workspace can be moved by this check.
    if current.resolve(strict=True).parent != work or destination.resolve().parent != work or destination.exists():
        raise ValueError(f"Unexpected portable relocation from {current} to {destination}")
    # Windows can briefly deny a folder rename after the portable process exits.
    start = monotonic()
    attempts = 0
    while True:
        attempts += 1
        try:
            current.rename(destination)
            return {"attempts": attempts, "elapsedSeconds": round(monotonic() - start, 3)}
        except PermissionError as error:
            if error.winerror not in (5, 32) or monotonic() - start >= 40:
                raise
            sleep(0.25)


def main(options, report):
    roaming, default = hosted_account()
    base = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    work = Path(tempfile.mkdtemp(prefix="tfstudio-portable-", dir=base)).resolve(strict=True)
    old, new = options.legacy_portable.resolve(strict=True), options.portable.resolve(strict=True)
    version = candidate_version(new, portable=True)
    old_hash, new_hash = sha256(old), sha256(new)
    if old_hash != LEGACY_PORTABLE_SHA256:
        raise ValueError("Expected the published Windows x64 TFStudio 2.1.0 portable SFX")
    report.update(legacySha256=old_hash, rustSha256=new_hash, steps=[])
    folder = work / "Portable before upgrade"
    folder.mkdir()
    exe = folder / "TFStudio-Portable.exe"
    copy_binary(old, exe, None)
    data = folder / "Field coatings"
    profile = folder / "AppData"
    sample, count = user_data(data, options.legacy.resolve(strict=True))
    state = work / "working-copy.json"
    fixture = (data, sample, state, str(count))
    settings = json_file(profile / "settings.json", {
        "folders": {"root": data.name}, "theme": "Charcoal", "locale": "en", "updateCheckEnabled": False,
    })
    note = write(folder / "Operator notes.dat", b"keep this alongside the portable")
    owned = snapshot([data, note])
    # An installed profile can exist alongside a portable copy. Capture it and detect even new entries.
    json_file(roaming / "settings.json", {"folders": {"root": str(default)}, "theme": "Light"})
    write(default / "Projects/installed-only.tfs", b"separate installed copy")
    installed_data = snapshot([roaming, default])

    def record(step, **values):
        verify(installed_data)
        if installed_data != snapshot([roaming, default]) or registrations():
            raise AssertionError("The portable altered the installed profile, the default data, or app registration")
        item = {"step": step, **values}
        report["steps"].append(item)
        print(json.dumps(item, ensure_ascii=True), flush=True)

    first, legacy_owned = first_legacy_launch(exe, fixture, owned)
    record("published-2.1.0-sfx-first-launch", **first)
    edits, extension = changes_since_last_launch(data, settings)
    owned.update(edits)
    electron = session_database(profile)
    copy_binary(new, exe, old_hash)
    record("in-place-exe-replacement", protected=verify(owned), electron=verify(electron))
    record(f"{version}-portable-first-launch", desktop=desktop("rust", exe, fixture, version),
           protected=verify(owned), electron=verify(electron))
    config = json.loads(settings.read_bytes())
    if config["folders"]["root"] != data.name or config.get("laboratoryExtension") != extension:
        raise AssertionError("Portable startup lost the relative data root or a saved setting")
    saved = data / "Projects/Upgrade checks/Saved by Rust.tfs"
    owned.update(snapshot([saved]))
    dest = work / "Portable after relocation"
    record("portable-folder-moved", **move_portable(folder, dest, work))
    owned = moved(owned, folder, dest)
    electron = moved(electron, folder, dest)
    legacy_owned = moved(legacy_owned, folder, dest)
    relocated = (dest / data.name, dest / sample.relative_to(folder), state, str(count))
    exe = dest / exe.name
    if sha256(exe) != new_hash:
        raise AssertionError("Relocated executable differs from the tested Rust portable")
    record(f"relocated-{version}-portable", desktop=desktop("relocated", exe, relocated, version),
           protected=verify(owned), electron=verify(electron))
    copy_binary(old, exe, new_hash)
    record("2.1.0-sfx-rollback", protected=verify(owned), electron=verify(electron))
    record("relocated-2.1.0-sfx-launch", desktop=desktop("rollback", exe, relocated), protected=verify(legacy_owned))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--legacy-portable", required=True, type=Path)
    parser.add_argument("--portable", required=True, type=Path)
    parser.add_argument("--legacy", required=True, type=Path)
    parser.add_argument("--report", type=Path)
    options = parser.parse_args()
    report = {}
    try:
        main(options, report)
        report["passed"] = True
    except Exception as error:
        report.update(passed=False, error=str(error))
        raise
    finally:
        if options.report:
            json_file(options.report, report)
