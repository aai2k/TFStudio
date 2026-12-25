#!/usr/bin/env bash
# Run on a fresh runner. Only the final upload needs Store credentials.
set -euo pipefail

credentials=${SNAPCRAFT_STORE_CREDENTIALS:?Missing Snap Store credentials}
unset SNAPCRAFT_STORE_CREDENTIALS
version=$1
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
snap=publish/tfstudio.snap
meta=$(unsquashfs -cat "$snap" meta/snap.yaml)
grep -Fxq 'name: tfstudio' <<< "$meta"
grep -Fxq "version: $version" <<< "$meta"
grep -Fxq 'confinement: strict' <<< "$meta"
grep -Fxq 'grade: stable' <<< "$meta"

# Query the public amd64 channel before retrying an upload. A registered
# snap with no published revisions has no public listing yet.
listing=$(mktemp)
trap 'rm -f -- "$listing"' EXIT
status=$(curl -sS -o "$listing" -w '%{http_code}' -H 'Snap-Device-Series: 16' \
    -H 'Snap-Device-Architecture: amd64' 'https://api.snapcraft.io/v2/snaps/info/tfstudio?fields=version')
case "$status" in
    200)
        previous=$(jq -r '."channel-map"[] |
            select(.channel.architecture == "amd64" and .channel.track == "latest" and .channel.risk == "stable") |
            .version' "$listing")
        if [[ $previous == "$version" ]]; then
            echo "tfstudio $version is already stable."
            exit 0
        fi
        if [[ -n $previous ]]; then
            dpkg --compare-versions "$previous" lt "$version" || { echo "Refusing to replace $previous" >&2; exit 1; }
        fi
        ;;
    404) jq -e '."error-list"[0].code == "resource-not-found"' "$listing" >/dev/null ;;
    *) echo "Snap Store returned HTTP $status" >&2; exit 1 ;;
esac
SNAPCRAFT_STORE_CREDENTIALS=$credentials snapcraft upload "$snap" --release=latest/stable
