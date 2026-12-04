# BaryoVPN 2.28.7 · QR Success Confirmation

- Version: 2.28.7
- Android build: 259
- Release date: 2026-10-25

## UX improvement

- Added a dedicated success state after a valid QR scan.
- Shows the Baryo VPN logo, green checkmark, validation message and a short secure handoff indicator.
- Subscription QR scans continue to Add Subscription after the confirmation state.
- Manual configuration QR scans continue to Servers after the confirmation state.
- Invalid QR data still returns to the scanner with the existing error and retry flow.
- No parser, Xray-core, VPN service, storage or Subscription contract was changed.

## Verification

TypeScript, the full Vitest suite, clean Android release build, APK metadata and APK signature verification passed.
