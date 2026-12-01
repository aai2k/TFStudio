"""Drive the native NSIS upgrade wizard on a disposable Windows Actions desktop."""

import json
import os
from pathlib import Path
import subprocess
from time import monotonic, sleep

from windows_wizard_controls import (
    active_page, advance_uninstaller, click, click_finish, control, owner, required_radio, screenshot, windows,
)


def select_options(buttons, state):
    for button in buttons:
        label = button["text"].lower()
        required = required_radio(label, state["mode"])
        if required:
            if button["checked"] != 1:
                click(button)
                return True
            state[required] = True
        if label in ("run tfstudio", "create desktop shortcut") and button["checked"] == 1:
            click(button)
            return True
    return False


def finish(dialog, state):
    click_finish(dialog)
    state["finishClicked"] = monotonic()


def advance(dialog, controls, state):
    available = [c for c in controls if c["class"] == "Button" and c["enabled"]]
    if select_options(available, state):
        return
    buttons = {c["id"]: c for c in available if c["text"]}
    edits = [c["text"] for c in controls if c["class"] == "Edit" and os.path.isabs(c["text"])]
    if edits:
        if not any(Path(value) == state["expected"] for value in edits):
            raise AssertionError(f"Wizard offered {edits} instead of the existing installation {state['expected']}")
        state["directory"] = True
        if state["mode"] == "cancel":
            click(buttons[2])
            state["cancelled"] = True
            return
    if state["cancelled"]:
        if 6 in buttons:
            click(buttons[6])
        return
    if 1 in buttons:
        forward = buttons[1]
        if forward["text"].lower() in ("install", "finish", "close") and not state["directory"]:
            raise AssertionError("Wizard skipped the existing installation directory")
        if forward["text"].lower() == "finish":
            finish(dialog, state)
        else:
            click(forward)


def run_pages(process, state, output, pages):
    deadline = monotonic() + 130
    while process.poll() is None and monotonic() < deadline:
        sleep(0.25)
        active = active_page(process.pid, state["maintenance"])
        if not active:
            continue
        hwnd, controls, previous = active
        view = [{k: v for k, v in c.items() if k != "handle"} for c in controls if c["text"]]
        if pages and pages[-1]["controls"] == view:
            if state.get("finishClicked") and monotonic() - state["finishClicked"] > 3:
                finish(hwnd, state)
            continue
        image = f"{state['mode']}-{len(pages) + 1:02d}.png"
        screenshot(hwnd, output / image)
        pages.append({"image": image, "controls": view, "previousUninstaller": previous})
        if previous:
            state["uninstallConfirmed"] |= advance_uninstaller(controls)
        else:
            advance(hwnd, controls, state)
    if process.poll() is None:
        visible = [control(h)["text"] for h in windows() if owner(h) == process.pid]
        raise TimeoutError(f"Installer wizard did not exit. Visible windows: {visible}, clicked Finish: {'finishClicked' in state}")


def drive_wizard(exe, expected, output, mode):
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Native installer UI testing requires a disposable GitHub-hosted runner")
    output.mkdir(parents=True, exist_ok=True)
    state = {"expected": expected, "mode": mode, "currentUser": False, "directory": False, "cancelled": False,
             "maintenance": False, "uninstallConfirmed": False}
    pages = []
    process = subprocess.Popen([exe])
    try:
        run_pages(process, state, output, pages)
        if not state["directory"] or not state["currentUser"] or (mode != "cancel" and process.returncode) or (
                mode == "cancel" and not state["cancelled"]):
            raise AssertionError(f"Incomplete {mode} run: exit={process.returncode}, state={state}")
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=10)
        (output / f"{mode}.json").write_text(json.dumps(pages, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"screens": len(pages), "exitCode": process.returncode, "directory": str(expected), "scope": "current user",
            "uninstalledPrevious": state["uninstallConfirmed"]}
