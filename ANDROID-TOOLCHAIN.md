# Baryo VPN Android Toolchain

Validated in the build environment on 2026-09-29:

- Java: OpenJDK 21.0.12.1
- Android SDK location: `/home/ubuntu/Android/Sdk`
- Android platform: `platforms;android-36`
- Build tools: `build-tools;36.0.0`
- Platform tools: `platform-tools`
- NDK: `ndk;27.1.12297006`
- CMake: `cmake;3.22.1`
- Gradle wrapper: 8.14.3
- Kotlin: 2.1.20
- Expo: 54.0.29
- React Native: 0.81.5
- pnpm: 9.12.0

The project also includes `scripts/android-env.sh` and `android/local.properties` for the validated Sandbox path. On another machine, install the packages above with Android `sdkmanager`, accept the Android SDK licenses, then update `android/local.properties` to that machine's SDK path.

The current release was built successfully with these versions and contains `arm64-v8a`, `armeabi-v7a`, `x86`, and `x86_64` native libraries.
