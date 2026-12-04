# BaryoVPN 4.2.0 — Compatibility and Stability Audit

## Scope
The audit covered TypeScript/React Native flows, local storage, subscription parsing, Xray configuration, VPN lifecycle, Android recovery paths, scheduled workers, VPN permission handling, fallback chains, routing and existing tests. No application capability or executable source was intentionally removed.

## Corrections recorded
- Duplicate subscription creation is prevented during retry and concurrent requests.
- Scheduled refresh no longer relies on stale `profiles` or `selectedId` state.
- Editing a subscription reconfigures its WorkManager task.
- Explicit IPv6/Dual and UDP/Both choices are preserved under Adaptive Access; only automatic choices may become TCP-first and IPv4-first.
- Kill Switch takes precedence over the contradictory Allow Bypass combination.
- MTU values are kept consistent between JavaScript and native runtime configuration.

This is a historical engineering audit. Current behavior and release metadata are maintained in the repository source and current release notes.
