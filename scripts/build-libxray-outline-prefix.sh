#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
XRAY_VERSION="v26.11.9"
LIBXRAY_VERSION="v26.11.9"
WORK="${BARYO_XRAY_BUILD_DIR:-${TMPDIR:-/tmp}/baryo-libxray-outline-prefix}"

if [[ -x /usr/local/go/bin/go ]]; then
  export PATH="/usr/local/go/bin:$PATH"
fi
command -v go >/dev/null || { echo "Go 1.27.2 is required." >&2; exit 1; }
command -v python3 >/dev/null || { echo "python3 is required." >&2; exit 1; }
command -v patch >/dev/null || { echo "patch is required." >&2; exit 1; }

mkdir -p "$WORK"
rm -rf "$WORK/Xray-core" "$WORK/libXray" "$WORK/xray.tar.gz" "$WORK/libxray.tar.gz"
curl -fL --retry 3 "https://github.com/XTLS/Xray-core/archive/refs/tags/${XRAY_VERSION}.tar.gz" -o "$WORK/xray.tar.gz"
curl -fL --retry 3 "https://github.com/XTLS/libXray/archive/refs/tags/${LIBXRAY_VERSION}.tar.gz" -o "$WORK/libxray.tar.gz"
mkdir -p "$WORK/Xray-core" "$WORK/libXray"
tar -xzf "$WORK/xray.tar.gz" -C "$WORK/Xray-core" --strip-components=1
tar -xzf "$WORK/libxray.tar.gz" -C "$WORK/libXray" --strip-components=1
patch -d "$WORK/Xray-core" -p1 < "$ROOT/patches/xray-core-v26.11.9-outline-prefix.patch"

if [[ -f "$ROOT/scripts/android-env.sh" ]]; then
  # shellcheck disable=SC1091
  source "$ROOT/scripts/android-env.sh"
fi
export PATH="$(go env GOPATH)/bin:$(go env GOROOT)/bin:$PATH"
export GOMAXPROCS="${GOMAXPROCS:-4}"
cd "$WORK/libXray"
python3 build/main.py android local

ARTIFACT="$WORK/libXray/libXray.aar"
[[ -s "$ARTIFACT" ]] || { echo "libXray build did not produce an AAR." >&2; exit 1; }
install -D -m 0644 "$ARTIFACT" "$ROOT/modules/baryo-vpn-native/android/libs/libXray.aar"
sha256sum "$ROOT/modules/baryo-vpn-native/android/libs/libXray.aar"
echo "Built a single libXray v26.11.9 runtime with the Baryo Outline-prefix patch."
echo "Update scripts/fetch-libxray.mjs with this SHA-256 if the build output changes."
