#!/usr/bin/env bash
# Read the armored signing subkey from stdin. Never import it into the user's keyring.
set -euo pipefail

keyring=$(mktemp -d)
export GNUPGHOME=$keyring
trap 'gpgconf --kill gpg-agent || true; rm -rf -- "$keyring"' EXIT
gpg --batch --import
gpg --batch --list-secret-keys "${TFSTUDIO_FLATPAK_SIGNING_KEY:?Missing signing fingerprint}" >/dev/null
"$@"
