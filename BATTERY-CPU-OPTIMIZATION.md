# BaryoVPN 2.22.0 — Battery and CPU Optimization

## Implemented

The foreground UI status poller now uses `AppState`: it refreshes every second only while the app is active and stops its timer when the app enters background. A refresh is performed immediately when the app returns to foreground.

Protected-profile usage accounting now coalesces traffic deltas in memory. Instead of reading and rewriting the complete profiles JSON every 1.5 seconds, it flushes when at least 256 KiB is pending, after 15 seconds, or immediately when a protected quota is about to be reached. A pending delta is also flushed when the app moves to background.

The native VPN traffic sampler now queries Xray metrics every 2 seconds instead of every second. The underlying-network watch changed from a 3-second cadence to 5 seconds. The opt-in App Trigger foreground-app poll changed from 1 second to 2 seconds.

## Preserved behavior

VPN service lifecycle, foreground service operation, AES/GCM secure storage, Android Keystore storage and protected quota enforcement remain enabled. The change reduces UI polling and storage write frequency; it does not disable the VPN, health recovery, kill-switch behavior or quota enforcement.

## Validation

- TypeScript check: passed.
- Prettier check: passed.
- Native Kotlin compilation: passed.
- Clean release APK build: passed.
- APK version: `2.22.0` / build `244`.
- Physical-device battery and thermal measurements were not available in the Sandbox, so the change is code-level and must be verified on a real handset with Android Battery Historian/Profiler or equivalent.

## Expected effect

The largest improvement is for protected profiles and large profile libraries: the app no longer rewrites the complete profile JSON on every 1.5-second enforcement tick. Background UI polling also stops, and native metrics/network checks run less frequently. Live foreground status remains responsive, while background work is reduced.
