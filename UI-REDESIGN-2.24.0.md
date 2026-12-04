# BaryoVPN 2.24.0 — Modern UI Refresh

## Visual changes

- Replaced the flat bottom tab bar with a floating, rounded navigation surface.
- Added elevation/shadow, spacing and stronger label hierarchy to the tab bar.
- Added responsive chip wrapping in the dashboard hero so status badges do not collide on narrow devices.
- Added live `RESILIENT` chip when Iran Resilience Assist is enabled.
- Added live `COOL` chip when Battery Saver is enabled.
- Preserved native-driver animations and existing connection lifecycle behavior.
- Kept the dashboard's factual status model: chips reflect saved settings, not fabricated network claims.

## Validation

- TypeScript: passed.
- Prettier: passed.
- Clean Android release build: passed.
- Version: `2.24.0`, build `246`.

## Design direction

The refreshed UI uses a “network cockpit” direction: a calm surface, compact status signals, a single primary connection action, and a floating navigation layer. The next possible visual iteration can add a full design-token pass across Servers, Activity and Settings, but this release keeps the change focused and low-risk.
