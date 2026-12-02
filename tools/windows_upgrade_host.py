"""Windows runner isolation, installed-app registrations, and the real desktop test driver."""

import json
import os
from pathlib import Path
import re
import subprocess
from time import monotonic, sleep

from windows_upgrade_fixture import snapshot, verify, write


DESKTOP = Path(__file__).with_name("windows-upgrade-desktop.mjs")
LEGACY_VERSION = "2.1.0"


def run_setup(installer, *args):
    # NSIS requires /D as the final, unquoted argument, including paths with spaces.
    command = f'"{installer}" /S' + "".join(" " + arg for arg in args)
    subprocess.run(command, executable=str(installer), check=True, timeout=240)


def candidate_version(artifact, *, portable=False):
    spec = Path(__file__).resolve().parents[1] / "packaging/release-files.json"
    setup_name, portable_name = json.loads(spec.read_text(encoding="utf-8"))["windows"]
    prefix, suffix = (portable_name if portable else setup_name).split("{version}")
    match = re.fullmatch(re.escape(prefix) + r"([0-9]+\.[0-9]+\.[0-9]+)" + re.escape(suffix), artifact.name)
    if not match:
        raise ValueError(f"Unexpected Windows release artifact name: {artifact.name}")
    return match[1]


def registrations():
    import winreg

    result = {}
    uninstall = r"Software\Microsoft\Windows\CurrentVersion\Uninstall"
    for hive_name, hive in (("user", winreg.HKEY_CURRENT_USER), ("machine", winreg.HKEY_LOCAL_MACHINE)):
        for view in (winreg.KEY_WOW64_32KEY, winreg.KEY_WOW64_64KEY):
            try:
                root = winreg.OpenKey(hive, uninstall, access=winreg.KEY_READ | view)
            except FileNotFoundError:
                continue
            with root:
                for index in range(winreg.QueryInfoKey(root)[0]):
                    name = winreg.EnumKey(root, index)
                    with winreg.OpenKey(root, name) as key:
                        values = dict(winreg.EnumValue(key, i)[:2] for i in range(winreg.QueryInfoKey(key)[1]))
                    if str(values.get("DisplayName", "")).casefold().split(" ")[0] == "tfstudio":
                        # HKCU has keys exposed through both registry views.
                        result[(hive_name, name, values.get("UninstallString"))] = {
                            "scope": hive_name, "key": name, "version": values.get("DisplayVersion"),
                            "dir": values.get("InstallLocation", ""), "uninstall": values.get("UninstallString", ""),
                            "binary": values.get("MainBinaryName", ""), "mainSha256": values.get("MainSHA256", ""),
                        }
    return list(result.values())


def registered_uninstaller(record):
    match = re.match(r'^"([^"]+)"|^(.+?\.exe)(?:\s|$)', record["uninstall"], re.IGNORECASE)
    return Path(match.group(1) or match.group(2)) if match else None


def installed(version, install, scope, *, alongside=False):
    entries = registrations()
    candidates = [(record, registered_uninstaller(record)) for record in entries if record["scope"] == scope]
    matches = [(record, uninstall) for record, uninstall in candidates
               if uninstall and uninstall.parent.resolve() == install]
    if len(matches) != 1 or matches[0][0]["version"] != version or (not alongside and len(entries) != 1):
        raise AssertionError(f"Expected a {scope} TFStudio {version} entry for {install}, found {entries}")
    record, uninstall = matches[0]
    uninstaller = uninstall.resolve(strict=True)
    directory = record["dir"].strip('"')
    if uninstaller.parent != install or (directory and Path(directory).resolve() != install):
        raise AssertionError(f"Installer did not keep the previous install location {install}: {record}")
    if version != LEGACY_VERSION and record["binary"] != "TFStudio.exe":
        raise AssertionError(f"Unexpected registered Windows executable: {record}")
    exe = (install / "TFStudio.exe").resolve(strict=True)
    if exe.parent != install:
        raise AssertionError(f"Unexpected registered application outside its installation: {record}")
    return exe, uninstaller


def verify_separate_registration(previous):
    entries = registrations()
    if len(entries) != len(previous) + 1 or any(record not in entries for record in previous):
        raise AssertionError(f"Expected a new registration while preserving {previous}, found {entries}")
    return entries


def wait_removed(exe, *, remaining=()):
    limit = monotonic() + 45
    key = lambda row: (row["scope"], row["key"])
    expected = sorted(remaining, key=key)
    while monotonic() < limit:
        if not exe.exists() and sorted(registrations(), key=key) == expected:
            return
        sleep(0.25)
    raise AssertionError(f"Uninstall left {exe} (exists={exe.exists()}) or registry entries {registrations()}")


def hosted_account():
    expected = {"GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_OS": "Windows"}
    if os.name != "nt" or any(os.environ.get(k) != v for k, v in expected.items()):
        raise RuntimeError("This test needs a disposable GitHub-hosted Windows runner.")
    roaming = Path(os.environ["APPDATA"]).resolve(strict=True)
    if not roaming.is_relative_to(Path(os.environ["USERPROFILE"]).resolve(strict=True)):
        raise RuntimeError("Roaming AppData must belong to the disposable account")
    documents = subprocess.check_output(["powershell", "-NoProfile", "-Command",
                                         "[Environment]::GetFolderPath('MyDocuments')"], text=True).strip()
    profile, default = roaming / "TFStudio", Path(documents) / "TFStudio"
    if registrations() or profile.exists() or default.exists():
        raise RuntimeError("This test requires a runner with no existing TFStudio registration, data or profile")
    return profile, default


def desktop(phase, exe, fixture, version=LEGACY_VERSION):
    output = subprocess.check_output(
        ["node", DESKTOP, phase, exe, version, *fixture], text=True, timeout=130,
    )
    return json.loads(output)


def first_legacy_launch(exe, fixture, owned):
    # Electron assigns an ID to a foreign design and a UID to an unstamped catalog.
    # Restore the source bytes after it closes so the candidate sees the actual published fixtures.
    data, *_ = fixture
    foreign, = (data / "Projects/Compatibility/foreign-utf16-no-id").glob("*.tfs")
    lab = data / "Materials/user/user_lab.catalog.json"
    originals = {p: p.read_bytes() for p in (foreign, lab)}
    legacy_owned = {p: digest for p, digest in owned.items() if p not in originals}
    result = {"desktop": desktop("legacy", exe, fixture), "protected": verify(legacy_owned),
              "foreignFixtureReceivedId": bool(json.loads(foreign.read_bytes()).get("id")),
              "catalogReceivedUid": bool(json.loads(lab.read_bytes()).get("uid"))}
    for path, contents in originals.items():
        write(path, contents)
    verify(owned)
    return result, legacy_owned


def session_database(profile):
    db = profile / "Local Storage" / "leveldb"
    if not any(db.glob("*.log")) and not any(db.glob("*.ldb")):
        raise AssertionError("The Electron localStorage database containing the unsaved edit was not created")
    return snapshot([db])


def external_association(create=False):
    """A different viewer selected through the Classes fallback on a virgin test account."""
    import winreg

    classes = r"Software\Classes"
    viewer = "CoatingLab.ExternalDesignViewer"
    command = f'"{Path(os.environ["SystemRoot"]) / "System32" / "notepad.exe"}" "%1"'
    for key_path, expected in ((classes + "\\" + viewer + r"\shell\open\command", command),
                               (classes + r"\.tfs", viewer)):
        if create:
            with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key_path, access=winreg.KEY_WRITE) as key:
                winreg.SetValueEx(key, "", 0, winreg.REG_SZ, expected)
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path) as key:
            answer, _ = winreg.QueryValueEx(key, "")
        if answer != expected:
            raise AssertionError(f"The user's file association changed at {key_path}: {answer}")
    if create:
        import ctypes

        ctypes.windll.shell32.SHChangeNotify(0x08000000, 0, None, None)  # SHCNE_ASSOCCHANGED
    return viewer


def verify_external_association():
    viewer = external_association()
    handler = association_executable(".tfs")
    if handler != (Path(os.environ["SystemRoot"]) / "System32/notepad.exe").resolve(strict=True):
        raise AssertionError(f"Windows changed the user's effective .tfs viewer to {handler}")
    return {"externalTfsAssociation": viewer, "shellOpensTfsWith": str(handler)}


def association_executable(progid):
    """Resolve the command the Windows shell would use for a ProgID or extension."""
    import ctypes
    from ctypes import wintypes

    query = ctypes.windll.shlwapi.AssocQueryStringW
    query.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR,
                      wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    out = ctypes.create_unicode_buffer(32768)
    count = wintypes.DWORD(len(out))
    status = query(0, 2, progid, "open", out, ctypes.byref(count))  # ASSOCSTR_EXECUTABLE
    if status:
        raise OSError(f"The Windows shell could not resolve {progid}: {status & 0xffffffff:#x}")
    return Path(out.value).resolve(strict=True)
