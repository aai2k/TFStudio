#!/usr/bin/env bash
# Check a signed update without contacting the public host or installing a runtime.
set -euo pipefail

bundle=$(realpath "$1")
repo=$(realpath "$2")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export HOME="$work" XDG_CACHE_HOME="$work/cache" XDG_DATA_HOME="$work/data"
export FLATPAK_USER_DIR="$work/flatpak" XDG_CONFIG_HOME="$work/config"
export XDG_DATA_DIRS="$FLATPAK_USER_DIR/exports/share:/usr/share"
app=xyz.tfstudio.TFStudio
ref=app/$app/x86_64/master
flatpak install --user --bundle --no-pull --no-deps --no-related --noninteractive -y "$bundle"
origin=$(flatpak info --user --show-origin "$ref")
before=$(flatpak info --user --show-commit "$ref")
after=$(ostree --repo="$repo" rev-parse "$ref")
test "$before" != "$after"
url=$(ostree --repo="$FLATPAK_USER_DIR/repo" remote show-url "$origin")
grep -Fxq "Url=$url" "$repo/tfstudio.flatpakrepo"

# Swap the signatures on the summary and index. Flatpak can also look up the index by digest.
cp -a --reflink=auto "$repo" "$work/staged"
cp "$repo/summary.idx.sig" "$work/staged/summary.sig"
find "$work/staged" -name '*.idx.sig' -exec cp "$repo/summary.sig" {} \;
flatpak remote-modify --user --url="file://$work/staged" "$origin"
if flatpak remote-info --user "$origin" "$app"; then
    echo 'Accepted a repository with invalid signatures.' >&2
    exit 1
fi
test "$(flatpak info --user --show-commit "$ref")" = "$before"

cp -a "$repo"/summary*.sig "$repo/summaries" "$work/staged/"
flatpak update --user --no-deps --no-related --noninteractive -y "$ref"
test "$(flatpak info --user --show-commit "$ref")" = "$after"
echo "Verified signed update from $before to $after"
