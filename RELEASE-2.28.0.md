# BaryoVPN 2.28.0 · Advanced Opt-in Fragmentation

- Version: 2.28.0
- Android build: 252
- Release date: 2026-10-24

## What changed

This release adds an advanced, opt-in Fragment configuration for Xray Freedom direct TCP dialing. The feature remains OFF by default and no existing settings are removed.

Available profiles:

- Custom: user-controlled Xray packet mode, length and interval ranges.
- Compatibility: conservative `1-3` write fragmentation with `100-200` byte and `10-20` ms ranges.
- Restrictive: TLS hello fragmentation with `40-80` byte and `10-20` ms ranges.

All custom ranges are validated and clamped before they enter the Xray config: length is limited to 1–1460 bytes and interval to 1–1000 ms. Fragmentation applies only to the direct Freedom outbound and does not modify the encrypted proxy payload.

The current Xray core does not provide a generic packet-padding or arbitrary camouflage primitive, so the UI does not claim to add unsupported obfuscation. This prevents a misleading setting that would appear enabled but have no runtime effect.

## Validation

Prettier and TypeScript passed. Android clean release build and APK signature verification passed.
