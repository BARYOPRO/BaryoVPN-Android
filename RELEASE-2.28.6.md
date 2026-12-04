# BaryoVPN 2.28.6 · Subscription Center UI

- Version: 2.28.6
- Android build: 258
- Release date: 2026-10-26

## UI improvements

- Redesigned the shared Add/Edit Subscription screen with a cleaner modern hierarchy and compact responsive controls.
- Added Copy link with explicit user action and success feedback.
- Kept Paste link, QR scanning and Clear link as dedicated quick actions.
- Added Auto-name using a safe hostname-aware unique-name generator.
- Added live URL preview showing protocol, hostname, validation state and HTTPS badge.
- Preserved the existing Subscription ID, encrypted URL storage, parser, refresh, partial-response retention, policy and scheduler contracts.
- No Xray core, native VPN service or secure storage behavior was changed.

## Verification

TypeScript and the full Vitest suite passed before the Android release build.
