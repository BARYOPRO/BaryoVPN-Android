# Baryo VPN 4.4.46 — UI Organization & Release Text Update

## Changes

The subscription-link icon in the Servers header is now red (`#D92D20`) so it is visually distinct from the other three header actions. The empty-state subscription button remains unchanged for readability.

The About screen now identifies the current release as 4.4.46 / Build 174 and its release section describes the actual latest work: visible subscription refresh results, advanced manual MTU, cleaner Settings organization and the verified Android release package. Two new feature cards explain subscription change detection and manual MTU behavior.

Settings received a visual spacing pass. Setting groups now have consistent bottom separation, section headings use a tighter rhythm, and choice strips have breathing room below them. This keeps Network, Transport, System, Recovery, Presets, Saniyor and About blocks visually separated without changing setting behavior.

## Validation

| Check | Result |
|---|---|
| TypeScript check | Passed |
| Vitest | 9 files, 91 tests passed |
| Android Release build | Passed; 419 actionable tasks |
| APK package | `com.app.baryovpnandroid` |
| Version | 4.4.46 / versionCode 174 |
| APK SHA-256 | `1a02d60b55a4a51f152a9ef4a6199570e1a9f6e179111681f159860158c5c197` |

The remaining Gradle output consists of Expo/React Native dependency deprecation and manifest replacement warnings; the release build completed successfully.
