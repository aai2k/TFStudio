"""Drive the native NSIS upgrade wizard on a disposable Windows Actions desktop."""

import json
import os
from pathlib import Path
import subprocess
from time import monotonic, sleep

from windows_wizard_controls import (
    active_page, click, click_forward, control, owner, screenshot, set_text, windows,
)


def select_options(buttons, state):
    for button in buttons:
        label = button["text"].lower()
        if label == "uninstall before installing":
            raise AssertionError("Setup still asks to uninstall before choosing a directory")
        if any(text in label for text in ("for me only", "only for me", "just for me", "just me", "current user")):
            if button["checked"] != 1:
                click(button)
                return True
            state["currentUser"] = True
        if label in ("run tfstudio", "create desktop shortcut") and button["checked"] == 1:
            click(button)
            return True
    return False


def finish(dialog, state):
    click_forward(dialog)
    state["finishClicked"] = monotonic()


def advance_directory(controls, state, cancel):
    edits = [c for c in controls if c["class"] == "Edit" and os.path.isabs(c["text"])]
    if not edits:
        return False
    expected = state["expected"]
    folder = next((entry for entry in edits if Path(entry["text"]) == expected), None)
    if folder is None:
        raise AssertionError(f"Wizard offered {[entry['text'] for entry in edits]} instead of {expected}")
    destination = state.pop("destination", None)
    if destination:
        set_text(folder, destination)
        state["expected"] = destination
        return True
    state["directory"] = True
    if state["mode"] == "cancel":
        click(cancel)
        state["cancelled"] = True
        return True
    return False


def advance(dialog, controls, state):
    available = [c for c in controls if c["class"] == "Button" and c["enabled"]]
    if select_options(available, state):
        return
    buttons = {c["id"]: c for c in available if c["text"]}
    if advance_directory(controls, state, buttons.get(2)):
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
            click_forward(dialog)


def run_pages(process, state, output, pages):
    deadline = monotonic() + 130
    while process.poll() is None and monotonic() < deadline:
        sleep(0.25)
        active = active_page(process.pid)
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
            raise AssertionError("Setup opened a separate predecessor uninstaller")
        advance(hwnd, controls, state)
    if process.poll() is None:
        visible = [control(h)["text"] for h in windows() if owner(h) == process.pid]
        raise TimeoutError(f"Installer wizard did not exit. Visible windows: {visible}, clicked Finish: {'finishClicked' in state}")


def drive_wizard(exe, expected, output, mode, destination=None):
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Native installer UI testing requires a disposable GitHub-hosted runner")
    output.mkdir(parents=True, exist_ok=True)
    state = {"expected": expected, "destination": destination, "mode": mode,
             "currentUser": False, "directory": False, "cancelled": False}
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
    return {"screens": len(pages), "exitCode": process.returncode, "directory": str(destination or expected),
            "scope": "current user"}
