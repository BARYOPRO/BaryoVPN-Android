# BaryoVPN 2.25.0 — Refresh Retention and Traffic Sampling

## Subscription refresh retention

A refresh response is not treated as authoritative deletion anymore. Providers can temporarily return partial lists because of rate limiting, CDN/cache inconsistencies, outages, or staged rollouts. Previously, profiles from the old source snapshot that were absent from the new payload were removed from the local profile list.

The new behavior keeps each supported local profile and its encrypted outbound payload when it is absent from one refresh response. The profile is marked `missing-from-latest` and the UI explains: `Kept locally · missing from the latest provider response`. When it appears again in a later response, the marker returns to `active`.

The refresh result now reports how many profiles were retained from a partial provider response. Parser skips remain visible with their existing per-entry reasons such as unsupported protocol, invalid URI, missing host, invalid port, or invalid JSON/YAML. No unsupported profile is fabricated; no supported profile is silently deleted because of a transient provider response.

## Traffic sampling

Native Xray traffic counters are now sampled every **1.5 seconds** (`1500 ms`) in both normal and Battery Saver modes. The UI status polling remains independent. Battery Saver continues to reduce network-recovery and health-check wakeups, but no longer makes the live traffic meter appear frozen for five seconds.

## Validation

TypeScript and Prettier checks passed. The Android release build was regenerated after the changes.
