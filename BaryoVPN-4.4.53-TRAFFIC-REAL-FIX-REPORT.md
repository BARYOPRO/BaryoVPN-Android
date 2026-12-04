# BaryoVPN 4.4.53 — Real Traffic Parser Fix

## What was actually wrong

The previous release queried the correct Xray endpoint but parsed the wrong JSON shape. I incorrectly expected flat keys such as `inbound>>>tun-in>>>traffic>>>downlink` at the root of `/debug/vars`. Xray Metrics actually returns nested expvar data under:

`stats.inbound.<tag>.downlink` and `stats.inbound.<tag>.uplink`

Because the parser found no matching keys, the native status correctly stayed unavailable and the dashboard showed `—`.

## Fix in 4.4.53

The parser now reads the documented nested structure exactly:

- VPN mode: `stats.inbound.tun-in.downlink/uplink`
- Proxy mode: `stats.inbound.socks-in.downlink/uplink` plus `stats.inbound.http-in.downlink/uplink`

A non-recursive flat compatibility path is retained only for older cores. No device-wide `TrafficStats`, fake values, random values, timers or synthetic fallback is used.

The earlier loopback cleartext issue is also included: only `localhost` and `127.0.0.1` are allowed for the internal Xray metrics listener; external cleartext remains blocked.

## Validation

TypeScript check passed. Vitest passed with **92/92 tests**. Android Release build passed for version **4.4.53**, versionCode **181**.

I am not claiming physical-device traffic validation from the sandbox. After installing this build, the decisive check is that Activity receives no `Session traffic counters are unavailable` warning and the dashboard changes from `—` after the first one-second poll while traffic crosses the VPN.
