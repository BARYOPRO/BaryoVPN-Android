# BaryoVPN 2.28.5 · Security Hardening Release

- Version: 2.28.5
- Android build: 257
- Release date: 2026-10-25

## Confirmed fixes

- Removed session-token prefixes, OAuth code/state, user objects and session URLs from JavaScript Logcat.
- Removed API URL, Authorization, Set-Cookie, response headers and arbitrary error-body logging.
- Added input validation for stored session tokens and basic user-info shape validation before use.
- Kept Android backup disabled, external cleartext disabled in release, and the native WebView inert with file/content access disabled and mixed content blocked.
- Added regression tests for Transport Safety Guard behavior and non-mutating fallbacks.
- Preserved supported profiles when a subscription provider returns a partial snapshot; they are marked missing-from-latest instead of silently deleted.
- Updated direct runtime dependencies and aligned all tRPC packages to the same release line.

## Dependency audit note

`pnpm audit` still reports transitive advisories in the Expo/CLI and server dependency graph. The automated audit fixer proposed 135 broad overrides, including incompatible major-version jumps, so those overrides were not blindly applied. Direct runtime packages were upgraded and the lockfile was regenerated; the remaining transitive findings require a separately tested Expo/framework upgrade rather than an unsafe override in a production APK.

## Verification

TypeScript, Prettier, the full Vitest suite, clean Android release build, APK metadata and APK signature verification are required before distribution.
