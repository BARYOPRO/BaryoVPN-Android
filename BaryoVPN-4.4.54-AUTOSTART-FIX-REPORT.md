# BaryoVPN 4.4.54 — Auto Start and Network Handoff Fix

## Root causes

The initial VPN start path treated Android's `NET_CAPABILITY_VALIDATED` state and a Google HTTP probe as a hard requirement. On some Wi-Fi and mobile networks, Android can report a usable Internet path as unvalidated because of captive portals, carrier DNS behavior, regional filtering, or delayed validation. The app then incorrectly reported that no Wi-Fi/mobile Internet existed even when Xray could use the path.

A second problem was concurrency. Auto Start on Config Select could overlap with a dashboard Start action, another profile selection, or a still-running native start. That allowed multiple asynchronous config/permission/start pipelines to compete for the same service and made the interface appear stuck while the native service was processing conflicting requests.

## Fixes

Startup eligibility now requires an active underlying network with `NET_CAPABILITY_INTERNET` and, on newer Android versions, a non-suspended network. It no longer blocks initial startup on `VALIDATED` or the Google probe. Post-connect health checks still use the configured data-path probe and remain separate from start eligibility.

The TypeScript connection pipeline is now single-flight. A second Start request cannot create a competing native start while the first one is preparing. Selecting a different profile while connected or connecting performs a controlled handoff: the current operation is invalidated, Stop is queued first, and the new profile starts only after the previous operation is released. `statusRef` is also reset during Stop so stale `connecting` or `connected` state cannot drive another automatic action.

## Validation

TypeScript check passed. Vitest passed with **93/93 tests**. Kotlin Native compile passed. Android Release APK build passed for version **4.4.54**, versionCode **182**.

## Device acceptance checklist

Install this build, enable Auto Start on Config Select, and test separately on Wi-Fi and mobile data. Select a profile once and verify that it either starts or shows one stable error; switch profiles during connection and verify that the first run stops cleanly and only the selected profile starts; disable the network briefly and restore it; verify that the dashboard remains tappable and does not alternate between contradictory network messages.

This report does not claim that a physical Android device test was performed in the Sandbox. The fixes are based on the native lifecycle code, Android network capability behavior, deterministic tests, and a successful Release build.
