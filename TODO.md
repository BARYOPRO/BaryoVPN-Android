# BaryoVPN Engineering Checklist

## Hotspot Gateway
- [x] Provide a dedicated status page reachable from Home and Proxy.
- [x] Preserve the Device VPN TUN while exposing SOCKS5 on 10808 and HTTP on 8080 to trusted local clients when enabled.
- [x] Show upstream network type, VPN state, discovered local address, gateway state and usable endpoints.
- [x] Require a controlled reconnect when gateway settings change during VPN runtime.
- [x] Explain that this is a manually configured client proxy, not transparent tethering without root or privileged permissions.
- [x] Link to Android Wi-Fi/hotspot settings and provide setup guidance.

## Proxy alignment and redesign
- [x] Keep Proxy in the primary tab layout with consistent sizing and visibility limited to Local Proxy mode.
- [x] Show actual runtime state, selected profile and Start/Stop action first.
- [x] Provide clear Device VPN and Local Proxy controls and block unsafe mode changes while running.
- [x] Show real SOCKS5/HTTP endpoints, copy actions, online state and loopback/LAN binding.
- [x] Make loopback the secure default and LAN sharing explicit and warning-based.
- [x] Preserve provider, clipboard and Xray settings behavior without fabricated endpoints.
