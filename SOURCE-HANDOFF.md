# BaryoVPN 2.38.5 / Build 305 — Source Handoff

This archive contains the complete project source and project assets used for BaryoVPN Build 305. It is a private handoff to the project owner and is not part of the public GitHub distribution repository.

## Intentionally excluded

- `android/app/debug.keystore` and any other signing keys or certificates.
- `android/local.properties` and workspace-specific private configuration, including `.project-config.json`.
- `.env` files, installed dependencies (`node_modules`), Expo/Gradle caches, Android build outputs, APKs, and generated `android/app/src/main/assets/index.android.bundle`.

Dependency lockfiles and source files are included. No new signing key was created. To reproduce a signed release with the same signing identity, restore the existing authorized keystore privately at the expected path; do not generate a replacement key. Set the local Android SDK path in your own `local.properties` or environment.

## Toolchain and checks

The project uses Expo `54.0.29`, React Native `0.81.5`, Node.js, and `pnpm 9.12.0`. A compatible JDK, Android SDK/NDK, and network access are needed for Android prebuild and native Xray preparation.

From the project root:

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm lint
pnpm android:prebuild
cd android
./gradlew :app:assembleRelease --no-daemon
```

`pnpm android:prebuild` invokes `pnpm prepare:xray` and Expo prebuild. The release build will need the existing signing key privately restored if the current Gradle signing configuration is used.

Validation performed for Build 305: TypeScript passed; 226 Vitest tests passed across 22 files; ESLint and Prettier passed for the refactored dashboard files; Gradle Release build succeeded; all five APKs passed `apksigner` certificate and `zipalign` checks. No physical Android device interaction test was performed.

## Version

- Application ID: `com.app.baryovpnandroid`
- User-facing app version (`app.config.ts` / Android Gradle): `2.38.5`
- Android version code: `305`
