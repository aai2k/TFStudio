#!/usr/bin/env bash
# Only transfer the two tested files. Never execute a PKGBUILD with the key present.
set -euo pipefail

version=$1
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
grep -Fxq 'pkgname=tfstudio-bin' publish/PKGBUILD
grep -Fxq "pkgver=$version" publish/PKGBUILD
grep -Fxq 'pkgbase = tfstudio-bin' publish/.SRCINFO
grep -Fxq $'\tpkgver = '"$version" publish/.SRCINFO

umask 077
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cat > "$work/key"
grep -q '[^[:space:]]' "$work/key" || { echo "Missing AUR SSH key" >&2; exit 1; }
# https://archlinux.org/news/aur-migration-new-ssh-hostkeys/
echo 'aur.archlinux.org ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEuBKrPzbawxA/k2g6NcyV5jmqwJ2s+zpgZGZ7tpLIcN' > "$work/known_hosts"
export GIT_SSH_COMMAND="ssh -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$work/known_hosts' -i '$work/key'"
git -c init.defaultBranch=master clone ssh://aur@aur.archlinux.org/tfstudio-bin.git "$work/aur"
install -m 644 publish/PKGBUILD publish/.SRCINFO "$work/aur/"
cd "$work/aur"
git add -- PKGBUILD .SRCINFO
if git diff --cached --quiet; then
    echo "tfstudio-bin $version is already published."
    exit 0
fi
if git rev-parse --verify -q HEAD >/dev/null; then
    previous=$(git show HEAD:.SRCINFO | awk '$1 == "pkgver" {print $3}')
    dpkg --compare-versions "$previous" lt "$version" || { echo "Refusing to replace $previous" >&2; exit 1; }
fi
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit --quiet -m "Update tfstudio-bin to $version"
git push origin HEAD:master
