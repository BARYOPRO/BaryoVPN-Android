# BaryoVPN 2.25.0 — XHTTP Support and TUIC Detection

## XHTTP

XHTTP is supported end-to-end through VLESS links and Xray JSON. The parser preserves the XHTTP network, path, host, mode, extra object, `scMaxEachPostBytes`, `xPaddingBytes` and `noGRPCHeader`, along with TLS or REALITY settings. The manual import screen now explains that these fields are detected automatically; the user does not need to construct them by hand.

A parser test using a VLESS + XHTTP URI passed and produced the expected XHTTP object with `/edge`, `auto` mode and the supplied extra settings.

## TUIC v5

The bundled native engine is Xray-core. Direct inspection of the shipped `libXray.aar` confirmed XHTTP/split-http and Hysteria symbols, but no TUIC outbound implementation or `proxy/tuic` package. Therefore this build does not claim executable TUIC support. `tuic://` input is detected early and returns a precise message instead of being imported into a profile that would fail only at connection time.

Actual TUIC v5 support requires bundling or migrating to a TUIC-capable engine such as sing-box, then adapting the Android service, configuration schema, metrics, lifecycle and security review. Adding a parser alone would not be safe or functional.

## Validation

TypeScript and Prettier checks passed. The clean Android release build passed. Version: `2.25.0`, build `248`.
