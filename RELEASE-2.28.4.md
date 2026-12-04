# BaryoVPN 2.28.4 · Transport Safety Guard

- Version: 2.28.4
- Android build: 256
- Release date: 2026-10-24

## Transport Safety Guard

- Added a real connection-local compatibility layer shared by every Xray config build path.
- Prevents Mux over gRPC, XHTTP and mKCP when enabled, because those transports already frame traffic.
- Converts UDP/Both video policy to TCP fallback when UDP is disabled.
- Disables direct-TCP Fragment on QUIC, mKCP, gRPC and XHTTP transports.
- Caps Maximum Web Turbo concurrency to 32 on constrained framed transports.
- Enabled by default, with a clear Settings switch.
- Saved user settings are never mutated; corrections affect only the generated session config.

## Validation

Prettier and TypeScript passed. Android clean release build and APK signature verification passed.
