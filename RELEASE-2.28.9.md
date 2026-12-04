# BaryoVPN 2.28.9 · Xray Core Update

- Version: 2.28.9
- Android version code: 261
- Engine: official libXray / Xray-core v26.10.21
- Invoke API: v3
- APK variant: Release, signed with the project's debug key

## Core update

Replaced the bundled Android `libXray.aar` with the official v26.10.21 artifact. The upstream Android archive SHA-256 is `ddefb68bb784ec291f977f85200c1a89b0c0a3847412d14b0d0b84b864b0c7e7`; the extracted AAR is pinned as `90d1f4889f019fa97a0788d74e6b725038d1cebb2e1b68220253474a18d8a597`.

Migrated configuration validation to Invoke API v3 `testXray` with `xrayJson`, and startup to `runXray` with `xrayJson`. Kept the Android DNS and socket-protection integrations, and updated the native API validation helper. The official Xray-core v26.10.21 release identifies itself as an urgent security update that removes three affected root certificates; the upstream release notes are linked below.

## Validation

`pnpm prepare:xray` verified the AAR pin. TypeScript checking passed, and all 172 Vitest tests across 16 files passed. The C API validator compiled with `-Wall -Wextra -Werror`. Gradle `assembleRelease` succeeded. APK signature, version metadata, ZIP integrity, embedded JavaScript bundle and packaging of all four native ABIs were verified against the AAR and Gradle's stripped outputs.

The APK's SHA-256 is `5ad8d84ce72cab5cf9c6d574c37b92a6a9f67bbb3b3a1bd92e0baae9b696a1ef`. It is signed with the project's debug key because no private release keystore was supplied. It is a Release build, but not a production-key-signed Google Play artifact. Runtime behavior was not tested on a physical Android device.

## References

- [Official libXray v26.10.21 release](https://github.com/XTLS/libXray/releases/tag/v26.10.21)
- [Official libXray v26.10.21 Invoke API](https://github.com/XTLS/libXray/blob/v26.10.21/invoke_model.go)
- [Official Xray-core v26.10.21 release and security notice](https://github.com/XTLS/Xray-core/releases/tag/v26.10.21)
