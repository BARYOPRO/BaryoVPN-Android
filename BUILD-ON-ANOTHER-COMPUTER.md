# Building on Another Computer

This guide describes how to build the public source on another development machine. Private signing material is not included in this repository and must be supplied through a secure, local signing configuration.

## Android SDK and NDK
Install the Android SDK, platform tools, build tools, NDK and CMake versions required by the current project. Android Studio's SDK Manager can install these components; they are not missing application source files and are not copied into the repository.

## Build
Set `ANDROID_HOME`/`ANDROID_SDK_ROOT`, install JavaScript dependencies with pnpm, and run the checked-in Gradle/release script from the project root. Configure signing only through private environment files or CI secrets.

## Security
Never commit keystores, aliases, passwords, credentials, `local.properties`, generated APKs or build outputs. Do not regenerate or replace the official production keystore: changing it breaks update compatibility.
