# Baryo VPN 4.4.4 — Secure Advanced Transport Editor

## Security boundary

The editor receives a non-sensitive projection of `streamSettings` only. It never exposes or edits:

- VLESS/VMess UUIDs
- passwords
- flow credentials
- Shadowsocks secrets
- Trojan passwords
- private keys
- outbound `settings`

The write path clones the encrypted outbound and replaces only `outbound.streamSettings`. The credential object under `outbound.settings` is preserved unchanged.

## Supported editor controls

- Transport: TCP, WebSocket, gRPC, HTTPUpgrade, XHTTP, mKCP, Hysteria
- Security: None, TLS, REALITY
- Common: path/service name, host/authority, SNI, uTLS fingerprint, ALPN
- XHTTP: mode, Extra JSON, `scMaxEachPostBytes`, `xPaddingBytes`, `noGRPCHeader`
- REALITY: public key, short ID, SpiderX
- Existing endpoint and network policy controls remain available

## Guardrails

- REALITY is rejected for unsupported transports.
- Hysteria requires TLS.
- XHTTP Extra must be a valid JSON object.
- Unsupported proxy types cannot use Xray transport editing.
- No transport change is committed until validation succeeds.

## Validation

- TypeScript: passed
- Vitest: 66 tests passed
- Release APK: built successfully
- APK version: 4.4.4 / versionCode 134
- ABI coverage: armeabi-v7a, arm64-v8a, x86, x86_64
- APK signature: APK Signature Scheme v2 verified
