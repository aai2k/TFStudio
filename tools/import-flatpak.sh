#!/usr/bin/env bash
# Stage the exact commit from a published bundle without rebuilding or re-signing it.
set -euo pipefail

bundle=$(realpath "$1")
root=$(cd "$(dirname "$0")/.." && pwd)
source "$root/packaging/flatpak/repository.sh"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

prepare_flatpak_repo
ostree init --mode=archive-z2 --repo="$work/repo"
flatpak build-import-bundle --no-update-summary "$work/repo" "$bundle"
stage_flatpak_repo
