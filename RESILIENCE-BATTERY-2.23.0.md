# BaryoVPN 2.23.0 — Resilience and Thermal Review

## What was changed

### Battery Saver / Cool Runtime

A user-visible `Battery Saver · Cool Runtime` setting was added and defaults to enabled for new and migrated settings. When enabled:

- Native Xray traffic metrics are sampled every 5 seconds instead of every 2 seconds.
- Network availability/recovery checks run every 10 seconds instead of every 5 seconds.
- Health checks start after 20 seconds and repeat every 30 seconds instead of 12/15 seconds.
- JS protected-quota enforcement wakes every 5 seconds instead of every 1.5 seconds.
- Quota deltas remain coalesced in memory and are flushed after 15 seconds, at 256 KiB, when the quota is reached, or when the app backgrounds.

Disabling Battery Saver restores the more responsive 2/5/12-15 second diagnostic cadence. It does not disable VPN protection, kill switch, DNS protection, quota enforcement or the tunnel.

### Iran Resilience Assist

The existing regional assist was clarified and exposed as `Iran Resilience Assist` in Settings. It keeps the reversible conservative profile: IPv4-first behavior, TCP-first media transport, conservative MTU, bounded recovery and automatic network-change handling. A direct action now opens the fallback-chain editor so multiple working profiles can be configured for failover.

The UI explicitly avoids promising guaranteed circumvention: no client can guarantee access when the selected server, route or upstream protocol is blocked. Multiple healthy profiles and compatible transports are required.

## Remaining thermal caveat

A VPN tunnel still performs encryption, packet forwarding and Xray processing while connected. Battery Saver reduces the app's diagnostic/wakeup overhead; it cannot remove the cost of active tunnel traffic. Physical-device profiling is still required to distinguish app overhead from traffic volume, weak signal, radio heat, or a problematic Xray profile.

If a phone remains hot while idle with Battery Saver enabled and no traffic, the next diagnostic step is a device-side profile of: Android VPN service CPU, libXray CPU, radio/network state and App Trigger status. The Sandbox cannot measure handset thermals.

## Validation

- TypeScript check: passed.
- Prettier check: passed.
- Native Kotlin compilation: passed.
- Release JS bundle generation: passed.
- Version: `2.23.0`, build `245`.
