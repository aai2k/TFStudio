#!/usr/bin/env bash
# Run as root inside a disposable Arch container with a builder account.
# Inputs are the two release .deb files verified against their SHA256SUMS.txt.
set -euo pipefail

if [[ $# != 3 || $EUID != 0 || ! -e /etc/arch-release ||
      ( ! -f /.dockerenv && ! -f /run/.containerenv && -z ${container:-} ) ]]; then
    echo "Usage in a clean Arch container: $0 OLD_DEB NEW_DEB OUTDIR" >&2
    exit 1
fi
if command -v tfstudio >/dev/null || pacman -Qq tfstudio-bin >/dev/null 2>&1; then
    echo 'Start with TFStudio uninstalled.' >&2
    exit 1
fi

root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
chown builder "$work"
builder=(runuser -u builder --)
profile="$work/profile"

build() {
    local deb=$1 dir=$2 version digest license
    if [[ ! ${deb##*/} =~ ^TFStudio_([0-9]+\.[0-9]+\.[0-9]+)_amd64\.deb$ ]]; then
        echo "Unexpected release filename: $deb" >&2
        exit 1
    fi
    version=${BASH_REMATCH[1]}
    digest=$(sha256sum < "$deb")
    install -d -o builder "$dir"
    cp "$deb" "$dir/"
    sed -E "s/^pkgver=.*/pkgver=$version/; /^sha256sums=/s/[0-9a-f]{64}/${digest%% *}/" \
        "$root/packaging/aur/PKGBUILD" > "$dir/PKGBUILD"
    # Release jobs supply the license from the verified tag. Standalone
    # checks keep the pinned license hash when only the .deb is available.
    license="$(dirname "$deb")/tfstudio-bin-$version-LICENSE"
    if [[ -f $license ]]; then
        cp "$license" "$dir/"
        digest=$(sha256sum < "$license")
        sed -i -E "/^sha256sums=/{n; s/[0-9a-f]{64}/${digest%% *}/;}" "$dir/PKGBUILD"
    fi
    "${builder[@]}" makepkg -D "$dir" --printsrcinfo > "$dir/.SRCINFO"
    "${builder[@]}" makepkg -D "$dir" --clean --noconfirm
}

install_and_check() {
    local dir=$1 version
    version=$(sed -n 's/^pkgver=//p' "$dir/PKGBUILD")
    pacman -U --noconfirm "$dir"/tfstudio-bin-*.pkg.tar.zst
    pacman -Qk tfstudio-bin
    desktop-file-validate /usr/share/applications/tfstudio.desktop
    grep -Fxq 'Exec=tfstudio %f' /usr/share/applications/tfstudio.desktop
    grep -Fxq 'Icon=tfstudio' /usr/share/applications/tfstudio.desktop
    test -s /usr/share/icons/hicolor/128x128/apps/tfstudio.png
    test -s /usr/share/icons/hicolor/128x128/mimetypes/application-x-tfstudio-design.png
    "${builder[@]}" env WEBKIT_DISABLE_COMPOSITING_MODE=1 xvfb-run -d -s '-screen 0 1600x1000x24' \
        dbus-run-session -- python "$root/tools/check-arch-install.py" "$profile" "$version"
}

build "$1" "$work/old"
build "$2" "$work/new"
old=$(pacman -Qp "$work/old"/tfstudio-bin-*.pkg.tar.zst)
new=$(pacman -Qp "$work/new"/tfstudio-bin-*.pkg.tar.zst)
[[ $(vercmp "${new#* }" "${old#* }") == 1 ]] || { echo "Expected an upgrade from $old to $new" >&2; exit 1; }

install_and_check "$work/old"
install_and_check "$work/new"
pacman -R --noconfirm tfstudio-bin
"${builder[@]}" python "$root/tools/check-arch-install.py" "$profile" --removed
install -Dm644 -t "$3" "$work/new/PKGBUILD" "$work/new/.SRCINFO"
