#!/usr/bin/env bash
# Portable Android toolchain discovery for BaryoVPN release builds.
set -euo pipefail

if [[ -z "${JAVA_HOME:-}" || ! -x "$JAVA_HOME/bin/javac" ]]; then
  JDK_COMPILER="$(command -v javac || true)"
  if [[ -n "$JDK_COMPILER" ]]; then
    export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$JDK_COMPILER")")")"
  else
    export JAVA_HOME="/usr/lib/jvm/java-21-openjdk-amd64"
  fi
fi

if [[ -z "${ANDROID_HOME:-}" || ! -d "$ANDROID_HOME" ]]; then
  for candidate in "${ANDROID_SDK_ROOT:-}" "$HOME/Android/Sdk" "$HOME/Library/Android/sdk" "/opt/android-sdk" "/usr/lib/android-sdk"; do
    if [[ -n "$candidate" && -d "$candidate" ]]; then
      export ANDROID_HOME="$candidate"
      break
    fi
  done
fi
if [[ -z "${ANDROID_HOME:-}" || ! -d "$ANDROID_HOME" ]]; then
  echo "Android SDK not found. Set ANDROID_HOME to the SDK directory." >&2
  exit 1
fi
export ANDROID_SDK_ROOT="$ANDROID_HOME"

if [[ -z "${ANDROID_NDK_HOME:-}" || ! -f "$ANDROID_NDK_HOME/source.properties" ]]; then
  NDK_CANDIDATE="$(find "$ANDROID_HOME/ndk" -mindepth 2 -maxdepth 2 -type f -name source.properties -printf '%h\n' 2>/dev/null | sort -V | tail -1 || true)"
  if [[ -n "$NDK_CANDIDATE" ]]; then export ANDROID_NDK_HOME="$NDK_CANDIDATE"; fi
fi
if [[ -z "${ANDROID_NDK_HOME:-}" || ! -f "$ANDROID_NDK_HOME/source.properties" ]]; then
  echo "Android NDK not found. Install an NDK and set ANDROID_NDK_HOME." >&2
  exit 1
fi

export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
