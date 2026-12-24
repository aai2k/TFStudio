# TFStudio Flatpak updates

The GitHub release includes a single-file bundle. Its app ref stays
`app/xyz.tfstudio.TFStudio/x86_64/master`. Flathub supplies the GNOME runtime.
The signed repository serves TFStudio and its AppStream metadata.

## Release automation

The **Release packages** workflow signs a reviewed draft on `main` before
calculating its checksums. Rehearsals stay unsigned. Publishing a stable
release starts **Publish Flatpak updates** on `main`. It checks the latest
release tag and checksum attestation, verifies the signed bundle, and pushes
the package files to `aai2k/tfstudio-flatpak`. To retry, run that workflow
on `main` with the latest stable version.

Restrict the `flatpak-signing` and `flatpak-publish` environments to `main`.
Both need the armored signing subkey in `FLATPAK_SIGNING_SUBKEY`. Only
`flatpak-publish` needs `FLATPAK_DEPLOY_KEY`, a write key for the package
repository. Set the repository variables `TFSTUDIO_FLATPAK_REPO_URL` and
`TFSTUDIO_FLATPAK_SIGNING_KEY` to the public URL and primary fingerprint.

## Build and check a release

Run these commands from the source root on Linux x86-64 with `dpkg-deb`,
`flatpak`, `flatpak-builder`, `ostree` and GnuPG installed. The builder uses
the current user's Flathub remote and installs missing build dependencies.
For an unsigned rehearsal, leave all three `TFSTUDIO_FLATPAK_*` variables
below unset and run the build command alone.

```bash
export TFSTUDIO_FLATPAK_REPO_URL=https://aai2k.github.io/tfstudio-flatpak/
export TFSTUDIO_FLATPAK_SIGNING_KEY="$PRIMARY_FINGERPRINT"
export TFSTUDIO_FLATPAK_REPO="$PWD/staged-repo"
bash tools/build-flatpak.sh "$DEB" "$BUNDLE"
```

Use the full primary fingerprint of a key available for signing in `GNUPGHOME`.
The staging directory must be new. It receives the signed app commit,
repository summary, AppStream data, `tfstudio.flatpakrepo` and `tfstudio.flatpakref`.
The bundle includes the update URL and public key. Keep the signing key private.

Use the previous signed bundle to test signature rejection and recovery in a
temporary user installation. This test needs two distinct commits signed by
the same key for the same URL.

```bash
bash tools/check-flatpak-upgrade.sh "$PREVIOUS_BUNDLE" "$TFSTUDIO_FLATPAK_REPO"
```

To stage a previously built and verified GitHub release, set the same URL
and signing fingerprint and point `TFSTUDIO_FLATPAK_REPO` at a new directory.

```bash
bash tools/import-flatpak.sh "$BUNDLE"
```

The import checks the bundle's origin, embedded key and commit signature
before signing the repository summary. Publish the entire directory together
after a stable release. Each snapshot contains all objects needed for the
latest version. Keep the previous snapshot for recovery.

## Move an earlier bundle to signed updates

An older bundle without an update URL can still be upgraded by installing
the new bundle from GitHub Releases. To switch an existing user installation
to the signed remote, close TFStudio and run

```bash
flatpak remote-add --user tfstudio https://aai2k.github.io/tfstudio-flatpak/tfstudio.flatpakrepo
flatpak install --user --reinstall tfstudio xyz.tfstudio.TFStudio//master
flatpak info --user --show-origin xyz.tfstudio.TFStudio
```

The origin should now be `tfstudio`. Future versions are available through
the desktop's Flatpak updater or `flatpak update --user xyz.tfstudio.TFStudio`.
