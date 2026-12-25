"""Exercise the release checks, a local AUR remote and a simulated Snap Store."""

import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest


ROOT = Path(__file__).resolve().parents[1]
AUR = "ssh://aur@aur.archlinux.org/tfstudio-bin.git"


class StoreUpdates(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.publish = self.root / "publish"
        self.publish.mkdir()
        self.env = {
            "HOME": str(self.root),
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "GIT_ALLOW_PROTOCOL": "file",
            "GIT_CONFIG_NOSYSTEM": "1",
        }

    def stub(self, name, script):
        path = self.root / name
        path.write_text("#!/bin/bash\nset -eu\n" + script)
        path.chmod(0o700)

    def command(self, *args, success=True, stdin=""):
        result = subprocess.run(args, cwd=self.root, env=self.env, input=stdin, text=True, capture_output=True)
        self.assertEqual(result.returncode == 0, success, result.stdout + result.stderr)
        return result.stdout.strip()

    def stub_releases(self):
        self.command("git", "init")
        self.command("git", "config", "user.name", "test")
        self.command("git", "config", "user.email", "test@example.org")
        for version in ("2.3.9", "2.3.10", "2.4.0"):
            (self.root / "LICENSE").write_text(version)
            self.command("git", "add", "LICENSE")
            self.command("git", "commit", "-m", version)
            self.command("git", "tag", version)
        self.env["MODE"] = "ok"
        self.stub("gh", """
case "$1" in
    api) echo 2.4.0 ;;
    release)
        if [[ $2 == list ]]; then git tag --sort=-version:refname; exit 0; fi
        git rev-parse "$3" > expected-sha
        echo "$3" > "$7"
        sha256sum "$7" > SHA256SUMS.txt
        if [[ $MODE == damaged ]]; then echo damaged >> "$7"; fi ;;
    attestation) [[ $MODE != unsigned && "$*" == *"--source-digest $(cat expected-sha)"* ]] ;;
    *) exit 1 ;;
esac
""")

    def test_flatpak_requires_latest_tag_attestation_and_checksum(self):
        self.stub_releases()
        script = ROOT / "tools/fetch-release.sh"
        for mode in ("ok", "damaged", "unsigned"):
            self.env["MODE"] = mode
            self.command("bash", script, "2.4.0", "flatpak", success=mode == "ok")
        self.env["MODE"] = "ok"
        self.command("bash", script, "2.3.10", "flatpak", success=False)

    def test_store_upgrade_uses_the_previous_version_and_each_tags_license(self):
        self.stub_releases()
        self.stub("dpkg-deb", """
case "$3" in
    Version) cat "$2" ;;
    Package) echo tfstudio ;;
    Architecture) echo amd64 ;;
esac
""")
        self.command("bash", ROOT / "tools/fetch-release.sh", "2.4.0", "stores")
        for folder, version in (("current", "2.4.0"), ("previous", "2.3.10")):
            license_file = self.root / "packages" / folder / f"tfstudio-bin-{version}-LICENSE"
            self.assertEqual(license_file.read_text(), version)

    def test_aur_only_pushes_the_recipe_once_and_refuses_downgrades(self):
        remote = self.root / "remote.git"
        self.command("git", "init", "--bare", "-b", "master", remote)
        self.command("git", "config", "--global", f"url.{remote.as_uri()}.insteadOf", AUR)
        script = ROOT / "packaging/aur/publish.sh"
        (self.publish / "extra").write_text("never upload this")
        for version in ("2.4.0", "2.3.0"):
            (self.publish / "PKGBUILD").write_text(f"pkgname=tfstudio-bin\npkgver={version}\n")
            (self.publish / ".SRCINFO").write_text(f"pkgbase = tfstudio-bin\n\tpkgver = {version}\n")
            self.command("bash", script, version, stdin="local", success=version == "2.4.0")
            if version == "2.4.0":
                self.assertIn("already published", self.command("bash", script, version, stdin="local"))
        self.assertEqual(self.command("git", "-C", remote, "rev-list", "--count", "HEAD"), "1")
        files = self.command("git", "-C", remote, "ls-tree", "--name-only", "HEAD")
        self.assertEqual(files.splitlines(), [".SRCINFO", "PKGBUILD"])

    def test_snap_upload_checks_package_and_amd64_stable_channel(self):
        self.env["SNAPCRAFT_STORE_CREDENTIALS"] = "local"
        self.stub("unsquashfs", 'test -z "${SNAPCRAFT_STORE_CREDENTIALS-}"\ncat "$2"')
        self.stub("curl", 'test -z "${SNAPCRAFT_STORE_CREDENTIALS-}"\ncp listing "$3"\necho "$STATUS"')
        self.stub("snapcraft", 'test "$SNAPCRAFT_STORE_CREDENTIALS" = local\necho "$*" > upload')
        snap = self.publish / "tfstudio.snap"
        snap.write_text("name: tfstudio\nversion: 2.4.0\nconfinement: strict\ngrade: stable\n")
        script = ROOT / "packaging/snap/publish.sh"
        upload = self.root / "upload"
        cases = [
            ("", "404", "upload"),
            ("2.3.0", "200", "upload"),
            ("2.4.0", "200", "skip"),
            ("2.5.0", "200", "reject"),
            ("", "503", "reject"),
        ]
        for previous, status, expected in cases:
            with self.subTest(previous=previous, status=status):
                self.env["STATUS"] = status
                listing = {"error-list": [{"code": "resource-not-found"}], "channel-map": [
                    {"channel": {"architecture": arch, "track": "latest", "risk": "stable"}, "version": version}
                    for arch, version in (("arm64", "9.0.0"), ("amd64", previous))
                ]}
                (self.root / "listing").write_text(json.dumps(listing))
                self.command("bash", script, "2.4.0", success=expected != "reject")
                if expected == "upload":
                    self.assertEqual(upload.read_text().strip(), "upload publish/tfstudio.snap --release=latest/stable")
                    upload.unlink()
                else:
                    self.assertFalse(upload.exists())
        self.env["STATUS"] = "404"
        self.command("bash", script, "2.4.1", success=False)
        self.assertFalse(upload.exists())
