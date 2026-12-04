# BaryoVPN 4.4.51 — Production Traffic Report

## Root cause

The previous implementation had a metrics path that could fall back to non-VPN/device-wide counters and did not provide a durable total counter. That could mix unrelated Android traffic into BaryoVPN and could make the UI appear to show traffic that was not attributable to the active Xray instance.

## Production source of truth

- Xray `metrics.listen` on `127.0.0.1:49227`.
- HTTP endpoint: `/debug/vars`.
- Exact inbound keys only:
  - `inbound>>>tun-in>>>traffic>>>downlink/uplink` in VPN mode.
  - `inbound>>>socks-in>>>traffic>>>downlink/uplink` and `inbound>>>http-in>>>traffic>>>downlink/uplink` in local proxy mode.
- The implementation does **not** recursively sum debug fields and does not sum inbound plus outbound copies, preventing double counting.
- Android `TrafficStats`, random increments, mocks, fixed values, synthetic timers and device-wide fallbacks are not used for BaryoVPN traffic.

## Counter and lifecycle behavior

- Download = Xray inbound downlink bytes; upload = Xray inbound uplink bytes.
- Speed is calculated from real counter deltas and `SystemClock.elapsedRealtime()`.
- Unchanged counter means zero speed.
- A lower counter is treated as an Xray restart/reset: the baseline is rebased and no negative delta or spike is emitted.
- New connection/reconnect creates a new session baseline.
- Session bytes reset per connection; persistent totals are stored in Android SharedPreferences and survive app/service restart.
- Sampling runs on the existing native worker scheduler, not the React Native main thread.

## Files changed

- `modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/XrayInterop.kt`
- `modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/VpnRuntime.kt`
- `modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt`
- `modules/baryo-vpn-native/src/BaryoVpnNative.types.ts`
- `modules/baryo-vpn-native/src/BaryoVpnNativeModule.ts`
- `modules/baryo-vpn-native/src/BaryoVpnNativeModule.web.ts`
- `lib/vpn/types.ts`
- `lib/vpn/VpnProvider.tsx`
- `app/(tabs)/index.tsx`
- `tests/native-vpn-lifecycle.test.ts`
- `app.config.ts` and `android/app/build.gradle` — version `4.4.51`, versionCode `179`

## Validation

- TypeScript check: passed.
- Vitest: **91/91 tests passed**.
- Kotlin Native compile: passed.
- Android Release APK build: passed.
- Static audit: no `TrafficStats`, no device-wide traffic fallback, and no synthetic traffic path remains.

## Required device acceptance test

A physical Android test is still required for end-to-end byte validation because the sandbox cannot establish a real device VPN session. On a device, verify: idle VPN stays near zero; a known-size download increases only downlink; upload increases only uplink; disconnect makes speed zero; reconnect produces no spike/double count; and traffic outside BaryoVPN is excluded.

## Limitation

Xray counters measure bytes at Xray's inbound boundary. They are real network/TUN/proxy bytes and may differ from application payload size because of protocol framing, TLS, TCP/IP, transport overhead and retransmission. The app intentionally reports those real Xray bytes instead of fabricating payload-equivalent values.
