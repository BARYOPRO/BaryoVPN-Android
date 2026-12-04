# Advanced networking implementation notes

## Official contracts reviewed

- Xray Freedom fragment documentation: https://xtls.github.io/en/config/outbounds/freedom.html
  - Fragment belongs in the Freedom outbound `settings.fragment` object.
  - `packets` supports `tlshello` or a write range such as `1-3`; `length` is a byte range and `interval` is a millisecond range.
  - Fragmentation changes TCP delivery behavior and is not a general speed boost; it must be opt-in and limited to supported direct/Freedom traffic.

- Xray FakeDNS documentation: https://xtls.github.io/en/config/fakedns.html
  - FakeDNS maps domains to an IP pool and requires DNS traffic to be routed to the DNS outbound.
  - The configured `poolSize` must not exceed the address capacity of the selected CIDR pool.
  - Client inbound sniffing must include `fakedns` for destination restoration; otherwise connections can fail. FakeDNS may pollute the local DNS cache after Xray stops.

- Xray inbound/sniffing documentation: https://xtls.github.io/en/config/inbound.html
  - `destOverride` supports `http`, `tls`, `quic`, and `fakedns`.
  - `routeOnly: true` uses the sniffed domain for routing without replacing the original proxy destination.
  - `metadataOnly` is a separate trade-off and should not be silently enabled.

- Android VPN guide: https://developer.android.com/develop/connectivity/vpn
  - Per-app VPN uses `VpnService.Builder.addAllowedApplication()` or `addDisallowedApplication()`; the two modes must not be mixed.
  - Allowed/disallowed package names must be real installed packages and the app must persist the selection before establishing the TUN interface.
  - A full-device route requires open routes such as `0.0.0.0/0` and/or `::/0`.

## Implementation boundary

The app must expose these settings only when their generated config and native Android behavior are wired together. Fragment will not be applied to the selected VLESS/VMess/Trojan outbound indiscriminately: it is generated on the direct Freedom outbound according to the documented Xray contract. Protected NVP files remain outside this work unless an official or user-authorized decryptable format is supplied.
