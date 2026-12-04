# BaryoVPN Windows x64

`BaryoVPN-Windows-x64-4.4.64-portable.exe` is a self-contained Windows x64 portable client. It includes the Electron runtime, the BaryoVPN parser/config builder bundle, the full subscription parser, Xray for Windows x64, the official Wintun DLL, and Xray geodata files.

## Use

1. Copy the EXE to a Windows 10/11 x64 machine.
2. Run it as administrator. The executable requests elevation because a system TUN/VPN adapter requires administrator access.
3. Import a VLESS, VMess, Trojan, Shadowsocks or supported Xray JSON file, or paste a subscription URL and press **Update profiles**.
4. Select a profile and press **Start VPN**.
5. Press **Stop VPN** before closing the application.

Subscription responses may be a plain URI list, Base64-encoded URI list, Clash/Mihomo YAML, Xray JSON, or a redirected HTTP(S) response. Version 4.4.64 supports all of these through the shared BaryoVPN subscription parser.

## Included protection

The generated Xray TUN configuration uses encrypted DNS over HTTPS, IPv4-first routing, IPv6 leak blocking, certificate validation, kill-switch blackhole routing and MTU 1400. Xray and Wintun are bundled; no separate runtime download is required.

## Important validation note

The artifact was cross-packaged from Linux for Windows x64. The Windows network adapter and administrator/UAC behavior must be smoke-tested on an actual Windows 10/11 x64 machine. Code signing is not included, so Windows SmartScreen may show an “unknown publisher” warning; use the SHA-256 value supplied with the release.
