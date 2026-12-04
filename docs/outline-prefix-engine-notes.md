# Outline prefix implementation notes

The previous importer rejected every prefix-bearing Outline key. That was incorrect for the user's requested server and has been replaced by an engine-level implementation.

Outline documents `prefix` as bytes that must occupy the first bytes of the Shadowsocks salt, limited to 16 bytes. Dynamic access-key YAML can supply distinct `tcp.prefix` and `udp.prefix` values; a static `ss://` query prefix applies to TCP. This is not an arbitrary TCP payload prepended before encryption. Source: [Outline Connection Prefix Disguises](https://developer.getoutline.org/vpn/advanced/prefixing/).

The Xray v26.10.21 standard Shadowsocks config has no prefix field; its TCP writer creates a random salt in `proxy/shadowsocks/protocol.go`, and UDP packet encoding creates its salt in the same package. Source: [Xray Shadowsocks outbound docs](https://xtls.github.io/en/config/outbounds/shadowsocks.html) and tagged source [proxy/shadowsocks/protocol.go](https://github.com/XTLS/Xray-core/blob/v26.10.21/proxy/shadowsocks/protocol.go).

The implementation carries optional `tcpPrefix`/`udpPrefix` bytes in the Shadowsocks account config, converts YAML's U+0000..U+00FF prefix string to its original bytes, and overwrites only the leading bytes of the random salt. It preserves at least eight random salt bytes: up to 16 prefix bytes for the 32-byte salt ciphers and up to 8 bytes for the 16-byte AES-128-GCM salt. This avoids accepting a prefix that would turn the whole salt into a fixed value. Dynamic keys may refresh independently while using the bundled Xray runtime.

The patched AAR must be built together with the patched Xray-core sources and its matching libXray wrapper. Do not combine independently-built Go shared libraries in one Android process.

## References

- [1] [Outline Foundation, Connection Prefix Disguises](https://developer.getoutline.org/vpn/advanced/prefixing/)
- [2] [Outline Foundation, Access Key Configuration](https://developer.getoutline.org/vpn/management/config)
- [3] [XTLS, Xray-core Shadowsocks outbound configuration](https://xtls.github.io/en/config/outbounds/shadowsocks.html)
- [4] [XTLS, Xray-core v26.10.21 Shadowsocks protocol source](https://github.com/XTLS/Xray-core/blob/v26.10.21/proxy/shadowsocks/protocol.go)
- [5] [XTLS, libXray Android build instructions](https://github.com/XTLS/libXray/blob/v26.10.21/README.md)
