# Baryo VPN Protocol Compatibility Matrix

This document defines the implementation contract for the requested protocol specification. A field is only exposed as active when it is represented in the generated Xray configuration and accepted by the bundled libXray runtime.

| Protocol | Real core path | Supported transports/security | Credentials and protocol fields | Compatibility boundary |
|---|---|---|---|---|
| VLESS | Xray outbound `vless` | TCP/RAW, WebSocket, gRPC, HTTPUpgrade, XHTTP, mKCP; TLS and REALITY where Xray accepts the combination | UUID, flow, encryption, packet encoding, SNI, ALPN, uTLS fingerprint, REALITY public key/short ID/SpiderX, host/path/service/authority; XHTTP mode/extra/padding controls | XHTTP uses the current `xhttpSettings` fields; HTTPUpgrade remains supported for compatibility but XHTTP is preferred for new profiles |
| VMess | Xray outbound `vmess` | TCP, WebSocket, gRPC, HTTPUpgrade, XHTTP, mKCP; TLS where accepted | UUID, legacy AlterID, security method, SNI, ALPN, fingerprint, host/path/service | AlterID is retained for legacy compatibility but is not silently converted to another security model |
| Trojan | Xray outbound `trojan` | TCP, WebSocket, gRPC, HTTPUpgrade, XHTTP, mKCP; TLS where accepted | Password, SNI, ALPN, fingerprint, host/path/service | Trojan requires a valid password and server endpoint; REALITY is not inferred unless the core schema supports it |
| Shadowsocks | Xray outbound `shadowsocks` | TCP/UDP through the Xray outbound; multiplex only when accepted by the selected core schema | Cipher/method, password, plugin metadata when representable | Plugin and plugin options are preserved only if Xray can execute them; unsupported external plugin runtimes are rejected |
| SOCKS5 | Xray outbound `socks` | TCP/UDP according to outbound settings | Server, port, username, password, version, UDP | Authentication is validated; no fake TLS is added unless represented by an explicit supported transport |
| HTTP Proxy | Xray outbound `http` | HTTP and HTTPS proxy endpoints | Server, port, username, password, TLS, SNI, ALPN, uTLS fingerprint | HTTPS proxy semantics are kept distinct from an HTTP inbound; certificate verification cannot be disabled |

## Shared feature policy

Address, port, credentials, network selection, TLS/SNI/ALPN/fingerprint, IPv4/IPv6 behavior, UDP, multiplex, timeout, keep-alive, proxy chaining, fallback, load balancing, validation, URI/QR, and JSON import/export are treated as separate capabilities. The parser accepts the common `fp`, `fingerprint`, `utls`, and `client-fingerprint` aliases and emits Xray's TLS `fingerprint` field. They are not automatically copied between protocols when the destination schema differs.

Fallback is implemented as an ordered profile recovery chain. Load balancing is implemented only through valid Xray balancer/selector objects and only when the generated configuration passes `testXray`; otherwise the UI reports that the selected profiles cannot be balanced. Proxy chaining is represented through an explicit outbound chain and never by changing the user's server endpoint silently.


## Acceptance rules

Every newly exposed field must satisfy four conditions: it has a typed profile representation, the parser/importer preserves it, the config builder emits it or rejects it with a precise message, and a regression test validates the result. Unsupported combinations must be visibly labeled unsupported rather than displayed as enabled.
