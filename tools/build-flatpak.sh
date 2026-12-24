#!/usr/bin/env bash
set -euo pipefail

deb=$(realpath "$1")
bundle=$(realpath -m "$2")
root=$(cd "$(dirname "$0")/.." && pwd)
source "$root/packaging/flatpak/repository.sh"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

sign=()
origin=()
if [[ -v TFSTUDIO_FLATPAK_REPO || -v TFSTUDIO_FLATPAK_REPO_URL || -v TFSTUDIO_FLATPAK_SIGNING_KEY ]]; then
    prepare_flatpak_repo
    sign=("--gpg-sign=$key")
    origin=("--repo-url=$url" "--gpg-keys=$work/public.gpg")
fi

version=$(dpkg-deb --field "$deb" Version)
if [[ ! $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo 'Expected a TFStudio release version in the Debian package.' >&2
    exit 1
fi
dpkg-deb --extract "$deb" "$work/deb"
date=$(date -u -r "$work/deb/usr/bin/tfstudio" +%F)
sed -e "s/@VERSION@/$version/g" -e "s/@DATE@/$date/g" \
    "$root/packaging/flatpak/$app_id.metainfo.xml.in" > "$work/deb/$app_id.metainfo.xml"
cp "$root/packaging/flatpak/$app_id.yml" "$work/"
flatpak remote-add --user --if-not-exists flathub "$flathub"
flatpak-builder --user --install-deps-from=flathub --state-dir="$work/state" \
    "${sign[@]}" --repo="$work/repo" "$work/build" "$work/$app_id.yml"
flatpak build-bundle --runtime-repo="$flathub" "${origin[@]}" "$work/repo" "$bundle" "$app_id"
if ((${#sign[@]})); then
    stage_flatpak_repo
fi
