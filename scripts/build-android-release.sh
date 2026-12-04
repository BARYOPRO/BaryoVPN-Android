#!/usr/bin/env bash
# Reproducible Android release build for Baryo VPN.
# Always creates and verifies Universal plus all four ABI-specific APKs.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=android-env.sh
source "$ROOT/scripts/android-env.sh"
export NODE_ENV="${NODE_ENV:-production}"
PRIVATE_SIGNING_ENV="$ROOT/private-signing/build-signing.env"
if [[ -f "$PRIVATE_SIGNING_ENV" ]]; then
  # This file is intentionally shipped only in the private source handoff ZIP.
  set -a
  # shellcheck disable=SC1090
  source "$PRIVATE_SIGNING_ENV"
  set +a
fi
BUILD_TOOLS_VERSION="${BARYO_BUILD_TOOLS_VERSION:-36.0.0}"
if [[ ! -d "$ANDROID_HOME/build-tools/$BUILD_TOOLS_VERSION" ]]; then
  BUILD_TOOLS_VERSION="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort -V | tail -1 || true)"
fi
BUILD_TOOLS="$ANDROID_HOME/build-tools/$BUILD_TOOLS_VERSION"
ANDROID_PLATFORM_VERSION="${BARYO_ANDROID_PLATFORM_VERSION:-36}"
if [[ ! -f "$ANDROID_HOME/platforms/android-$ANDROID_PLATFORM_VERSION/android.jar" ]]; then
  ANDROID_PLATFORM_VERSION="$(find "$ANDROID_HOME/platforms" -maxdepth 1 -type d -name 'android-*' -printf '%f\n' 2>/dev/null | sed 's/^android-//' | sort -n | tail -1 || true)"
fi
PRIVATE_BUNDLED_KEYSTORE="$ROOT/private-signing/baryovpn-release.keystore"
DEFAULT_KEYSTORE="$HOME/.baryo-keystore/baryovpn-release.keystore"
if [[ -z "${BARYO_RELEASE_KEYSTORE:-}" ]]; then
  if [[ -f "$PRIVATE_BUNDLED_KEYSTORE" ]]; then
    RELEASE_KEYSTORE="$PRIVATE_BUNDLED_KEYSTORE"
  else
    RELEASE_KEYSTORE="$DEFAULT_KEYSTORE"
  fi
else
  RELEASE_KEYSTORE="$BARYO_RELEASE_KEYSTORE"
fi
export BARYO_RELEASE_KEYSTORE="$RELEASE_KEYSTORE"
if [[ -z "${BARYO_RELEASE_STORE_PASSWORD:-}" ]]; then
  [[ -t 0 ]] || { echo "BARYO_RELEASE_STORE_PASSWORD is required; run interactively or export it securely" >&2; exit 1; }
  read -r -s -p "Keystore password: " BARYO_RELEASE_STORE_PASSWORD
  printf '\n' >&2
  export BARYO_RELEASE_STORE_PASSWORD
fi
if [[ -z "${BARYO_RELEASE_KEY_ALIAS:-}" ]]; then
  read -r -p "Key alias [androiddebugkey]: " BARYO_RELEASE_KEY_ALIAS
  export BARYO_RELEASE_KEY_ALIAS="${BARYO_RELEASE_KEY_ALIAS:-androiddebugkey}"
fi
if [[ -z "${BARYO_RELEASE_KEY_PASSWORD:-}" ]]; then
  [[ -t 0 ]] || { echo "BARYO_RELEASE_KEY_PASSWORD is required; run interactively or export it securely" >&2; exit 1; }
  read -r -s -p "Key password: " BARYO_RELEASE_KEY_PASSWORD
  printf '\n' >&2
  export BARYO_RELEASE_KEY_PASSWORD
fi
for required in "$JAVA_HOME/bin/javac" "$ANDROID_HOME/platforms/android-$ANDROID_PLATFORM_VERSION/android.jar" "$BUILD_TOOLS/aapt2" "$BUILD_TOOLS/apksigner" "$BUILD_TOOLS/zipalign" "$ANDROID_NDK_HOME/source.properties" "$RELEASE_KEYSTORE"; do
  [[ -e "$required" ]] || { echo "Missing required Android release component: $required" >&2; exit 1; }
done

VERSION="$(node -p "require('./release.json').version")"
VERSION_CODE="$(node -p "require('./release.json').androidVersionCode")"
EXPECTED_CERT="e40e3f3341d6e196aef497a4049a085f9adc5930489de3b37007d4d6e602d947"
OUT="$ROOT/android/release-apks"
rm -rf "$OUT"
mkdir -p "$OUT"

cd "$ROOT"
# Dependencies must be installed by the caller (or with `pnpm install
# --frozen-lockfile`). Do not run npx/pnpm install here: this repository has a
# machine-level npm prefix in .npmrc, and npx can remove the root symlinks that
# Expo config plugins need during Gradle's createExpoConfig task.
command -v pnpm >/dev/null || { echo "pnpm 9.12.0 is required; install dependencies first" >&2; exit 1; }
pnpm prepare:xray
pnpm exec expo prebuild --platform android --no-install
python3 - <<'PY'
from pathlib import Path

styles = Path('android/app/src/main/res/values/styles.xml')
if styles.exists():
    text = styles.read_text()
    start = '<style name="Theme.App.SplashScreen"'
    while start in text:
        begin = text.index(start)
        end = text.index('</style>', begin) + len('</style>')
        text = text[:begin].rstrip() + text[end:]
    styles.write_text(text)

strings = Path('android/app/src/main/res/values/strings.xml')
if strings.exists():
    text = strings.read_text()
    for name in ('expo_splash_screen_resize_mode', 'expo_splash_screen_status_bar_translucent'):
        marker = f'<string name="{name}"'
        while marker in text:
            begin = text.index(marker)
            end = text.index('</string>', begin) + len('</string>')
            line_start = text.rfind('\n', 0, begin) + 1
            text = text[:line_start] + text[end:]
    strings.write_text(text)

manifest = Path('android/app/src/main/AndroidManifest.xml')
if manifest.exists():
    text = manifest.read_text()
    text = text.replace(' android:theme="@style/Theme.App.SplashScreen"', '')
    manifest.write_text(text)

activity = Path('android/app/src/main/java/com/app/baryovpnandroid/MainActivity.kt')
if activity.exists():
    text = activity.read_text().replace('    // This is required for expo-splash-screen.\n', '')
    activity.write_text(text)
PY
if grep -RInE 'SplashScreenManager|expo-splash-screen|Theme\.App\.SplashScreen|expo_splash_screen|windowSplash' android/app/src/main app.config.ts package.json pnpm-lock.yaml --exclude-dir=build; then
  echo 'Splash resources remain after prebuild cleanup' >&2
  exit 1
fi

cd "$ROOT/android"
for spec in \
  "universal:armeabi-v7a,arm64-v8a,x86,x86_64" \
  "armeabi-v7a:armeabi-v7a" \
  "arm64-v8a:arm64-v8a" \
  "x86:x86" \
  "x86_64:x86_64"; do
  ABI="${spec%%:*}"
  FILTERS="${spec#*:}"
  echo "== Building $ABI ($FILTERS) =="
  ./gradlew :app:assembleRelease --no-daemon --rerun-tasks -PreactNativeArchitectures="$FILTERS"
  if [[ "$ABI" == "universal" ]]; then
    SOURCE="$ROOT/android/app/build/outputs/apk/release/app-universal-release.apk"
  else
    SOURCE="$ROOT/android/app/build/outputs/apk/release/app-${ABI}-release.apk"
  fi
  DEST="$OUT/BaryoVPN-${VERSION}-Build${VERSION_CODE}-${ABI}.apk"
  [[ -s "$SOURCE" ]] || { echo "Gradle did not produce $SOURCE" >&2; exit 1; }
  cp -f "$SOURCE" "$DEST"
  "$ROOT/scripts/verify-apk-release.sh" "$DEST" "$VERSION" "$VERSION_CODE" "$EXPECTED_CERT" "$ABI"
done

echo "Verified release set:"
find "$OUT" -maxdepth 1 -type f -name '*.apk' -printf '%f %s bytes\n' | sort
