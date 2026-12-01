"""Saved user content and byte-level comparisons for the Windows installer rehearsal."""

import json
import os
from pathlib import Path
import shutil
import subprocess

from upgrade_files import entry as entry, sha256 as sha256, snapshot, verify


def locations(layout, scope, work, default):
    if layout == "default":
        base = Path(os.environ["ProgramFiles"]) if scope == "machine" else Path(os.environ["LOCALAPPDATA"]) / "Programs"
        return base / "TFStudio", default
    install = work / "TFStudio custom install"
    if layout == "relocated-install":
        return install, install / "Field coatings"
    return install, (install / "a/b/Coating data" if layout == "inside" else work / "User coating data")


def write(path, contents):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(contents)
    return path


def json_file(path, value):
    return write(path, json.dumps(value, ensure_ascii=False, indent=2).encode("utf-8"))


def install_canaries(install, work):
    loose = [write(install / name, name.encode()) for name in (
        "notes.txt", "results.dat", "AppData/old-profile-note", "resources/lab/recipe.txt", "locales/my-translation.txt",
    )]
    external = work / "junction target"
    write(external / "Projects" / "external.tfs", b"guard the junction target")
    write(external / "Materials" / "custom.catalog.json", b"leave this file alone")
    junction = install / "Shared"
    env = {**os.environ, "TF_UPGRADE_JUNCTION": str(junction), "TF_UPGRADE_TARGET": str(external)}
    subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command",
                    "$ErrorActionPreference='Stop'; New-Item -ItemType Junction "
                    "-Path $env:TF_UPGRADE_JUNCTION -Target $env:TF_UPGRADE_TARGET | Out-Null"],
                   env=env, check=True, timeout=30)
    return [*loose, external, junction]


def verify_install_tree(folder, before):
    after = snapshot([folder])
    changed = [str(p.relative_to(folder)) for p in before.keys() | after.keys() if before.get(p) != after.get(p)]
    if changed:
        raise AssertionError(f"Cancelled or refused setup changed the installation: {sorted(changed)}")
    return {"entries": len(before), "files": sum(len(value) == 64 for value in before.values())}


def check_install_collisions(work, install, registrations, record):
    for filename in ("TFStudio.exe", "uninstall.exe"):
        dest = work / (filename + " test")
        user_file = write(dest / filename, b"user-owned content with an installer filename")
        before = snapshot([dest])
        try:
            install(dest)
        except subprocess.CalledProcessError as error:
            record("installer-refused-" + filename, exitCode=error.returncode, protected=verify_install_tree(dest, before))
        else:
            raise AssertionError(f"Installer accepted an existing user file: {user_file}")
        if registrations():
            raise AssertionError("A refused installation must not register an application")


def place_corpus(data, legacy):
    source = legacy / "tests" / "fixtures" / "designs"
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    for name in manifest["fixtures"]:
        original, = (source / name).glob("*.tfs")
        dest = data / "Projects" / "Compatibility" / name / original.name
        write(dest, original.read_bytes())
        variants = source / name / "catalogs"
        if variants.is_dir():
            shutil.copytree(variants, data / "Original catalog variants" / name)
    catalog = next((source / "user-catalog-no-copy/catalogs/catalog-present/user").glob("*.catalog.json"))
    active = json.loads(catalog.read_text(encoding="utf-8"))
    active["name"] = "Customized laboratory catalog"
    json_file(data / "Materials/user" / catalog.name, active)
    # This design receives a real unsaved editor change in Electron and a separate named save in Rust.
    design = json.loads((source / "builtin-bare-ids-qw-mirror/QW high reflector.tfs").read_text(encoding="utf-8"))
    design.update(id="upgrade-session", name="Upgrade session")
    session_file = json_file(data / "Projects/Upgrade checks/Upgrade session.tfs", design)
    return session_file, len(manifest["fixtures"])


def user_presets(data, design):
    families, = (data / "Projects/Compatibility/operand-families").glob("*.tfs")
    operands = json.loads(families.read_bytes())
    json_file(data / "MeritFunctions/upgrade-merit.tfsm", {
        "ver": 1, "name": "upgrade-merit", "description": "Research target", "operands": operands["meritOperands"],
    })
    json_file(data / "Qualifiers/upgrade-spec.tfsq", {
        "ver": 1, "name": "upgrade-spec", "description": "Customer specification", "qualifiers": operands["qualifiers"],
    })
    json_file(data / "Coatings/upgrade-coating.tfsc", {
        "ver": 1, "name": "upgrade-coating", "layers": design["frontLayers"], "substrate": design["substrate"],
    })
    json_file(data / "IntegralPresets/upgrade-integral.json", {
        "key": "upgrade-integral", "label": "Custom visible transmittance", "char": "T",
        "sourceSpec": {"id": "D65"}, "detectorSpec": {"id": "photopic"}, "band": [410, 720],
    })
    json_file(data / "ReportPresets/upgrade-report.tfsr", {
        "ver": 2, "name": "upgrade-report", "paper": "A4", "blocks": [
            {"type": "title", "on": True, "settings": {}},
            {"type": "spectrum", "on": True, "settings": {"tableStep": 20}},
        ],
    })
    json_file(data / "Branding/branding.json", {
        "ver": 1, "company": "Coating laboratory", "line2": "Metrology", "accent": "#338881",
        "footer": "Saved laboratory template", "designer": "Operator", "logoDataUrl": None,
    })
    json_file(data / "Preferences/window-defaults.json", {
        "version": 1, "analysis": {}, "quickAccess": None, "toolState": {"upgradeExperiment": {"sample": 37}},
    })


def user_data(data, legacy):
    session_file, corpus_count = place_corpus(data, legacy)
    template = json.loads(session_file.read_bytes())
    user_presets(data, template)
    # Layout and file types from the legacy data_folder_end_to_end.mjs test, including loose files.
    for number, name in enumerate(("My Designs/BBAR 400-700", "My Designs/Просветление", "Archive/2026/Q3/old")):
        stem = Path(name).name
        json_file(data / "Projects" / (name + ".tfs"), {
            **template, "id": f"upgrade-{number}", "name": stem,
        })
    write(data / "Coatings/run.bin", bytes(range(256)) * 16)
    for relative in ("MeritFunctions/custom.json", "Qualifiers/custom.json", "IntegralPresets/custom.json",
                     "ReportPresets/custom.json", "Preferences/lab-settings.json"):
        json_file(data / relative, {"author": "coating lab", "values": [5, 7]})
    write(data / "Branding/custom.svg", b'<svg xmlns="http://www.w3.org/2000/svg"><title>Lab</title></svg>')
    (data / "Qualifiers/empty").mkdir()
    write(data / "unknown folder/experiment.dat", bytes(reversed(range(256))))
    return session_file, corpus_count


def changes_since_last_launch(data, settings):
    """Files edited or newly copied into a real installation while Electron is closed."""
    config = json.loads(settings.read_bytes())
    config["laboratoryExtension"] = {"operator": "night shift", "monitors": [4, 7]}
    json_file(settings, config)
    materials = data / "Materials"
    glass, = sorted(glass for glass in (materials / "agf").glob("*.agf") if glass.stem.lower().startswith("schott"))
    write(glass, glass.read_bytes() + b"\r\nCC Custom release rehearsal glass note\r\n")
    write(materials / ".seed-version", b"2")
    mirror = materials / "refractiveindex-db"
    manifest = json_file(mirror / "manifest.json", {"lastUpdated": "2020-01-01", "label": "customized mirror"})
    page = write(mirror / "laboratory data.yml", b"COMMENTS: Private measurement\n")
    duplicate = data / "Projects/Upgrade checks/QW disk copy.tfs"
    original = data / "Projects/Compatibility/builtin-bare-ids-qw-mirror/QW high reflector.tfs"
    write(duplicate, original.read_bytes())
    protected = [glass, manifest, page, duplicate]
    for path in (data / ".tfstudio-write-test", settings.parent / ".write-test"):
        protected.append(write(path, b"pre-existing user file"))
    return snapshot(protected), config["laboratoryExtension"]
