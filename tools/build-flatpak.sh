#!/usr/bin/env bash
set -euo pipefail

deb=$(realpath "$1")
bundle=$(realpath -m "$2")
root=$(cd "$(dirname "$0")/.." && pwd)
app_id=xyz.tfstudio.TFStudio
flathub=https://dl.flathub.org/repo/flathub.flatpakrepo
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

dpkg-deb --extract "$deb" "$work/deb"
cp "$root/packaging/flatpak/$app_id.yml" "$work/"
flatpak remote-add --user --if-not-exists flathub "$flathub"
flatpak-builder --user --install-deps-from=flathub --state-dir="$work/state" \
    --repo="$work/repo" "$work/build" "$work/$app_id.yml"
flatpak build-bundle --runtime-repo="$flathub" "$work/repo" "$bundle" "$app_id"
