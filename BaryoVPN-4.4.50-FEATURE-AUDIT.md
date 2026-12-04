# Baryo VPN 4.4.50 — Feature Audit

## Audit result

The application was statically scanned across the Expo routes, UI handlers, VPN provider, persistent store and Android native module. The reviewed controls are connected to real navigation, local persistence, profile operations, Android VPN operations, subscription refresh, diagnostics, backup/restore, QR scanning or runtime testing. No unused decorative action was removed.

| Area | Result | Action |
|---|---|---|
| Dashboard actions | Functional | Server test, backup, settings, activity, import and subscription routes are wired. |
| Server library | Functional | Refresh, ping, selection, bulk actions, default profile, editor, share and QR actions are wired. |
| Subscription management | Functional | Download, refresh, policies, scheduled refresh and restore snapshot use persisted state/native scheduling. |
| Smart controls | Functional | Recommendation, quota view, fallback editor, network profiles and safe share are connected. |
| Security controls | Functional | Kill switch, bypass warning, IPv6 block, DNS modes, TLS validation and per-app routing flow into next-connection settings. |
| Diagnostics | Functional | Saniyor and device compatibility execute local checks and expose real results. |
| Disabled controls | Intentional | Video Turbo Safe is a read-only always-on policy indicator, not a dead button; unavailable actions are disabled only when their required profile/source is missing. |
| Modal touch behavior | Protected | Inner modal cards stop propagation; outer backdrops close the modal. |

## 4.4.50 UI change

Added the **Fusion spectrum** accent theme. It combines green, blue, red, yellow, orange and brown in the theme preview while using a calm teal anchor for readable primary controls. Existing red, blue, orange, yellow and purple themes remain available and all existing features remain intact.

## Validation completed

- TypeScript check: passed.
- Unit tests: **9 files and 91 tests passed**.
- Android Release assembly: passed.
- APK version: **4.4.50**.
- Android version code: **178**.
- Non-fatal build note: Expo FileSystem emits a manifest metadata warning for a FileProvider replacement with no conflicting declaration; this does not change runtime behavior or permissions. Existing Kotlin/Gradle deprecation notices come from the current toolchain.
