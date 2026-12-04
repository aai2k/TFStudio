"""Verify the package artifacts and attach them to a draft for this exact commit."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from time import sleep

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = "SHA256SUMS.txt"
GROUPS = {
    "windows": "x86_64-pc-windows-msvc",
    "linux": "x86_64-unknown-linux-gnu",
    "flatpak": "Flatpak-x86_64",
    "macos_arm64": "aarch64-apple-darwin",
    "macos_intel": "x86_64-apple-darwin",
}


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def collect(version, sha, artifacts, output):
    spec = json.loads((ROOT / "packaging/release-files.json").read_text().replace("{version}", version))
    verified = {}
    for group, target in GROUPS.items():
        folder = artifacts / f"TFStudio-{target}-{sha}"
        names = spec[group]
        if {p.name for p in folder.iterdir()} != {*names, MANIFEST}:
            raise ValueError(f"Unexpected or missing files in {folder}")
        checks = {}
        for line in (folder / MANIFEST).read_text().splitlines():
            match = re.fullmatch(r"([a-f0-9]{64}) [ *](?:\./)?([^/\\]+)", line)
            if not match or match[2] in checks:
                raise ValueError(f"Invalid checksum line in {folder}: {line}")
            checks[match[2]] = match[1]
        if set(checks) != set(names):
            raise ValueError(f"Incomplete checksum list in {folder}")
        for name in names:
            file = folder / name
            if not file.stat().st_size or digest(file) != checks[name]:
                raise ValueError(f"Checksum mismatch: {name}")
            verified[name] = (file, checks[name])
    output.mkdir(parents=True, exist_ok=False)
    for name, (file, _) in verified.items():
        shutil.copyfile(file, output / name)
    (output / MANIFEST).write_text("".join(f"{value}  {name}\n" for name, (_, value) in sorted(verified.items())))


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True).strip()


def release_for(repo, version):
    pages = json.loads(gh("api", "--paginate", "--slurp", f"repos/{repo}/releases?per_page=100"))
    return next((release for page in pages for release in page if release["tag_name"] == version), None)


def ensure_candidate(release, version, sha):
    if not release.get("draft") or release.get("target_commitish") != sha:
        raise ValueError(f"Release {version} is published or belongs to a different commit")


def wait_for_draft(repo, version, sha):
    # The releases list can lag a successful create or retarget request.
    for delay in (0, 1, 2, 4, 8):
        if delay:
            sleep(delay)
        release = release_for(repo, version)
        if release and (not release.get("draft") or release.get("target_commitish") == sha):
            ensure_candidate(release, version, sha)
            return release
    raise ValueError(f"GitHub has not listed draft {version} for {sha} after writing it")


def upload(version, sha, folder):
    repo = os.environ["GITHUB_REPOSITORY"]
    tag = "refs/tags/" + version
    refs = subprocess.check_output(["git", "ls-remote", "origin", tag, tag + "^{}"], text=True)
    commits = dict(reversed(line.split()) for line in refs.splitlines())
    if commits and commits.get(tag + "^{}", commits.get(tag)) != sha:
        raise ValueError(f"Tag {version} already points elsewhere")
    release = release_for(repo, version)
    if not release:
        gh("release", "create", version, "-R", repo, "--target", sha, "--draft", "--title", "TFStudio " + version, "--notes", "")
        release = wait_for_draft(repo, version, sha)
    previous = os.environ.get("PREVIOUS_SHA")
    replace_source = previous and previous != sha
    existing_source = release.get("target_commitish") if release and release.get("draft") else None
    if replace_source and existing_source == previous:
        if any(asset["name"] == MANIFEST for asset in release["assets"]):
            gh("release", "delete-asset", version, MANIFEST, "-R", repo, "--yes")
        gh("release", "edit", version, "-R", repo, "--target", sha)
        release = wait_for_draft(repo, version, sha)
    ensure_candidate(release or {}, version, sha)
    wanted = {file.name: "sha256:" + digest(file) for file in folder.iterdir()}
    uploaded = {asset["name"]: asset.get("digest") for asset in release["assets"]}
    changed = [name for name in sorted(wanted) if uploaded.get(name) != wanted[name]]
    # The checksum list is the completion marker. Upload it after the packages.
    if changed:
        if MANIFEST in uploaded:
            gh("release", "delete-asset", version, MANIFEST, "-R", repo, "--yes")
        for name in changed:
            if name != MANIFEST:
                gh("release", "upload", version, str(folder / name), "-R", repo, "--clobber")
        gh("release", "upload", version, str(folder / MANIFEST), "-R", repo)
    final = release_for(repo, version)
    ensure_candidate(final or {}, version, sha)
    received = {asset["name"]: asset.get("digest") for asset in final["assets"]}
    if any(received.get(name) != checksum for name, checksum in wanted.items()):
        raise ValueError("GitHub did not return the expected SHA-256 digests")
    print(final["html_url"])


if __name__ == "__main__":
    command, version, sha, *paths = sys.argv[1:]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version) or not re.fullmatch(r"[0-9a-f]{40}", sha):
        sys.exit("Expected a release version and full Git commit")
    if command == "collect":
        collect(version, sha, *(Path(p) for p in paths))
    elif command == "draft":
        upload(version, sha, Path(paths[0]))
    else:
        sys.exit("Use collect or draft")
