#!/usr/bin/env bash
# Reproducible local Android debug APK build for Baryo VPN.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=android-env.sh
source "$ROOT/scripts/android-env.sh"
export NODE_ENV="${NODE_ENV:-development}"

for required in "$JAVA_HOME/bin/javac" "$ANDROID_HOME/platforms/android-36/android.jar" "$ANDROID_HOME/build-tools/36.0.0/aapt2" "$ANDROID_NDK_HOME/source.properties"; do
  [[ -e "$required" ]] || { echo "Missing required Android toolchain component: $required" >&2; exit 1; }
done

cd "$ROOT"
# Uses the exact pnpm release declared in package.json. This bypasses the
# outdated Corepack signature cache shipped with the current Node runtime.
npx --yes pnpm@9.12.0 install --frozen-lockfile
npx --yes pnpm@9.12.0 prepare:xray
npx --yes pnpm@9.12.0 exec expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleDebug --no-daemon

echo "APK: $ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
