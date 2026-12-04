# BaryoVPN 4.4.52 — Traffic Dashboard Fix

## Root cause

The Xray metrics endpoint is a local HTTP listener on `localhost:49227`. Release builds had `android:usesCleartextTraffic="false"` to block external cleartext traffic. Android consequently blocked the app's own HTTP request to the local Xray metrics listener, so the native sampler returned no counter and the dashboard correctly displayed `—`.

## Fix

Version 4.4.52 adds an Android Network Security Config with a deny-by-default policy. Cleartext is permitted only for `localhost` and `127.0.0.1`, while external cleartext traffic remains blocked. The metrics client now uses `http://localhost:49227/debug/vars`. No fake, device-wide or synthetic traffic fallback was added.

## Validation

TypeScript check passed. Vitest passed with **92/92 tests**. Android Release build passed for version **4.4.52**, versionCode **180**. A regression test verifies the loopback-only policy and the Xray metrics URL.

After installing this APK, start the VPN and use any traffic. The dashboard should show a real sample after the first metrics poll instead of `—`. If it still remains `—`, open Activity and share the first warning beginning with `Session traffic counters are unavailable`; that would indicate a runtime/core metrics issue rather than Android cleartext blocking.
