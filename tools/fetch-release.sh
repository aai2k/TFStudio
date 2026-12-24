#!/usr/bin/env bash
# Only publish the latest stable build from main. Verify each manifest against
# the tag's source commit before using any checksums from it.
set -euo pipefail

repo=aai2k/TFStudio
version=$1
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
latest=$(gh api "repos/$repo/releases/latest" --jq 'select(.draft == false and .prerelease == false) | .tag_name')
[[ $latest == "$version" ]] || { echo "Expected latest stable release $latest" >&2; exit 1; }

download() {
    local tag=$1 file=$2 sha actual
    sha=$(git rev-parse --verify "refs/tags/$tag^{commit}")
    git merge-base --is-ancestor "$sha" HEAD
    gh release download "$tag" -R "$repo" -p "$file" -p SHA256SUMS.txt
    gh attestation verify SHA256SUMS.txt --repo "$repo" --source-digest "$sha" \
        --signer-workflow "$repo/.github/workflows/release-rehearsal.yml"
    actual=$(sha256sum "$file")
    grep -Fxq "$actual" SHA256SUMS.txt
}

debian() (
    local tag=$1 file="TFStudio_${1}_amd64.deb"
    mkdir -p "$2"
    cd "$2"
    download "$tag" "$file"
    [[ $(dpkg-deb -f "$file" Version) == "$tag" ]]
    [[ $(dpkg-deb -f "$file" Package) == tfstudio ]]
    [[ $(dpkg-deb -f "$file" Architecture) == amd64 ]]
    git show "refs/tags/$tag:LICENSE" > "tfstudio-bin-$tag-LICENSE"
)

case "$2" in
    flatpak) download "$version" "TFStudio-$version-x86_64.flatpak" ;;
    stores)
        previous=$(gh release list -R "$repo" --exclude-drafts --exclude-pre-releases --limit 100 \
            --json tagName --jq '.[].tagName' | grep -Ex '[0-9]+\.[0-9]+\.[0-9]+' | sort -Vu |
            awk -v latest="$version" '$0 == latest {print prev} {prev = $0}')
        [[ -n $previous ]] || { echo "No previous stable release for the upgrade test" >&2; exit 1; }
        debian "$previous" packages/previous
        debian "$version" packages/current
        ;;
    *) echo "Choose flatpak or stores" >&2; exit 1 ;;
esac
