#!/usr/bin/env bash
# Shared by the build and the import of an already signed release bundle.
app_id=xyz.tfstudio.TFStudio
flathub=https://dl.flathub.org/repo/flathub.flatpakrepo

prepare_flatpak_repo() {
    repo=${TFSTUDIO_FLATPAK_REPO:?Specify a new staging directory}
    url=${TFSTUDIO_FLATPAK_REPO_URL:?Specify the HTTPS update URL}
    key=${TFSTUDIO_FLATPAK_SIGNING_KEY:?Specify the full GPG signing fingerprint}
    if [[ -e "$repo" || -L "$repo" ]]; then
        echo 'The Flatpak staging directory must not already exist.' >&2
        exit 1
    fi
    if [[ ! $url =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/[a-zA-Z0-9._~%/-]*)?$ ]]; then
        echo 'Expected a public HTTPS repository URL without credentials or query parameters.' >&2
        exit 1
    fi
    if [[ ! $key =~ ^([[:xdigit:]]{40}|[[:xdigit:]]{64})$ ]]; then
        echo 'Expected a full GPG fingerprint.' >&2
        exit 1
    fi
    gpg --batch --export "$key" > "$work/public.gpg"
    test -s "$work/public.gpg"
}

check_flatpak_origin() (
    # Inspect the origin an offline install creates. The live remote may still serve the previous release.
    export FLATPAK_USER_DIR="$work/user" XDG_DATA_HOME="$work/data" XDG_CACHE_HOME="$work/cache"
    export XDG_DATA_DIRS="$FLATPAK_USER_DIR/exports/share:/usr/share"
    flatpak install --user --bundle --no-pull --no-deps --no-related --noninteractive -y "$bundle"
    local remote installed origin_key
    remote=$(flatpak info --user --show-origin "$ref")
    installed="$FLATPAK_USER_DIR/repo"
    if [[ $(ostree --repo="$installed" remote show-url "$remote") != "$url" ]]; then
        echo 'The Flatpak bundle does not point to the configured repository.' >&2
        exit 1
    fi
    origin_key=$(gpg --batch --with-colons --show-keys "$installed/$remote.trustedkeys.gpg" |
        awk -F: '$1=="pub" {primary=1} primary && $1=="fpr" {print $10; primary=0}')
    if [[ $origin_key != "${key^^}" ]]; then
        echo 'The Flatpak bundle must contain only the configured primary signing key.' >&2
        exit 1
    fi
)

stage_flatpak_repo() {
    local ref="app/$app_id/x86_64/master" public_key
    check_flatpak_origin
    # Verify the original app signature with the release keyring before signing the summary.
    ostree init --mode=archive-z2 --repo="$work/verify"
    ostree --repo="$work/verify" remote add --gpg-import="$work/public.gpg" tfstudio "$url"
    ostree --repo="$work/verify" pull-local --remote=tfstudio --gpg-verify --commit-metadata-only \
        "$work/repo" "$ref"
    flatpak build-update-repo --gpg-sign="$key" --title=TFStudio "$work/repo"
    test -s "$work/repo/summary.sig"
    ostree --repo="$work/repo" rev-parse appstream2/x86_64
    public_key=$(base64 --wrap=0 "$work/public.gpg")
    cat > "$work/repo/tfstudio.flatpakrepo" <<EOF
[Flatpak Repo]
Title=TFStudio
Url=$url
GPGKey=$public_key
EOF
    cat > "$work/repo/tfstudio.flatpakref" <<EOF
[Flatpak Ref]
Title=TFStudio
Name=$app_id
Branch=master
Url=$url
GPGKey=$public_key
RuntimeRepo=$flathub
SuggestRemoteName=tfstudio
EOF
    mv -T "$work/repo" "$repo"
}
