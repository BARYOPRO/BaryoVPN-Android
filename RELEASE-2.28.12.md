# BaryoVPN 2.28.12 — connection checks and diagnostics polish

## Changes

Ping probes now follow HTTP redirects. If the stock Google HTTP 204 endpoint is filtered, the app tries a short, bounded set of independent HTTPS checks; custom ping URLs are never silently replaced. The native health monitor uses the same behavior to reduce false failure/recovery states caused by redirects or carrier filtering.

Traffic sampling reads only Xray inbound counters. Its local metrics reader now has a longer bounded timeout, accepts HTTP/1.0 and HTTP/1.1, and records a credential-free reason in Activity when the metrics endpoint or active inbound counters are unavailable. It never substitutes device-wide totals. The dashboard explains that Local Proxy is not system-wide and requires apps to use the configured local proxy; Device VPN mode is the mode for Android-routed device/app traffic.

Quick Diagnostics is now scrollable on short screens, accounts for Android's bottom safe-area inset, and keeps Close above the system navigation area. Navigation selection colors use the app's primary accent for a more consistent UI.

## Verification results

| Check | Result |
|---|---|
| TypeScript check | Passed |
| Vitest | 183 tests passed across 16 files |
| Android Kotlin | `:baryo-vpn-native:compileReleaseKotlin` passed |
| Android release build | `assembleRelease` succeeded; `com.app.baryovpnandroid`, version `2.28.12`, versionCode `264` |
| APK archive and bundle | ZIP integrity passed; embedded `assets/index.android.bundle` confirmed |
| APK signing | APK Signature Scheme v2 verified; signer certificate matches BaryoVPN 2.28.11 |
| Native ABIs | `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64` present |
| Patched engine | `libgojni.so` in all four APK ABIs matches the pinned patched AAR after Gradle debug-symbol stripping |
| Outline deep link | `ssconf://` intent scheme present in packaged Android manifest |
| Patched libXray AAR SHA-256 | `987232a0542dc8c46ab2ea1d626b398af570d7b3418dbe17db16359c94a0b733` |
| APK SHA-256 | `b5a8a992a7f4da976e6acecd85b76f5311722603852f97ab6dcafff0e33a91a9` |

The APK was not tested against the user's private server on a physical Android device, because that device and access key are not available in this build environment. A successful core start/config validation is not proof that a particular remote server is reachable or that its credentials/policy are valid. If traffic remains at zero after installing this update, Activity now records a safe reason for missing Xray counters; share that warning and the server-test error with secrets, hostnames and keys redacted.

The APK is signed with the same Android debug certificate as previous deliveries so it can update those builds. A production signing keystore is not configured.
