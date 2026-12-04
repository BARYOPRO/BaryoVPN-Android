# BaryoVPN 2.28.13

**Android version code:** 265  
**Xray-core:** v26.10.21 with the checked-in Outline prefix patch  
**Date:** 2026-10-30

## Changes

Fixed the Outline `ssconf://` upload-without-response failure. Web Turbo could enable Xray's proprietary Mux framing automatically, which a standard Outline Shadowsocks server does not understand. The config builder now disables Xray Mux for dynamic Outline keys and explicitly prefixed Outline Shadowsocks profiles while leaving other profiles' settings unchanged. The resolver continues to refresh dynamic access information before connecting [2], and prefix bytes remain at the start of the Shadowsocks salt [1].

Quick Diagnostics now has scrollable Overview and Logs tabs, severity filters, newest-first entries, a redacted-copy action, and a clear-history action. The Close button respects Android's bottom safe area. Diagnostic privacy now includes hostnames, IP addresses, URLs, UUIDs, and key-like values, and Activity classifies OpenSSL syscall failures as TLS diagnostics.

## Verification

The provided dynamic key was tested with the patched Xray-core on Linux using the production config builder defaults: the HTTPS ping returned HTTP 204, a 1 MiB download completed with HTTP 200, and Xray counters recorded both upload and download. `pnpm check` passed, all 188 Vitest tests passed, and focused patched-core Shadowsocks and Outline config tests passed.

The Android release APK is signed with Gradle's debug certificate because no production keystore is configured. The live connectivity test exercised the patched Linux core; it does not replace a physical-device test of Android VPN routing.

## References

[1]: https://developer.getoutline.org/vpn/advanced/prefixing "Outline prefixing"
[2]: https://developer.getoutline.org/vpn/management/dynamic-access-keys "Outline dynamic access keys"
