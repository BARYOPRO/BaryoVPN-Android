#!/usr/bin/env bash
# Reproducible Android release build for Baryo VPN.
# Always creates and verifies Universal plus all four ABI-specific APKs.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=android-env.sh
source "$ROOT/scripts/android-env.sh"
export NODE_ENV="${NODE_ENV:-production}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/36.0.0"
for required in "$JAVA_HOME/bin/javac" "$ANDROID_HOME/platforms/android-36/android.jar" "$BUILD_TOOLS/aapt2" "$BUILD_TOOLS/apksigner" "$BUILD_TOOLS/zipalign" "$ANDROID_NDK_HOME/source.properties" "$ROOT/android/app/debug.keystore"; do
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
  ./gradlew :app:assembleRelease --no-daemon -PreactNativeArchitectures="$FILTERS"
  SOURCE="$ROOT/android/app/build/outputs/apk/release/app-release.apk"
  DEST="$OUT/BaryoVPN-${VERSION}-Build${VERSION_CODE}-${ABI}.apk"
  [[ -s "$SOURCE" ]] || { echo "Gradle did not produce $SOURCE" >&2; exit 1; }
  cp -f "$SOURCE" "$DEST"
  "$ROOT/scripts/verify-apk-release.sh" "$DEST" "$VERSION" "$VERSION_CODE" "$EXPECTED_CERT" "$ABI"
done

echo "Verified release set:"
find "$OUT" -maxdepth 1 -type f -name '*.apk' -printf '%f %s bytes\n' | sort
