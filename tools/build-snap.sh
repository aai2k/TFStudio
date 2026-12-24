#!/usr/bin/env bash
# Run on a disposable Ubuntu 24.04 amd64 builder with Snapcraft installed.
set -euo pipefail

deb=$(realpath "$1")
output=$(realpath -m "$2")
root=$(cd "$(dirname "$0")/.." && pwd)
if [[ $(dpkg-deb --field "$deb" Package) != tfstudio || $(dpkg-deb --field "$deb" Architecture) != amd64 ]]; then
    echo "Expected the TFStudio amd64 Debian package" >&2
    exit 1
fi

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p package snap/gui
cp "$deb" package/tfstudio.deb
cp "$root/packaging/snap/snapcraft.yaml" snap/
dpkg-deb --fsys-tarfile "$deb" | tar -xO --wildcards '*usr/share/icons/hicolor/256x256@2/apps/tfstudio.png' > snap/gui/icon.png
snapcraft pack --destructive-mode --output tfstudio.snap
mv tfstudio.snap "$output"
