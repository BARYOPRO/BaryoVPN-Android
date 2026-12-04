# BaryoVPN 2.26.0 · Activity and Refresh Reliability

- Version: 2.26.0
- Android build: 249
- Release date: 2026-10-23

## Highlights

- Activity redesigned as a Diagnostics Center with live VPN state, active profile, download/upload rates, session totals, sample freshness and traffic source.
- Runtime events are sanitized, de-duplicated by event ID and sorted newest-first.
- Subscription refreshes retain supported local profiles when a provider returns a partial snapshot. Such profiles are marked `missing-from-latest` and are never silently deleted.
- Traffic counters are sampled by the native service every 1.5 seconds.
- About screen updated with the new release number and capabilities.
