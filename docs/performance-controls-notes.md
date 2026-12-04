# Performance and flexible settings notes

The working `UseSystem` DNS query strategy must remain selectable. Xray documents that it adapts query types to the operating system's gateway availability, which can be preferable on mixed IPv4/IPv6 mobile networks.

The settings that can be exposed without fabricating performance claims are: DNS cache/optimistic stale responses, parallel DNS queries, TUN sniffing with `routeOnly`, direct routing for private-network destinations, a bounded Xray connection-idle policy, UDP control, and the existing QUIC-to-TCP video fallback.

DNS cache and parallel queries reduce repeated resolver wait time where the resolver supports them. They cannot increase a server's bandwidth. Xray policy `connIdle` controls how long an inactive connection is retained, while `bufferSize` has platform-sensitive memory and UDP-drop trade-offs, so Baryo should leave its value at the Xray default instead of exposing a misleading speed slider.

Xray routing supports explicit CIDR rules for local/private ranges, and sniffing `routeOnly` exposes HTTP/TLS/QUIC destination metadata to routing without replacing the actual destination. Baryo uses explicit RFC1918, loopback, link-local and private IPv6 ranges so the bundled runtime does not depend on a geodata file. These controls are suitable for a local-network bypass switch and a transparent-routing compatibility switch.

References:

- https://xtls.github.io/en/config/dns.html
- https://xtls.github.io/en/config/policy.html
- https://xtls.github.io/en/config/routing.html
- https://xtls.github.io/en/config/inbound.html
