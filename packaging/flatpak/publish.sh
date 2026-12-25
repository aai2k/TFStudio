#!/usr/bin/env bash
# Push only the static OSTree objects, metadata and public install references.
set -euo pipefail

repo=$(realpath "$1")
version=$2
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
test -s "$repo/summary.sig"
test -s "$repo/summary.idx.sig"
grep -Fxq 'Url=https://aai2k.github.io/tfstudio-flatpak/' "$repo/tfstudio.flatpakrepo"
ostree --repo="$repo" fsck
ostree --repo="$repo" cat app/xyz.tfstudio.TFStudio/x86_64/master \
    /files/share/metainfo/xyz.tfstudio.TFStudio.metainfo.xml > "$work/app.xml"
grep -Fq "<release version=\"$version\"" "$work/app.xml"

umask 077
cat > "$work/deploy-key"
# https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$work/known_hosts"
export GIT_SSH_COMMAND="ssh -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$work/known_hosts' -i '$work/deploy-key'"
git clone --depth=1 git@github.com:aai2k/tfstudio-flatpak.git "$work/site"
cd "$work/site"
git rm -rq --ignore-unmatch -- config objects refs summaries summary* tfstudio.flatpakref tfstudio.flatpakrepo
cp -R "$repo"/{config,objects,refs,summaries,summary,summary.sig,summary.idx,summary.idx.sig,tfstudio.flatpakref,tfstudio.flatpakrepo} .
touch .nojekyll
git add -f -- .nojekyll config objects refs summaries summary* tfstudio.flatpakref tfstudio.flatpakrepo
if ! git diff --cached --quiet; then
    git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
        commit --quiet -m "Update TFStudio Flatpak to $version"
    git push origin HEAD:main
fi
