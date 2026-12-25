#!/usr/bin/env bash
# Run only in a disposable Ubuntu 24.04 VM. Tests install both snaps locally.
set -euo pipefail

mkdir -p publish
sudo bash tools/build-snap.sh packages/previous/*.deb previous.snap
sudo bash tools/build-snap.sh packages/current/*.deb publish/tfstudio.snap
xvfb-run -a -s '-screen 0 1600x1000x24' python3 tools/check-snap.py previous.snap publish/tfstudio.snap
