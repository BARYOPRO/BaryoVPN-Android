# Baryo VPN 4.4.49 — English UI, Purple Theme and Smoothness

## Changes

- Kept the user-facing UI in English, including the server change legend.
- Improved the Purple accent from `#7C3AED / #C4B5FD` to a richer, higher-contrast premium violet: `#6D28D9` in light mode and `#B99CFF` in dark mode.
- Updated the Settings copy to describe the Purple accent accurately.
- Memoized the global `useColors` palette so unchanged theme renders reuse the same object and avoid unnecessary descendant style recalculation.
- Preserved existing features and files; no functionality was removed.
- Kept the existing FlatList virtualization settings for smooth large server lists.
- Removed an ineffective overlay-permission removal declaration from the release manifest and made the build plugin stop injecting no-op removal declarations.

## Validation

- TypeScript check: passed
- Vitest: 9 files / 91 tests passed
- Android Release APK: built successfully
- Package: `com.app.baryovpnandroid`
- Version: `4.4.49`
- Version code: `177`
- APK SHA-256: `925868d1542a90f05c70ca7048cac5880a357a6b0764013cc911627309221305`

The build still emits one non-fatal warning from the Expo FileSystem dependency manifest (`tools:replace` on its single FileProvider declaration). It does not change runtime behavior or permissions and is external dependency metadata, not an application error. Kotlin/Gradle deprecation notices are also from the current Expo/RN toolchain.
