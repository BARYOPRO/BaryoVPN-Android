# Lifecycle Fix — Historical Engineering Note

This note records a lifecycle hardening change that is now part of the public source history. The fix addressed startup and shutdown cleanup for the TUN interface, network callbacks, DNS overrides and native runtime when an exception occurs in `BaryoVpnService.kt`. `onRevoke` and `onDestroy` also retain fallback cleanup when the executor is closed, preventing `RejectedExecutionException` from causing a crash.

The original validation included TypeScript tests and a release-variant APK integrity check. Use the current source, tests and release artifacts rather than relying on the historical build details in this note.
