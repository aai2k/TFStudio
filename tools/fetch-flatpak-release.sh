#!/usr/bin/env bash
# Verify the release manifest against the tagged build before trusting its checksums.
set -euo pipefail

version=$1
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
repo=aai2k/TFStudio
latest=$(gh api "repos/$repo/releases/latest" --jq 'select(.draft == false and .prerelease == false) | .tag_name')
[[ $latest == "$version" ]] || { echo "Expected latest stable release $latest" >&2; exit 1; }
sha=$(git rev-parse --verify "refs/tags/$version^{commit}")
git merge-base --is-ancestor "$sha" HEAD
bundle="TFStudio-$version-x86_64.flatpak"
gh release download "$version" -R "$repo" -p "$bundle" -p SHA256SUMS.txt
gh attestation verify SHA256SUMS.txt --repo "$repo" --source-digest "$sha" \
    --signer-workflow "$repo/.github/workflows/release-rehearsal.yml"
# Compare only this bundle, without interpreting paths from the manifest.
actual=$(sha256sum "$bundle")
grep -Fxq "$actual" SHA256SUMS.txt
