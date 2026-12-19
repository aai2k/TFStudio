import json
import struct
import subprocess
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from types import ModuleType
import unittest
from unittest.mock import Mock, patch

from upgrade_files import NATIVE_PREDECESSOR, newer_than
from windows_upgrade_host import LEGACY_VERSION, candidate_version, desktop, installed, wait_removed


class WindowsUninstallTests(unittest.TestCase):
    def test_registry_change_retries_the_whole_scan_and_checks_other_installs(self):
        exe = Mock()
        exe.exists.return_value = False
        previous = {"scope": "user", "key": "other installation"}
        for code in (2, 259, 1018):
            with self.subTest(winerror=code), patch("windows_upgrade_host.sleep") as pause:
                changed = OSError("Uninstall registry changed")
                changed.winerror = code
                with patch("windows_upgrade_host.registrations", side_effect=[changed, [], [previous]]):
                    wait_removed(exe, remaining=[previous])
                self.assertEqual(pause.call_count, 2)

    def test_registry_access_denied_is_not_retried(self):
        exe = Mock()
        exe.exists.return_value = False
        denied = PermissionError("Registry access denied")
        denied.winerror = 5
        with patch("windows_upgrade_host.registrations", side_effect=[denied, []]):
            with self.assertRaises(PermissionError):
                wait_removed(exe)


class WindowsInstallerArtworkTests(unittest.TestCase):
    source = Path(__file__).resolve().parents[1] / "app" / "src-tauri"
    nsis = json.loads((source / "tauri.windows.conf.json").read_text(encoding="utf-8"))["bundle"]["windows"]["nsis"]

    def test_setup_and_uninstall_use_the_application_icon(self):
        icons = json.loads((self.source / "tauri.conf.json").read_text(encoding="utf-8"))["bundle"]["icon"]
        icon = next(path for path in icons if path.endswith(".ico"))
        for key in ("installerIcon", "uninstallerIcon"):
            with self.subTest(key=key):
                self.assertEqual(self.nsis.get(key), icon)

    def test_scaled_header_uses_full_resolution_artwork(self):
        layout = (self.source / "windows/splash-layout.nsh").read_text(encoding="utf-8")
        self.assertIn("!define MUI_CUSTOMFUNCTION_GUIINIT TFStudioHeader", layout)
        self.assertIn("!define MUI_CUSTOMFUNCTION_UNGUIINIT un.TFStudioHeader", layout)
        banner = self.source.parents[1] / "assets/banner-on-light.png"
        self.assertIn(banner.name, layout)
        bitmap = (self.source / self.nsis["headerImage"]).read_bytes()
        self.assertEqual(struct.unpack_from("<ii", bitmap, 18), (150, 57))
        width, height = struct.unpack_from(">II", banner.read_bytes(), 16)
        self.assertGreaterEqual(width, 2 * 144)
        self.assertGreaterEqual(height, 2 * 38)


class WindowsUpgradeVersionTests(unittest.TestCase):
    def test_native_baseline_skips_self_and_older_releases(self):
        self.assertFalse(newer_than("2.1.0", NATIVE_PREDECESSOR))
        self.assertFalse(newer_than("2.2.0", NATIVE_PREDECESSOR))
        self.assertTrue(newer_than("2.2.1", NATIVE_PREDECESSOR))
        self.assertTrue(newer_than("2.10.0", NATIVE_PREDECESSOR))

    def test_candidate_version_comes_from_either_artifact_in_any_directory(self):
        folder = Path("Candidate packages 2.2.0") / "with spaces"
        self.assertEqual(candidate_version(folder / "TFStudio_2.2.1_x64-setup.exe"), "2.2.1")
        self.assertEqual(candidate_version(folder / "TFStudio-2.2.1-Portable.exe", portable=True), "2.2.1")
        with self.assertRaises(ValueError):
            candidate_version(folder / "TFStudio_2.2.1_x64-setup.exe", portable=True)

    def test_candidate_registration_is_checked_at_the_selected_program_folder(self):
        with TemporaryDirectory() as temporary:
            target = Path(temporary).resolve() / "Rust custom install"
            target.mkdir()
            exe = target / "TFStudio.exe"
            uninstaller = target / "uninstall.exe"
            exe.touch()
            uninstaller.touch()
            row = {
                "version": "2.2.1", "scope": "user", "dir": str(target),
                "uninstall": f'"{uninstaller}"', "binary": exe.name,
            }
            with patch("windows_upgrade_host.registrations", return_value=[row]):
                self.assertEqual(installed("2.2.1", target, "user"), (exe, uninstaller))
                with self.assertRaises(AssertionError):
                    installed("2.2.0", target, "user")
            prior = target.with_name("Prior TFStudio install")
            other = {**row, "dir": str(prior), "uninstall": f'"{prior / "uninstall.exe"}"'}
            with patch("windows_upgrade_host.registrations", return_value=[other, row]):
                self.assertEqual(installed("2.2.1", target, "user", alongside=True), (exe, uninstaller))
                with self.assertRaises(AssertionError):
                    installed("2.2.1", target, "user")

    def test_desktop_passes_candidate_version_and_preserves_legacy_rollback_version(self):
        fixture = ("data", "sample.tfs", "state.json", "28")
        with patch.object(subprocess, "check_output", return_value="{}") as run:
            desktop("relocated", "TFStudio.exe", fixture, "2.2.1")
            self.assertEqual(run.call_args.args[0][2:], ["relocated", "TFStudio.exe", "2.2.1", *fixture])
            desktop("rollback", "TFStudio.exe", fixture)
            self.assertEqual(run.call_args.args[0][2:], ["rollback", "TFStudio.exe", LEGACY_VERSION, *fixture])

    def test_wizard_selects_the_directory_and_rejects_the_separate_uninstaller(self):
        controls = ModuleType("windows_wizard_controls")
        for name in ("active_page", "click", "click_forward", "control", "owner", "screenshot", "set_text", "windows"):
            setattr(controls, name, Mock())
        with patch.dict(sys.modules, {"windows_wizard_controls": controls}):
            wizard = runpy.run_path(str(Path(__file__).with_name("windows_upgrade_wizard.py")))
        previous, destination = (Path.cwd() / name for name in ("Old install", "New install"))
        state = {"mode": "new-location", "currentUser": False, "expected": previous, "destination": destination,
                 "directory": False, "cancelled": False}
        with self.assertRaisesRegex(AssertionError, "uninstall before choosing"):
            wizard["select_options"]([{"text": "Uninstall before installing"}], state)
        user = {"class": "Button", "text": "Current user", "checked": 1, "enabled": True}
        self.assertFalse(wizard["select_options"]([user], state))
        self.assertTrue(state["currentUser"])
        folder = {"class": "Edit", "text": str(previous), "id": 101}
        forward = {"class": "Button", "text": "Install", "id": 1, "enabled": True}
        wizard["advance"](None, [folder, forward], state)
        controls.set_text.assert_called_once_with(folder, destination)
        controls.click.assert_not_called()
        controls.click_forward.assert_not_called()
        wizard["advance"](42, [{**folder, "text": str(destination)}, forward], state)
        controls.click_forward.assert_called_once_with(42)
        controls.click.assert_not_called()
        self.assertTrue(state["directory"])
        controls.active_page.return_value = (1, [forward], True)
        process = Mock(pid=42)
        process.poll.return_value = None
        with self.assertRaisesRegex(AssertionError, "separate predecessor uninstaller"):
            wizard["run_pages"](process, state, Path.cwd(), [])
