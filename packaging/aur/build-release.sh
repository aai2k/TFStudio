#!/usr/bin/env bash
# From the checkout root after tools/fetch-release.sh has verified both downloads.
set -euo pipefail

mkdir -p publish
docker run --rm -v "$PWD:/src:ro" -v "$PWD/publish:/out" -w /src \
    archlinux:base-devel@sha256:754e5935939a70ad97ee24578ecab61bd0d04575d9d6ad0a4063bda57c825d36 \
    bash -euc '
        pacman -Syu --noconfirm --needed python desktop-file-utils dbus xorg-server-xvfb xorg-xauth \
            xdotool ttf-dejavu shared-mime-info webkit2gtk-4.1 xdg-utils
        useradd -m builder
        bash packaging/aur/check-upgrade.sh packages/previous/*.deb packages/current/*.deb /out
    '
