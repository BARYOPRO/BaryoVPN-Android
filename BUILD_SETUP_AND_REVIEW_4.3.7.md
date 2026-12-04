# Android Build Setup and Historical Review

This historical document describes the Android toolchain used for an earlier BaryoVPN build. It is retained as engineering context; use the current `scripts/android-env.sh`, `scripts/build-android-release.sh`, Gradle wrapper and README for current builds.

## Toolchain
The tested environment used OpenJDK 21, Node.js 22, pnpm, Android SDK API 36, Build Tools 36.0.0, Platform Tools, NDK 27.1.12297006 and Gradle 8.14.3. Exact versions may change with the current project configuration.

## Signing warning
The historical release variant was signed with an Android debug certificate and was suitable for QA only. Never use a debug certificate for public distribution or app updates. The official signing keystore and private signing configuration are intentionally outside this public repository.

## Reproducibility
Install the required Android SDK/NDK/JDK privately, set `ANDROID_HOME` or use the project environment script, and build with the checked-in Gradle wrapper. Do not commit `local.properties`, keystores, credentials or generated outputs.
