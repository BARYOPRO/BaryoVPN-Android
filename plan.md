# BaryoVPN Proxy Redesign Plan

## Goal
Make Local Proxy clear, fast and reliable for ordinary users while exposing real Xray controls without unnecessary complexity.

## Technical approach
- Organize the proxy screen around current status, run mode, endpoints, LAN sharing and a short guide.
- Keep the real `VpnProvider` APIs (`updateSettings`, `connect`, `disconnect`) and clipboard integration.
- Clearly distinguish Device VPN from Local Proxy and block mode changes while the runtime is active.
- Show real SOCKS5/HTTP endpoints with independent copy actions and loopback/LAN binding status.
- Use responsive layouts that avoid overflow on narrow phones.
- Keep animation limited to press feedback and state-color changes to avoid battery use.

## Design principles
Status first, minimal text, secure defaults, one obvious primary action, clear LAN-risk messaging, and no fabricated endpoints or runtime states.
