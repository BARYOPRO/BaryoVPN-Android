# Baryo VPN DNS Upgrade

This source revision upgrades the Xray DNS layer without changing the existing profile formats or the HTTP/SOCKS/TUN architecture.

## Changes

- New installs default to DNS-over-HTTPS (DoH) instead of plain UDP DNS.
- Cloudflare DoH is the default primary resolver.
- Google DoH is automatically added as a secondary resolver when the selected DoH endpoint is not Google.
- If Google DoH is selected, Cloudflare becomes the secondary resolver.
- DoT mode now has an automatic secondary resolver using the other major provider.
- Encrypted DNS entries use explicit 2.5s upstream timeouts and Xray fallback semantics.
- Existing Custom and System DNS modes remain available and preserve their explicit behavior.
- DNS cache, stale serving and parallel queries remain enabled by the existing performance settings.
- Android DNS packets captured by the TUN continue to be routed to the Xray DNS outbound.
- Existing YouTube/Google Play TCP/UDP routing rules are preserved.

## Important

The CA certificate is not modified by this change. DNS belongs in the Xray/VPN layer, not in X.509 certificates.

Existing persisted user settings are intentionally not migrated automatically. Only `DEFAULT_SETTINGS` changes, so existing users who already selected a DNS mode keep their choice.

## Verification

The modified TypeScript files were checked with TypeScript 5.8.3 using `--noEmit` and then compiled to a temporary CommonJS build. A representative default Xray config was generated and parsed successfully as JSON.
