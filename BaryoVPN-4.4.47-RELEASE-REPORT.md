# Baryo VPN 4.4.47 — Professional Profile Change Markers

## What changed

Subscription refresh/import results are now visible on the individual server cards, not only in a summary dialog.

- **NEW** (green): the profile endpoint did not exist in the previous snapshot, or the profile was newly imported.
- **UPDATED** (amber): the endpoint already existed, but the secure outbound changed, including credentials, transport, TLS/REALITY or routing data.
- No marker: the profile is an existing unchanged profile.

The comparison uses a stable fingerprint of canonicalized outbound data and never exposes credentials or keys. The marker is persisted locally and remains visible until the user opens/selects that card, then it is marked as seen. A compact legend is shown at the top of subscription tabs.

The logic covers subscription refreshes, scheduled subscription refreshes, single imports and batch imports. Existing profiles from older versions remain compatible; profiles that have not yet received a fingerprint are treated conservatively on their next refresh.

## Validation

| Check | Result |
|---|---|
| TypeScript check | Passed |
| Vitest | 9 files, 91 tests passed |
| Android Release build | Passed; 419 actionable tasks |
| Version | 4.4.47 / versionCode 175 |
| APK SHA-256 | `976e8a454c794d8c6c7596b0b38266fe1b06457912bad4f36d8f3be005b50c35` |
