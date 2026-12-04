# Baryo VPN 4.4.44 — Release Report

**Base:** `BaryoVPN-4.4.42-Warning-Cleanup-Source.zip`

## Implemented

- Removed all product-source support and Android intent filters for the retired encrypted container format.
- Removed format-specific parser branches and tests; unsupported opaque payloads now fail through the normal safe parser error path.
- Added strict leak protection as the default policy:
  - Android bypass is forced off in strict mode.
  - DNS traffic is captured by the Android TUN and routed to the DNS outbound.
  - IPv6 is blocked when it is not safely routed.
  - Private-network direct bypass is disabled in strict mode.
  - The native VPN service refuses `allowBypass` while strict mode is enabled.
- Disabled cleartext traffic in the release application manifest.
- Removed unused release permissions: microphone recording, external storage, and overlay.
- Bumped release to **4.4.44**, Android `versionCode=172`.

## Validation

- TypeScript check: passed.
- Vitest: **9 test files, 91 tests passed**.
- Android prebuild: passed.
- Release Gradle build: passed — 419 actionable tasks.
- APK package: `com.app.baryovpnandroid`.
- APK version: `4.4.44` / `172`.
- APK signature: v2 verified; one signer.
- Final manifest security scan: `usesCleartextTraffic=false`; no retired-format markers; no `RECORD_AUDIO`, storage, or overlay permissions.

## Known non-blocking build warnings

Gradle reports deprecation warnings from Expo/React Native dependencies and a harmless FileSystemFileProvider replacement warning. These are dependency/toolchain warnings, not project compile errors.

## SHA-256

`72d6a8cbdc0a73a4be517e61e2babf69c869de306d49a1b1176bf2a79ed44410`
