# BaryoVPN 2.28.10 · Outline ssconf Support

- App version: 2.28.10
- Android version code: 262
- Xray engine: libXray v26.10.21

## Outline access-key support

BaryoVPN can now import static Outline Shadowsocks `ss://` keys and dynamic `ssconf://` keys. The dynamic key URL is converted to HTTPS, its query string is preserved, and a URL fragment is used as the profile name. JSON keys using `server`, `server_port`, `method` and `password`, plus direct YAML `tcpudp` Shadowsocks configs with matching TCP/UDP endpoint and credentials, are converted into a native Xray Shadowsocks outbound.

Dynamic keys are fetched on import and refreshed before each in-app connection, profile test and configured fallback attempt. The source URL is kept in the encrypted outbound profile data and is removed from the generated Xray runtime config. Requests require HTTPS, have a 15-second fetch timeout and a 2 MB response limit. Android now registers `ssconf://` as a direct app link.

Sharing an imported dynamic profile preserves its original `ssconf://` URI instead of freezing the currently returned server credentials into a static Shadowsocks link.

## Explicit compatibility limits

The bundled Xray Shadowsocks outbound does not implement Outline prefix disguises, Outline Shadowsocks-over-WebSockets, composed or multi-hop endpoints, or independent TCP and UDP servers/credentials. Those configs are rejected with a specific explanation rather than imported as profiles that appear usable but cannot connect correctly. Standard Shadowsocks cipher compatibility continues to depend on the bundled Xray core.

## Validation status

`pnpm check` passed, all 180 Vitest tests passed, the Android manifest and config plugin checks passed, and Gradle `assembleRelease` completed successfully. The APK contains its embedded JavaScript bundle and native libraries for `arm64-v8a`, `armeabi-v7a`, `x86` and `x86_64`; its manifest reports version 2.28.10/versionCode 262 and registers `ssconf://`. APK signature verification passed with APK Signature Scheme v2. The signing certificate matches the preceding 2.28.9 APK, so Android can install this as an update over that build.

The artifact is a Gradle **Release variant**, but this project currently signs it with the Android debug certificate (SHA-256 `5e1696a042dd532456f7858233675f7f0c53191874ac36f654a2848983515622`) because no production release keystore is configured. No real Outline server credential was supplied, so end-to-end VPN traffic has not been tested against a live server.

APK SHA-256: `eb1cd08d7f8cc7011324b43be2aadcad9186f184d29575ac71aec1544a20e7fa`

## References

- [Outline Dynamic Access Keys and ssconf](https://developer.getoutline.org/vpn/management/dynamic-access-keys/)
- [Outline Access Key Configuration](https://developer.getoutline.org/vpn/management/config)
- [Outline Connection Prefix Disguises](https://developer.getoutline.org/vpn/advanced/prefixing/)
- [Xray-core Shadowsocks outbound](https://xtls.github.io/en/config/outbounds/shadowsocks.html)
