# BaryoVPN 2.28.14

**Android version code:** 266  
**Xray-core:** v26.10.21 with the checked-in Outline prefix patch  
**Date:** 2026-10-30

## Changes

Quick Diagnostics has been rebuilt around a single virtualized Logs list. This removes nested horizontal/vertical scrolling and unstable percentage-height regions, adds an explicit loading state, and retries a temporary native log-read failure instead of leaving the screen empty. Compact two-line summaries and a taller safe-area-aware sheet make at least five recent updates visible on common phone screens before scrolling.

The Status view and log entries now use simpler language. Technical connection messages are summarized into clear next steps, long entries cannot push older updates off-screen, and filter choices and empty states explain what to do. Raw logs remain available only through the existing redacted Copy action.

The tested Xray-core v26.10.21 engine, `ssconf://` refresh behavior, Outline prefix support, and Outline-specific Mux compatibility fix are unchanged from 2.28.13.

## Verification

`pnpm check` passed and all 189 Vitest tests passed, including new checks for log-read retry ordering, plain-language summaries, initial list rendering, and safe-area behavior. The Android Release APK was built with Gradle. A physical-device interaction check remains recommended to confirm scrolling and safe-area behavior on the user's Android model.

The APK is signed with Gradle's debug certificate because no production keystore is configured. The private source ZIP includes `android/app/debug.keystore`, and its certificate fingerprint was verified against the APK so a trusted developer can build a compatible update without requiring an uninstall. Keep the ZIP private: the key can sign future updates for this app.
