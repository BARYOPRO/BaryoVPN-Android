# BaryoVPN 2.28.11 — Outline prefix support

## What changed

BaryoVPN now accepts and runs Outline Shadowsocks prefix disguises through the bundled Xray engine instead of importing the key and then failing at connection time. A source patch adds optional `tcpPrefix` and `udpPrefix` fields to Xray-core v26.10.21's Shadowsocks account configuration and writes those bytes at the beginning of the random AEAD salt. The remainder of the salt stays random.

Static `ss://` keys with `?prefix=...` and legacy dynamic Outline JSON keys with `prefix` apply the TCP prefix. Current dynamic YAML `tcpudp` keys may provide separate `tcp.prefix` and `udp.prefix`. The same patched libXray engine is used by Android VPN/TUN mode and local SOCKS Proxy mode. Static sharing/export preserves the TCP prefix, while dynamic `ssconf://` links remain dynamic and refresh before each in-app connection.

Prefix input is byte-validated. The core preserves at least 8 random salt bytes: the 32-byte salt ciphers accept up to 16 prefix bytes, while AES-128-GCM's 16-byte salt accepts up to 8. Prefix use with Shadowsocks 2022 ciphers is rejected, because that core path does not implement this prefix option. WebSocket/composed endpoints and different TCP/UDP servers or credentials remain explicitly unsupported.

## Verification

| Check | Result |
|---|---|
| Xray `proxy/shadowsocks` Go tests | Passed: exact TCP/UDP salt bytes and random-tail length validation |
| Xray `infra/conf` prefix tests | Passed: YAML U+00DC maps to byte `0xDC`; out-of-range code points are rejected |
| BaryoVPN TypeScript check + Vitest | Passed: all 181 tests, including static URI share/import round-trip and dynamic TCP/UDP prefixes |
| Android release build | `:app:assembleRelease` succeeded; package `com.app.baryovpnandroid`, version `2.28.11`, versionCode `263` |
| APK signature | APK Signature Scheme v2 verified; signer certificate matches BaryoVPN 2.28.10 so it can update that build |
| APK contents | Embedded JS bundle, `ssconf://` intent filter, and `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64` JNI libraries verified. Each APK library matches the patched AAR after Gradle's standard debug-symbol stripping. |
| AAR pin | `987232a0542dc8c46ab2ea1d626b398af570d7b3418dbe17db16359c94a0b733` |
| APK SHA-256 | `57d569430a974a049bdc7202eddd74beaacb2fe4d5616d22eec7b1a076b7d615` |

A successful connection to a particular private Outline server still depends on that server being reachable and the key being authorized; no private access key was provided for a live device-to-server test. The release APK is signed using the same debug certificate as the preceding build because no production keystore is configured.

## Engine source and rebuild

The AAR is built as one Go runtime from the matching upstream Xray-core/libXray `v26.10.21` sources plus [`patches/xray-core-v26.10.21-outline-prefix.patch`](patches/xray-core-v26.10.21-outline-prefix.patch). It is not the unmodified official binary artifact and does not mix separately built Go runtimes. Rebuild it with [`scripts/build-libxray-outline-prefix.sh`](scripts/build-libxray-outline-prefix.sh); the source tree's checker pins the AAR by SHA-256.
