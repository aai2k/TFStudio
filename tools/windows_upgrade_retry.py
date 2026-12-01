"""Interrupt a real installer after legacy retirement starts, then check the retry."""

import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import subprocess
from time import monotonic, sleep
import winreg

from windows_upgrade_fixture import sha256, snapshot, verify_install_tree, write
from windows_upgrade_host import LEGACY_VERSION, registrations


def pending(scope):
    hive = winreg.HKEY_CURRENT_USER if scope == "user" else winreg.HKEY_LOCAL_MACHINE
    try:
        key = winreg.OpenKey(hive, r"Software\TFStudio\Setup", access=winreg.KEY_READ | winreg.KEY_WOW64_64KEY)
        with key:
            value, kind = winreg.QueryValueEx(key, "PendingElectronUpgrade")
    except FileNotFoundError:
        return None
    if kind != winreg.REG_MULTI_SZ:
        raise AssertionError("Unexpected upgrade recovery marker type")
    return [Path(folder).resolve() for folder in value]


def stop_own_tree(process):
    if process.poll() is None:
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(process.pid)], check=True, capture_output=True, timeout=15)
    process.wait(timeout=15)


def interrupt(artifact, old_uninstaller, scope, version):
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Installer interruption requires an isolated GitHub-hosted runner")
    folder = old_uninstaller.parent
    if not old_uninstaller.is_file() or pending(scope):
        raise AssertionError("Expected a complete, unmarked Electron installation")
    process = subprocess.Popen([artifact, "/S", "/allusers" if scope == "machine" else "/currentuser"])
    try:
        deadline = monotonic() + 200
        while old_uninstaller.exists() and process.poll() is None and monotonic() < deadline:
            sleep(0.005)
        if old_uninstaller.exists():
            raise AssertionError(f"Installer did not enter legacy retirement (exit={process.poll()})")
    finally:
        stop_own_tree(process)
    entries = registrations()
    if {row["version"] for row in entries if row["scope"] == scope} != {LEGACY_VERSION, version}:
        raise AssertionError(f"Test did not interrupt between retirement and deregistration: {entries}")
    if pending(scope) != [folder, folder]:
        raise AssertionError(f"Interrupted migration lost its recovery marker for {folder}")
    return {"registrations": entries, "marker": [str(path) for path in pending(scope)]}


def check_redirected_retry(setup, other, scope):
    write(other / "notes.txt", b"unrelated install destination")
    before = snapshot([other])
    old_marker = pending(scope)
    try:
        setup(other)
    except subprocess.CalledProcessError as error:
        if pending(scope) != old_marker or (other / "TFStudio.exe").exists():
            raise AssertionError("A rejected redirect changed the installation") from error
        return {"exitCode": error.returncode, "protected": verify_install_tree(other, before)}
    raise AssertionError("An interrupted installation was allowed to resume in a different directory")


def check_previous_rust_name(exe, scope, reinstall):
    """Recreate the native preview's registered filename on the isolated upgrade runner."""
    rows = [row for row in registrations() if row["scope"] == scope and row["binary"] == exe.name]
    if len(rows) != 1 or rows[0]["mainSha256"].lower() != sha256(exe):
        raise AssertionError("Expected the registered native program before testing its previous name")
    hive = winreg.HKEY_CURRENT_USER if scope == "user" else winreg.HKEY_LOCAL_MACHINE
    previous = exe.with_name("tf-app.exe")
    key = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\TFStudio"
    with winreg.OpenKey(hive, key, access=winreg.KEY_SET_VALUE | winreg.KEY_WOW64_64KEY) as registration:
        exe.rename(previous)
        winreg.SetValueEx(registration, "MainBinaryName", 0, winreg.REG_SZ, previous.name)
    reinstall()
    if previous.exists() or sha256(exe) != rows[0]["mainSha256"].lower():
        raise AssertionError("Setup failed to replace the registered preview executable")


def check_locked(path, action):
    """Deny write/delete sharing on the program while allowing ordinary reads and checksums."""
    original = snapshot([path.parent])
    registry = registrations()
    kernel = ctypes.windll.kernel32
    kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                                   wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    kernel.CreateFileW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.CreateFileW(str(path), 0x80000000, 1, None, 3, 0x80, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError()
    try:
        try:
            action()
        except subprocess.CalledProcessError as error:
            code = error.returncode
        else:
            raise AssertionError(f"Setup/uninstall accepted the locked program {path}")
    finally:
        kernel.CloseHandle(handle)
    if registry != registrations():
        raise AssertionError("Locked-file refusal altered the registered application")
    return {"exitCode": code, "file": path.name, "installation": verify_install_tree(path.parent, original)}


def hold_registered_exe(exe, install):
    record, = registrations()
    digest = sha256(exe)
    if Path(record["dir"].strip('"')).resolve(strict=True) != install or digest.casefold() != record["mainSha256"].casefold():
        raise AssertionError("Only the registered and checksum-verified candidate may be moved aside")
    held = install / "operator copy of application.exe"
    if held.exists() or exe.resolve(strict=True).parent != install or held.resolve().parent != install:
        raise ValueError("Unexpected repair test path")
    exe.rename(held)
    return held, digest
