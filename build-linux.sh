#!/usr/bin/env bash
# Build all three Linux x64 packages on Ubuntu, including from WSL.
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
interactive=true
snapshot=false
for option in "$@"; do
    case "$option" in
        --non-interactive) interactive=false ;;
        --wsl-copy) snapshot=true ;;
        *) echo "Unknown option: $option" >&2; exit 2 ;;
    esac
done

# Mark downloads with a prompt. A custom SDK prefix can provide binaries and pkg-config files.
require() {
    local label=$1 check=$2 install=$3 choice location
    until "$check"; do
        if ! $interactive || [[ ! -t 0 ]]; then
            echo "$label missing. Set PATH or PKG_CONFIG_PATH, or run interactively." >&2; return 1
        fi
        read -rp "$label missing. [D] Download/install, [P] give a path, [Q] quit: " choice
        case "$choice" in
            [dD]) "$install" ;;
            [pP]) read -rp 'Executable, bin directory or SDK prefix: ' location
                  [[ ! -f "$location" ]] || location=$(dirname "$location")
                  if [[ ! -d "$location" ]]; then echo 'Directory does not exist.'; continue; fi
                  export PATH="$location/bin:$location:$PATH"
                  export PKG_CONFIG_PATH="$location/lib/pkgconfig:$location/lib/x86_64-linux-gnu/pkgconfig:$location/share/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
                  export CPATH="$location/include${CPATH:+:$CPATH}" LIBRARY_PATH="$location/lib:$location/lib/x86_64-linux-gnu${LIBRARY_PATH:+:$LIBRARY_PATH}" ;;
            [qQ]) return 1 ;;
        esac
    done
}
apt_install() {
    local sudo=()
    [[ $EUID -eq 0 ]] || sudo=(sudo)
    "${sudo[@]}" apt-get update && "${sudo[@]}" apt-get install -y "$@"
}
build_tools() {
    local tool
    for tool in git curl cc c++ make pkg-config dpkg-deb file zsyncmake flatpak flatpak-builder xz rsync flock; do
        command -v "$tool" >/dev/null || return 1
    done
    [[ -x /usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner &&
       -f /usr/lib/x86_64-linux-gnu/gstreamer-1.0/libgstapp.so &&
       -f /usr/lib/x86_64-linux-gnu/gtk-3.0/modules/libcanberra-gtk3-module.so ]] &&
        pkg-config --exists webkit2gtk-4.1 openssl librsvg-2.0 &&
        { pkg-config --exists ayatana-appindicator3-0.1 || pkg-config --exists appindicator3-0.1; } &&
        printf '#include <xdo.h>\n' | cc -E - >/dev/null 2>&1
}
install_build_tools() {
    apt_install git curl zsync build-essential pkg-config dpkg-dev file xz-utils rsync util-linux libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev gstreamer1.0-plugins-base libcanberra-gtk3-module flatpak flatpak-builder
}
node_ready() { command -v node >/dev/null && command -v npm >/dev/null && node "$root/tools/check-build-node.cjs"; }
install_node() {
    local prefix="${XDG_CACHE_HOME:-$HOME/.cache}/tfstudio-build/toolchains" archive=node-v24.18.0-linux-x64.tar.xz
    mkdir -p "$prefix"
    curl -fL --retry 3 "https://nodejs.org/dist/v24.18.0/$archive" -o "$prefix/$archive"
    (cd "$prefix" && echo "55aa7153f9d88f28d765fcdad5ae6945b5c0f98a36881703817e4c450fa76742  $archive" | sha256sum -c - && tar -xJf "$archive")
    export PATH="$prefix/node-v24.18.0-linux-x64/bin:$PATH"
}
rust_ready() { command -v cargo >/dev/null && rustc -vV 2>/dev/null | grep -x 'host: x86_64-unknown-linux-gnu' >/dev/null; }
install_rust() {
    curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.100.0 --no-modify-path
    export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
}
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo 'The release packages target Linux x86_64.' >&2; exit 1; }
require 'Linux build tools and development libraries' build_tools install_build_tools
require 'Linux Node.js with npm (CI uses 24.18.0)' node_ready install_node
require 'Linux Rust with Cargo' rust_ready install_rust

if $snapshot; then
    # Keep Windows node_modules and native Cargo outputs separate. Copy tracked and unignored work only.
    echo "Copying the checkout into the WSL build cache..."
    key=$(printf '%s' "$root" | sha256sum | cut -c1-16)
    cache="${XDG_CACHE_HOME:-$HOME/.cache}/tfstudio-build/$key"
    mkdir -p "$cache"
    exec 9>"$cache/build.lock"
    flock 9
    work=$(mktemp -d "$cache/copy.XXXXXXXX")
    trap 'rm -rf -- "$work"' EXIT
    mkdir "$work/files" "$work/objects"
    (
        cd "$root"
        git_src() { git -c safe.directory="$root" -c core.filemode=false -c core.autocrlf=input -c core.safecrlf=false "$@"; }
        # Use Git's file modes and line endings, even with a CRLF Windows checkout.
        # The temporary index and objects include local edits without touching the user's index.
        export GIT_INDEX_FILE="$work/index"
        GIT_ALTERNATE_OBJECT_DIRECTORIES=$(git_src rev-parse --path-format=absolute --git-path objects)
        export GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_OBJECT_DIRECTORY="$work/objects"
        git_src read-tree HEAD
        git_src add -A -- .
        tree=$(git_src write-tree)
        git_src archive "$tree" | tar -xf - -C "$work/files"
    )
    export TFSTUDIO_PACKAGE_DIR="${TFSTUDIO_PACKAGE_DIR:-$root/target/release-packages/linux}"
    export TFSTUDIO_SEED_DIR="${TFSTUDIO_SEED_DIR:-$cache/material-seed/bundled}"
    export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$cache/target}"
    mkdir -p "$cache/src"
    rsync -rlpc --delete --exclude=node_modules --exclude=/docs-site/dist --exclude=/app/dist \
        "$work/files/" "$cache/src/"
    root=$cache/src
fi
npm --prefix "$root/app" run release:build
