import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from release_draft import GROUPS, MANIFEST, ROOT, collect, digest, upload

VERSION = "2.2.0"
COMMIT = "a" * 40


class ReleaseDraftTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.output = self.root / "release"
        self.spec = json.loads((ROOT / "packaging/release-files.json").read_text().replace("{version}", VERSION))
        for group, target in GROUPS.items():
            folder = self.root / f"TFStudio-{target}-{COMMIT}"
            folder.mkdir()
            for name in self.spec[group]:
                (folder / name).write_bytes(name.encode())
            (folder / MANIFEST).write_text("".join(f"{digest(folder / name)}  ./{name}\n" for name in self.spec[group]))

    def collect(self):
        collect(VERSION, COMMIT, self.root, self.output)

    def test_incomplete_or_corrupt_artifact_stops_before_staging(self):
        file = next(self.root.glob("TFStudio-*/*.flatpak"))
        file.write_bytes(b"wrong")
        with self.assertRaisesRegex(ValueError, "Checksum mismatch"):
            self.collect()
        file.unlink()
        with self.assertRaisesRegex(ValueError, "missing files"):
            self.collect()
        self.assertFalse(self.output.exists())

    def test_appimage_update_file_is_required(self):
        control = next(self.root.glob(f"TFStudio-*/TFStudio_{VERSION}_amd64.AppImage.zsync"))
        control.unlink()
        with self.assertRaisesRegex(ValueError, "missing files"):
            self.collect()
        self.assertFalse(self.output.exists())

    def test_both_mac_images_are_required(self):
        for arch in ("arm64", "x86_64"):
            with self.subTest(arch=arch):
                image = next(self.root.glob(f"TFStudio-*/TFStudio-{VERSION}-macOS-{arch}.dmg"))
                original = image.read_bytes()
                image.unlink()
                with self.assertRaisesRegex(ValueError, "missing files"):
                    self.collect()
                self.assertFalse(self.output.exists())
                image.write_bytes(original)

    def test_eight_verified_files_and_one_combined_manifest(self):
        self.collect()
        self.assertEqual(len(list(self.output.iterdir())), 9)
        manifest = (self.output / MANIFEST).read_text().splitlines()
        self.assertEqual(len(manifest), 8)
        for arch in ("arm64", "x86_64"):
            name = f"TFStudio-{VERSION}-macOS-{arch}.dmg"
            self.assertIn(f"{digest(self.output / name)}  {name}", manifest)

    def test_repair_and_retry_preserve_notes_and_unrelated_assets(self):
        self.collect()
        state = {"draft": True, "target_commitish": COMMIT, "html_url": "draft", "body": "review",
                 "assets": [{"name": "other", "digest": "other"}, {"name": MANIFEST, "digest": "old"}]}
        calls = []

        def fake_gh(*args):
            calls.append(args[1])
            if args[1] == "delete-asset":
                state["assets"] = [asset for asset in state["assets"] if asset["name"] != args[3]]
            elif args[1] == "upload":
                file = Path(args[3])
                state["assets"].append({"name": file.name, "digest": "sha256:" + digest(file)})
            else:
                self.fail(str(args))

        with patch.dict("os.environ", GITHUB_REPOSITORY="test/example", PREVIOUS_SHA=""), patch("release_draft.release_for", return_value=state), \
                patch("release_draft.gh", side_effect=fake_gh), patch("subprocess.check_output", return_value=""):
            upload(VERSION, COMMIT, self.output)
            self.assertEqual(calls, ["delete-asset"] + ["upload"] * 9)
            self.assertEqual(state["assets"][-1]["name"], MANIFEST)
            calls.clear()
            upload(VERSION, COMMIT, self.output)
            self.assertEqual(calls, [])
            self.assertEqual(state["body"], "review")
            self.assertEqual(state["assets"][0]["name"], "other")
            for draft, source in [(False, COMMIT), (True, "b" * 40)]:
                state.update(draft=draft, target_commitish=source)
                with self.assertRaisesRegex(ValueError, "published or belongs"):
                    upload(VERSION, COMMIT, self.output)
            self.assertEqual(calls, [])

    def test_create_draft_for_the_reviewed_commit(self):
        self.collect()
        state = {}

        def fake_gh(*args):
            if args[1] == "create":
                self.assertEqual(args[args.index("--target") + 1], COMMIT)
                self.assertIn("--draft", args)
                state.update(draft=True, target_commitish=COMMIT, html_url="draft", assets=[])
            else:
                self.assertEqual(args[1], "upload")
                file = Path(args[3])
                state["assets"].append({"name": file.name, "digest": "sha256:" + digest(file)})

        with patch.dict("os.environ", GITHUB_REPOSITORY="test/example", PREVIOUS_SHA=""), \
                patch("release_draft.release_for", side_effect=[None, None, state, state]), \
                patch("release_draft.gh", side_effect=fake_gh), patch("subprocess.check_output", return_value=""), \
                patch("release_draft.sleep") as wait:
            upload(VERSION, COMMIT, self.output)
        wait.assert_called_once_with(1)
        self.assertEqual(len(state["assets"]), 9)

    def test_replace_only_the_previously_reviewed_draft(self):
        self.collect()
        old = "c" * 40
        assets = [{"name": file.name, "digest": "sha256:" + digest(file)} for file in self.output.iterdir()]
        state = {"draft": True, "target_commitish": old, "assets": assets, "html_url": "draft", "body": "review"}
        def fake_gh(*args):
            if args[1] == "delete-asset":
                state["assets"] = [asset for asset in state["assets"] if asset["name"] != MANIFEST]
            elif args[1] == "edit":
                state["target_commitish"] = args[-1]
            else:
                self.assertEqual(args[1], "upload")
                self.assertEqual(Path(args[3]).name, MANIFEST)
                state["assets"].append({"name": MANIFEST, "digest": "sha256:" + digest(self.output / MANIFEST)})
        with patch.dict("os.environ", GITHUB_REPOSITORY="test/example", PREVIOUS_SHA=old), \
                patch("release_draft.release_for", return_value=state), patch("release_draft.gh", side_effect=fake_gh), \
                patch("subprocess.check_output", return_value=""):
            upload(VERSION, COMMIT, self.output)
        self.assertEqual((state["target_commitish"], state["body"]), (COMMIT, "review"))
