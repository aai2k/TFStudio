"""Inspect and operate native controls during the Windows installer rehearsal."""

import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import subprocess

user = ctypes.windll.user32
kernel = ctypes.windll.kernel32
kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel.OpenProcess.restype = wintypes.HANDLE
kernel.QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD),
]
kernel.CloseHandle.argtypes = [wintypes.HANDLE]
# PrintWindow draws physical pixels, including when the desktop scales the dialog.
user.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # PER_MONITOR_AWARE_V2
HANDLE = wintypes.HWND
callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, HANDLE, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback_type, wintypes.LPARAM]
user.EnumChildWindows.argtypes = [HANDLE, callback_type, wintypes.LPARAM]
user.IsWindowVisible.argtypes = [HANDLE]
user.IsWindowEnabled.argtypes = [HANDLE]
user.GetWindowThreadProcessId.argtypes = [HANDLE, ctypes.POINTER(wintypes.DWORD)]
user.GetClassNameW.argtypes = [HANDLE, wintypes.LPWSTR, ctypes.c_int]
user.GetDlgCtrlID.argtypes = [HANDLE]
user.GetDlgItem.argtypes = [HANDLE, ctypes.c_int]
user.GetDlgItem.restype = HANDLE
user.PostMessageW.argtypes = [HANDLE, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.SendMessageTimeoutW.argtypes = [
    HANDLE, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM, wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t),
]
user.GetWindowRect.argtypes = [HANDLE, ctypes.POINTER(wintypes.RECT)]


def windows(parent=None):
    handles = []
    collect = callback_type(lambda hwnd, _data: handles.append(hwnd) or 1)
    if parent is None:
        user.EnumWindows(collect, 0)
    else:
        user.EnumChildWindows(parent, collect, 0)
    return [h for h in handles if user.IsWindowVisible(h)]


def owner(hwnd):
    pid = wintypes.DWORD()
    user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def process_image(pid):
    handle = kernel.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return ""
    try:
        path = ctypes.create_unicode_buffer(32768)
        length = wintypes.DWORD(len(path))
        return path.value if kernel.QueryFullProcessImageNameW(handle, 0, path, ctypes.byref(length)) else ""
    finally:
        kernel.CloseHandle(handle)


def active_page(pid, allow_uninstaller):
    for hwnd in windows():
        window_pid = owner(hwnd)
        previous = allow_uninstaller and window_pid != pid and (
            Path(process_image(window_pid)).name.casefold() == "previous-uninstall.exe")
        if (window_pid == pid or previous) and control(hwnd)["class"] == "#32770":
            controls = [control(h) for h in windows(hwnd)]
            if any(c["class"] == "Button" and c["enabled"] and c["id"] in (1, 6) for c in controls):
                return hwnd, controls, previous
    return None


def message(hwnd, code, param=0, pointer=0):
    result = ctypes.c_size_t()
    user.SendMessageTimeoutW(hwnd, code, param, pointer, 2, 1200, ctypes.byref(result))
    return result.value


def control(hwnd):
    buf = ctypes.create_unicode_buffer(1024)
    user.GetClassNameW(hwnd, buf, len(buf))
    kind = buf.value
    buf.value = ""
    message(hwnd, 0x000D, len(buf), ctypes.addressof(buf))  # WM_GETTEXT also reads cross-process edit boxes.
    info = {"handle": hwnd, "class": kind, "id": user.GetDlgCtrlID(hwnd), "text": buf.value.replace("&", ""),
            "enabled": bool(user.IsWindowEnabled(hwnd))}
    if kind == "Button":
        info["checked"] = message(hwnd, 0x00F0)  # BM_GETCHECK
    return info


def click(item):
    if not item["enabled"] or not user.PostMessageW(item["handle"], 0x00F5, 0, 0):  # BM_CLICK
        raise RuntimeError("Could not click wizard button " + item["text"])


def required_radio(label, mode):
    if any(text in label for text in ("for me only", "only for me", "just for me", "just me", "current user")):
        return "currentUser"
    if mode == "native-upgrade" and label == "uninstall before installing":
        return "maintenance"
    return None


def advance_uninstaller(controls):
    for button in controls:
        if button["class"] != "Button" or button["id"] != 1 or not button["enabled"]:
            continue
        label = button["text"].lower()
        if label in ("uninstall", "close"):
            click(button)
            return label == "uninstall"
        if label == "ok" and any(
            item["class"] == "ComboBox" and item["id"] == 1002 and item["text"] == "English"
            for item in controls
        ):
            click(button)
            return False
    raise AssertionError("Previous uninstaller offered no supported action")


def screenshot(hwnd, path):
    rect = wintypes.RECT()
    if not user.GetWindowRect(hwnd, ctypes.byref(rect)):
        raise RuntimeError("The wizard has no window rectangle")
    env = dict(os.environ, TF_CAPTURE_HANDLE=str(hwnd), TF_CAPTURE_FILE=str(path),
               TF_CAPTURE_WIDTH=str(rect.right - rect.left), TF_CAPTURE_HEIGHT=str(rect.bottom - rect.top))
    script = r"""
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace Wizard -Name Window -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool PrintWindow(System.IntPtr hwnd, System.IntPtr hdc, uint flags);
'@
$b = [Drawing.Bitmap]::new([int]$env:TF_CAPTURE_WIDTH, [int]$env:TF_CAPTURE_HEIGHT)
$g = [Drawing.Graphics]::FromImage($b)
$dc = $g.GetHdc()
try {
    if (![Wizard.Window]::PrintWindow([IntPtr]::new([long]$env:TF_CAPTURE_HANDLE), $dc, 2)) { throw 'PrintWindow failed' }
} finally {
    $g.ReleaseHdc($dc)
    $g.Dispose()
}
try {
    $colors = [Collections.Generic.HashSet[int]]::new()
    for ($y=5; $y -lt $b.Height; $y+=11) {
        for ($x=5; $x -lt $b.Width; $x+=11) { [void]$colors.Add($b.GetPixel($x,$y).ToArgb()) }
    }
    if ($colors.Count -lt 5) { throw 'Blank wizard capture' }
    $b.Save($env:TF_CAPTURE_FILE, [Drawing.Imaging.ImageFormat]::Png)
} finally { $b.Dispose() }
"""
    subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
                   env=env, check=True, timeout=15)


def click_finish(dialog):
    # The NSIS navigation buttons belong to the top-level dialog. An embedded
    # page can also expose IDOK. Notify the wizard with its own enabled button.
    button = user.GetDlgItem(dialog, 1)
    if not button or not user.IsWindowEnabled(button) or control(button)["text"].lower() != "finish":
        raise AssertionError("The native Finish button is unavailable")
    if not user.PostMessageW(dialog, 0x0111, 1, button):  # WM_COMMAND, IDOK, BN_CLICKED
        raise RuntimeError("The wizard did not receive the Finish command")
