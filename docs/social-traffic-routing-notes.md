# Social traffic routing notes

The official Xray TUN documentation confirms that the TUN inbound supports both TCP and UDP, while Android supplies the TUN file descriptor through `VpnService` and `xray.tun.fd`. This means an Instagram or YouTube failure can be isolated to DNS resolution, UDP/QUIC forwarding, IPv6 behavior, or the selected outbound; it is not evidence that the Android VPN interface itself is absent.

Xray documents that transparent/TUN DNS interception is performed by routing port 53 traffic to a DNS outbound. DNS requests issued by Xray's built-in DNS server then enter the routing system using the DNS `tag` as an inbound tag. Those rules must target valid inbound and outbound tags and must avoid recursive resolution loops.

For encrypted application traffic, Xray sniffing supports `tls` and `quic`. With `routeOnly: true`, the sniffed hostname is available to routing without replacing the original destination. QUIC sniffing can fail in some cases, so a conservative compatibility fallback is to block UDP/443 only, forcing affected applications to retry over HTTPS/TCP without blocking other UDP traffic.

References:

- https://xtls.github.io/en/config/dns.html
- https://xtls.github.io/en/config/inbound.html
- https://xtls.github.io/en/config/routing.html
- https://github.com/XTLS/Xray-core/blob/main/proxy/tun/README.md
