# Subscription Format Support

Baryo VPN normalizes every successfully detected source into existing Xray outbound records. The app does not execute remote configuration code, consume remote routing rules, or start background refreshes without a user action.

| Source payload | Handling in Baryo VPN |
|---|---|
| Plain URI list | Parses newline-separated `vless://`, `vmess://`, `trojan://` and `ss://` links. |
| Base64 URI list | Decodes once to UTF-8, then applies the same URI-list parser. |
| Xray JSON | Imports supported items from `outbounds`; other outbounds are ignored with a count in the refresh result. |
| Clash/Mihomo YAML | Reads `proxies` or proxy-provider `payload`, translates supported `ss`, `vmess`, `vless` and `trojan` entries to Xray outbounds, and reports unsupported proxy types without failing the entire source. |

Mihomo documents HTTP, file and inline proxy providers, plus inline `payload` entries. [1] Xray uses JSON and represents selectable remote routes in `outbounds`. [2]

## Security boundaries

Subscription URLs are stored locally as secrets. A refresh is initiated manually from the Subscription group interface; there is no periodic or background download. The downloader permits `https://` and `http://` URLs only, enforces a 2 MB response-size limit and a 15-second timeout, does not follow configuration-supplied commands, and stores only normalized supported profiles.

## References

[1] [Mihomo — Proxy Providers](https://wiki.metacubex.one/en/config/proxy-providers/)

[2] [Project X — Configuration File](https://xtls.github.io/en/config/)
