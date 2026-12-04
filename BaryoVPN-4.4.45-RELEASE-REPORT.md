# Baryo VPN 4.4.45 — Refresh Intelligence & Advanced MTU

## User-visible improvements

After selecting **Update profiles** for a subscription, the result now explicitly reports four categories: **new**, **changed**, **unchanged**, and **removed**. A profile is considered new when its protocol/host/port endpoint did not exist in the previous snapshot. It is considered changed when that endpoint remains but its credentials, transport, TLS/REALITY, routing or other secure outbound data changed. The raw credentials and keys are never shown in the message.

The refresh path also stores a non-secret fingerprint of the secure outbound payload. This makes future refreshes reliable even when a provider changes credentials or transport without changing the server address. Existing profiles remain backward-compatible and receive a fingerprint on their next refresh.

The Transport & Performance settings now include six practical MTU presets (1280, 1360, 1400, 1420, 1460 and 1500) plus an advanced manual field. Manual values are validated to the safe Android TUN range **1280–9000**, with 1360–1500 recommended for most mobile networks. When Auto Tuning is enabled, Baryo keeps its conservative network safety cap; when Auto Tuning is disabled, the validated manual value is applied exactly.

## Performance and reliability

The refresh diff is calculated from canonicalized outbound data, so key ordering does not create false changes. The existing adaptive transport, DNS cache/parallel resolution, safe video transport fallback, anti-lag and automatic recovery policies remain active. Manual MTU is now respected when automatic tuning is intentionally disabled.

## Validation

| Check | Result |
|---|---|
| TypeScript check | Passed |
| Vitest | 9 files, 91 tests passed |
| Xray preparation | Passed; verified libXray AAR |
| Android Release build | Passed; 419 actionable tasks |
| Version | 4.4.45 / versionCode 173 |
| APK SHA-256 | `cd85a2afa8cd62ad0b8c8bf9d20aa0c6029526414e3e757acfe20bf62d4ef81d` |

The remaining Gradle messages are dependency deprecation/provider replacement warnings from Expo/React Native and do not indicate a project build failure.
