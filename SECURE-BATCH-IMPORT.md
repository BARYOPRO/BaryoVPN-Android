# BaryoVPN 2.21.0 — Secure Batch Storage

## Implemented change

The Android secure storage path now provides `saveSecretsBatchAsync`. Each profile outbound is still encrypted independently with AES/GCM using the existing Android Keystore key. The encrypted values in one batch are then written through one `SharedPreferences.Editor.commit()`.

The JavaScript import path uses batches of 32 entries and yields between batches. For 1,000 profiles this means:

- Before: up to **1,000 encryption operations + 1,000 commits**.
- Now: **1,000 independent encryption operations + 32 commits**.

The encryption count is intentionally unchanged for security. The commit count is reduced substantially for speed and storage stability.

## Failure handling

- Profile metadata is persisted only after all secure batches succeed.
- If a recoverable batch error occurs, already-written temporary secrets are cleaned up best-effort.
- A failed batch does not commit its partially encrypted in-memory entries.
- Existing single-profile save/get/delete APIs remain available for edit and restore operations.

## Security impact

Security is preserved:

- AES/GCM remains enabled.
- The Android Keystore key alias remains unchanged.
- Each secret receives its own randomized GCM IV.
- Encrypted values remain under the same `profile.<id>` keys.
- No plaintext outbound is persisted to SharedPreferences.

The batch API only changes write grouping; it does not combine plaintext secrets into one stored value or weaken encryption.

## Validation

- TypeScript check: passed.
- Prettier check: passed.
- Kotlin native module compilation: passed.
- Release APK build: passed.
- APK version: `2.21.0` / build `243`.
- APK contains the embedded production JavaScript bundle.
- APK signature verification: passed with v2.

## Benchmark context

The project parser benchmark for 1,000 mixed VLESS, VMess, Trojan and Shadowsocks records measured approximately:

- Parser: 45.8 ms
- `indexProfiles`: 0.3 ms
- Name sort: 8.9 ms
- Initial FlatList window preparation: 0.07 ms

Those numbers show that the primary large-import bottleneck was storage commit frequency, not parsing or list virtualization.

A physical Android device/emulator was not connected in the Sandbox, so exact wall-clock import time and FPS on a specific handset still need to be measured after installing the APK.
