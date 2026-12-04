# BaryoVPN 2.28.1 · Transport UI Refinement

- Version: 2.28.1
- Android build: 253
- Release date: 2026-10-24

## UI fixes

- Transport choice strips now use compact responsive cells with controlled wrapping instead of forcing long labels into a single row.
- Choice controls clip internal content safely and use smaller, consistent typography.
- Settings title, group header, accordion headings, row labels and descriptions were normalized to a tighter type scale.
- Settings rows and inner section bodies use reduced spacing so switches, labels and selectors do not push outside narrow screens.
- Ghost Mode card typography was reduced to match the rest of Settings.
- Transport behavior and stored settings were not changed; this release is a UI/layout refinement only.

## Validation

Prettier and TypeScript passed. Android clean release build and APK signature verification passed.
