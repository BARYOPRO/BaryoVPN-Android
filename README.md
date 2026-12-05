<div align="center">
  <img src="assets/baryovpn-hero.png" alt="BaryoVPN for Android" width="820" />

  # BaryoVPN for Android

  **A clear, privacy-minded Android VPN experience.**

  Organized profiles · Live connection insight · Five native release variants · Signed releases

  <p>
    <a href="https://github.com/BARYOPRO/BaryoVPN-Android/releases/latest"><img src="https://img.shields.io/github/v/release/BARYOPRO/BaryoVPN-Android?display_name=tag&style=for-the-badge&logo=android&logoColor=white&label=Latest%20release&color=2563EB" alt="Latest release" /></a>
    <a href="https://github.com/BARYOPRO/BaryoVPN-Android/releases"><img src="https://img.shields.io/github/downloads/BARYOPRO/BaryoVPN-Android/total?style=for-the-badge&logo=github&logoColor=white&label=Downloads&color=0F766E" alt="Total downloads" /></a>
    <a href="https://github.com/BARYOPRO/BaryoVPN-Android/issues"><img src="https://img.shields.io/github/issues/BARYOPRO/BaryoVPN-Android?style=for-the-badge&logo=github&logoColor=white&label=Issues&color=7C3AED" alt="Open issues" /></a>
  </p>

  <p>
    <a href="https://github.com/BARYOPRO/BaryoVPN-Android/releases/latest">Download latest</a> ·
    <a href="https://github.com/BARYOPRO/BaryoVPN-Android/releases">Release history</a> ·
    <a href="https://github.com/BARYOPRO/BaryoVPN-Android/issues/new/choose">Report a problem</a> ·
    <a href="SECURITY.md">Security</a>
  </p>
</div>

> [!IMPORTANT]
> This is the official **APK distribution hub** for BaryoVPN Android. The safe application source is included in this public repository. Signing keys, private configuration, subscription URLs and server credentials are intentionally excluded.

## Download and install

For most users, download the **Universal APK**. It contains all four supported Android ABIs and is the safest choice when you do not know your device architecture.

| Download | ABI | Best for |
| --- | --- | --- |
| [Universal APK](https://github.com/BARYOPRO/BaryoVPN-Android/releases/latest) | `arm64-v8a` + `armeabi-v7a` + `x86` + `x86_64` | **Recommended** when unsure |
| [arm64-v8a APK](https://github.com/BARYOPRO/BaryoVPN-Android/releases/latest) | `arm64-v8a` | Modern ARM phones; smallest common download |
| [armeabi-v7a APK](https://github.com/BARYOPRO/BaryoVPN-Android/releases/latest) | `armeabi-v7a` | Older 32-bit ARM phones |
| [x86 APK](https://github.com/BARYOPRO/BaryoVPN-Android/releases/latest) | `x86` | Older Intel devices and emulators |
| [x86_64 APK](https://github.com/BARYOPRO/BaryoVPN-Android/releases/latest) | `x86_64` | 64-bit Intel devices and emulators |

Every release also includes a `SHA256SUMS.txt` file. Verify the checksum after downloading when the file will be used on a sensitive device. Android will show its normal installer confirmation; BaryoVPN does not install APKs silently.

## What BaryoVPN offers

| Area | Experience |
| --- | --- |
| **Home dashboard** | Protection state, selected profile, latency, protocol, DNS mode and live traffic in one calm view. |
| **Server center** | Search, select, test and organize individual profiles or subscription groups. |
| **Privacy controls** | DNS, IPv6 protection, app coverage, kill-switch guidance and Ghost Mode controls. |
| **Profiles and QR** | Import supported links, JSON files, QR codes and subscription sources with validation. |
| **Local diagnostics** | Review sanitized connection events and runtime guidance directly on the device. |
| **Proxy and gateway** | Use local SOCKS5/HTTP proxy endpoints and inspect gateway activity when enabled. |
| **Responsive UI** | Consistent layouts across compact phones, large screens, light mode and dark mode. |

## Supported profile formats

Support depends on the fields supplied by a profile and the capabilities of the bundled Xray/libXray core. Common formats include:

- VLESS, including common Reality and Vision fields
- VMess
- Trojan
- Hysteria2 (`hysteria2://` and `hy2://`)
- Shadowsocks and Outline dynamic access keys
- SOCKS5 and HTTP proxy profiles
- XHTTP transport profiles

Invalid or incomplete data is reported clearly instead of being silently treated as a working connection.

## Privacy and security

BaryoVPN is designed around local control:

- Profiles and credentials stay in protected local storage paths on the device.
- Diagnostic views are sanitized to avoid exposing secrets.
- The public repository contains no private server data, subscription links or signing material.
- Android owns the VPN permission and installer confirmation flows.

No VPN application can guarantee privacy in every network, device or application environment. Review the [security policy](SECURITY.md) before opening a public issue, and never post UUIDs, passwords, subscription URLs, access keys or private server details.

## Compatibility

- Android 7.0 or newer — minimum API 24
- Signed release APKs for `arm64-v8a`, `armeabi-v7a`, `x86` and `x86_64`
- Android's standard VPN permission and installation flows
- Universal APK plus separate `arm64-v8a`, `armeabi-v7a`, `x86` and `x86_64` APK variants
- Some manufacturers require battery-optimization exemptions for reliable background operation

## Release quality

Release assets are published with a monotonically increasing Android `versionCode`, a unique Git tag and SHA-256 checksums. The release process validates APK integrity, package metadata, signing status and native ABI contents before publication.

The current public release is [BaryoVPN 2.43.45 · Build 432](https://github.com/BARYOPRO/BaryoVPN-Android/releases/tag/v2.43.45), with signed Universal, `arm64-v8a`, `armeabi-v7a`, `x86` and `x86_64` APKs plus SHA-256 checksums. This release hardens server testing across VPN lifecycle transitions: disconnected profiles use the standalone probe, only the connected profile uses active probing, and teardown races return a structured result instead of an uncaught native exception. Smart Pause temporarily sleeps the active VPN runtime and resumes it automatically after the selected duration.

## Public source and reproducible builds

This repository contains the complete safe application source: the TypeScript/React Native app, native Kotlin VPN module, Android project and Gradle configuration, bundled native integration, regression tests, and build/release scripts needed to inspect and reproduce the app. It intentionally excludes the official signing keystore, `local.properties`, environment files, credentials, APK outputs and generated build directories. The bundled native engine is published only when required for a reproducible Android build; verify its checksum against the release metadata.

Before publishing or distributing a build, use a private signing keystore and never commit it to GitHub. Release APKs in the Releases section are signed artifacts; the source tree itself does not contain the private signing material.

## Help, bugs and ideas

- [Report a reproducible bug](https://github.com/BARYOPRO/BaryoVPN-Android/issues/new?template=bug_report.yml)
- [Suggest an improvement](https://github.com/BARYOPRO/BaryoVPN-Android/issues/new?template=feature_request.yml)
- [Browse open issues](https://github.com/BARYOPRO/BaryoVPN-Android/issues)
- [Read the security policy](SECURITY.md)
- [Browse all releases](https://github.com/BARYOPRO/BaryoVPN-Android/releases)

When reporting a bug, include the app version, Android version, device model, APK architecture and a short reproduction path. Remove all private configuration data before posting.

## License

This public distribution repository is **All rights reserved**. See [LICENSE](LICENSE) for the applicable terms. The public APK and branding may not be copied, modified, redistributed or used to create a derivative product without written permission from the copyright holder.

<div align="center">
  <br />
  <strong>BaryoVPN</strong> · clear status · organized profiles · ready to connect
  <br />
  <sub>Official Android APK distribution · safe source and signed releases</sub>
</div>
