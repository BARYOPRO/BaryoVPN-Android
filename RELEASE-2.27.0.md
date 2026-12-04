# BaryoVPN 2.27.0 · Stability Release

- Version: 2.27.0
- Android build: 250
- Release date: 2026-10-24

## Root-cause fixes

The previous Anti-Lag path could preserve a connected-looking but unhealthy tunnel indefinitely because it skipped both automatic core recovery and DNS recovery. In this release Anti-Lag remains conservative, but bounded recovery is allowed when there is no active transfer. Active transfers still take priority and are never interrupted by an automatic restart.

Health recovery now requires three consecutive failed data-path checks instead of two. Cooldown, a shared recovery lock, active-transfer protection and a maximum recovery-attempt limit remain in place. Core-start failures also use the bounded reconnect path regardless of Anti-Lag mode.

## User-facing updates

The Settings description now matches the real behavior: Anti-Lag protects active traffic while allowing conservative repair during idle/unhealthy states. About is updated to version 2.27.0.

## Validation

TypeScript and Prettier passed. Android release build and APK signature verification passed. No claim of a mathematically bug-free network client is made; behavior is bounded and observable through Activity logs.
