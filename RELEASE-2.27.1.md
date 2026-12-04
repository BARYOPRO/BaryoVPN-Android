# BaryoVPN 2.27.1 · Traffic & Dashboard Hotfix

- Version: 2.27.1
- Android build: 251
- Release date: 2026-10-24

## Fixes

- Activity no longer labels persisted lifetime counters as SESSION TOTAL. It now uses the current connection's `downloadBytes + uploadBytes`.
- Shared byte formatting rejects NaN, Infinity and negative values and supports TB/PB without producing an invalid unit.
- Native status metrics are normalized before entering React state. Invalid or impossible rates are rendered as zero/unknown instead of propagating through charts and cards.
- Dashboard server cards tolerate legacy or incomplete profile fields for protocol, name, host and port, preventing a render crash when opening or selecting an old profile.
- Rate chart input is bounded so corrupt native values cannot create invalid SVG geometry.

## Validation

Prettier and TypeScript passed. The Android release build is clean and the APK is signature-verified.
