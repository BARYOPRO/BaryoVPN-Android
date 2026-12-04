# Baryo VPN 4.4.5 — Protected Share

## What the sender can configure

A Protected Share is created from the Profile Backup screen. The sender chooses the network rule: all networks, Wi-Fi only, mobile data only, or manual/offline. The sender can also enter a title, a group or advertisement message, and an optional link. A password of at least eight characters is required, and the package uses the existing authenticated encrypted backup path.

The sender can choose whether the recipient may re-export the protected profile. Editing, Transport/XHTTP editing, and protected settings editing are disabled in the package by design.

## Recipient experience

After import, the profile is marked with a lock badge. The advertisement title, message, and optional link are shown in the server list. The protected network policy is stored on the profile and is used by the existing network-policy gate. The manual editor displays the profile but refuses to save changes.

## Enforcement

The policy is enforced in storage operations, not only in the UI. Rename, endpoint changes, Transport/XHTTP changes, and network-policy changes are rejected for locked profiles. Re-export is rejected unless the sender explicitly allowed it. An optional expiry timestamp is supported by the schema and is checked before edits.

Existing normal backups remain compatible. The protected format uses backup version 3; legacy versions 1 and 2 continue to import.

## Security boundary

The profile payload is password-encrypted with the existing native AES-GCM backup implementation. The Baryo app treats the protected policy as immutable and enforces it at import and storage boundaries. As with any client-only feature, a rooted device, modified APK, or custom fork of the application can bypass client enforcement; absolute authority over an untrusted device would require a server-side policy service.

## Validation

- TypeScript: passed
- Vitest: 67 tests passed
- Release APK: built successfully
- APK version: 4.4.5 / versionCode 135
- ABI coverage: armeabi-v7a, arm64-v8a, x86, x86_64
- APK Signature Scheme v2: verified
