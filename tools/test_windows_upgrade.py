import ctypes
import subprocess
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from types import ModuleType
import unittest
from unittest.mock import Mock, patch

from upgrade_files import NATIVE_PREDECESSOR, newer_than
from windows_upgrade_host import LEGACY_VERSION, candidate_version, desktop, installed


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

    def test_candidate_version_is_checked_at_the_relocated_program_folder(self):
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

    def test_desktop_passes_candidate_version_and_preserves_legacy_rollback_version(self):
        fixture = ("data", "sample.tfs", "state.json", "28")
        with patch.object(subprocess, "check_output", return_value="{}") as run:
            desktop("relocated", "TFStudio.exe", fixture, "2.2.1")
            self.assertEqual(run.call_args.args[0][2:], ["relocated", "TFStudio.exe", "2.2.1", *fixture])
            desktop("rollback", "TFStudio.exe", fixture)
            self.assertEqual(run.call_args.args[0][2:], ["rollback", "TFStudio.exe", LEGACY_VERSION, *fixture])

    def test_wizard_selects_uninstall_first_and_confirms_the_predecessor_uninstaller(self):
        win32 = Mock()
        with patch.object(ctypes, "windll", win32, create=True), patch.object(
            ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE, create=True
        ):
            native = runpy.run_path(str(Path(__file__).with_name("windows_wizard_controls.py")))
        controls = ModuleType("windows_wizard_controls")
        for name in ("active_page", "advance_uninstaller", "click", "click_finish", "control",
                     "owner", "screenshot", "windows"):
            setattr(controls, name, Mock())
        controls.required_radio = native["required_radio"]
        with patch.dict(sys.modules, {"windows_wizard_controls": controls}):
            wizard = runpy.run_path(str(Path(__file__).with_name("windows_upgrade_wizard.py")))
        self.assertEqual(native["required_radio"]("current user", "install"), "currentUser")
        self.assertIsNone(native["required_radio"]("uninstall before installing", "install"))
        choice = {"text": "Uninstall before installing", "checked": 0}
        state = {"mode": "native-upgrade", "maintenance": False, "uninstallConfirmed": False}
        self.assertTrue(wizard["select_options"]([choice], state))
        controls.click.assert_called_once_with(choice)
        choice["checked"] = 1
        self.assertFalse(wizard["select_options"]([choice], state))
        self.assertTrue(state["maintenance"])
        confirm = {"class": "Button", "id": 1, "enabled": True, "text": "Uninstall", "handle": 101}
        close = {**confirm, "text": "Close", "handle": 102}
        ok = {**confirm, "text": "OK", "handle": 103}
        language = {"class": "ComboBox", "id": 1002, "enabled": True, "text": "English"}
        with self.assertRaises(AssertionError):
            native["advance_uninstaller"]([ok])
        self.assertFalse(native["advance_uninstaller"]([language, ok]))
        win32.user32.PostMessageW.assert_called_once_with(103, 0x00F5, 0, 0)
        self.assertTrue(native["advance_uninstaller"]([confirm]))
        self.assertFalse(native["advance_uninstaller"]([close]))
        win32.user32.PostMessageW.assert_any_call(101, 0x00F5, 0, 0)
        win32.user32.PostMessageW.assert_called_with(102, 0x00F5, 0, 0)
