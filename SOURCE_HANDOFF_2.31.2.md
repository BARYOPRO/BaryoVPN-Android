# BaryoVPN 2.31.2 — Private Source Handoff

This archive contains the complete private application source for BaryoVPN 2.31.2 / Android build 282, including the QR scanner reliability and performance improvements.

## Included

The archive includes the application, React Native and Expo configuration, Android native module source, Xray AAR dependency, scripts, tests, assets and project configuration required for development and release builds.

Generated caches, `node_modules`, Android build outputs, the generated JavaScript bundle, `local.properties` and the debug keystore are intentionally excluded. They must not be committed or redistributed.

## Environment

Use Node.js with pnpm, Java 21 JDK, Android SDK, Android build tools 36.0.0 and the Android NDK version declared by the project. Create `android/local.properties` with the local SDK path before building.

## Install and test

```bash
pnpm install
pnpm check
pnpm lint
pnpm test
```

## Android release build

```bash
cd android
./gradlew :app:assembleRelease \\
  -PreactNativeArchitectures='armeabi-v7a,arm64-v8a,x86,x86_64'
```

The build output is generated under `android/app/build/outputs/apk/release/`.

## QR scanner improvements

The scanner now has duplicate-frame protection, responsive scan framing, zoom controls, a torch control, camera-ready feedback, mount-error reporting and delayed-navigation cleanup. Existing profile import, subscription, transfer and VPN connection flows were preserved.

## Privacy

Do not publish this archive, application credentials, private subscription URLs, access tokens, user profiles or generated signing material. The public GitHub repository intentionally contains distribution files and documentation only, not this source archive.
