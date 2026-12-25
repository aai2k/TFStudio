#!/usr/bin/env bash
# linuxdeploy creates a control file for the build name. Regenerate it for
# the exact case-sensitive asset URL used on GitHub Releases.
set -euo pipefail

info='gh-releases-zsync|aai2k|TFStudio|latest|TFStudio_*_amd64.AppImage.zsync'
if [[ $1 == --update-info ]]; then
    echo "$info"
    exit 0
fi
source_image=$(realpath "$1")
cd "$(dirname "$2")"
image=$(basename "$2")
[[ "$image" =~ ^TFStudio_([0-9]+\.[0-9]+\.[0-9]+)_amd64\.AppImage$ ]]
version=${BASH_REMATCH[1]}

# In extract-and-run mode the runtime forwards these options to the desktop app.
unset APPIMAGE_EXTRACT_AND_RUN
[[ $("$source_image" --appimage-updateinfo) == "$info" ]] || {
    echo 'Missing GitHub AppImage update information' >&2
    exit 1
}
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
(cd "$work" && "$source_image" --appimage-extract 'tfstudio.desktop' >/dev/null)
grep -Fxq "X-AppImage-Version=$version" "$work/squashfs-root/tfstudio.desktop"
install -m755 "$source_image" "$image"
zsyncmake -u "https://github.com/aai2k/TFStudio/releases/download/$version/$image" -o "$image.zsync" "$image"
