# BaryoVPN 2.28.8 · Stability Audit Release

- Version: 2.28.8
- Android build: 260
- Release type: stability and security audit build

## Audit result

- TypeScript strict check: passed.
- Vitest suite: 171 tests passed across 16 test files.
- Android release configuration: `allowBackup=false`, cleartext traffic disabled, explicit network security configuration, and release metadata synchronized.
- Sensitive client logging review: no token, cookie, Authorization header, OAuth code/state or subscription URL logging found in the audited client paths.
- Source packaging excludes `node_modules`, Android build outputs, Gradle caches, debug keystores, local environment files and generated logs.

## Dependency audit note

The package manager reports transitive advisories in Expo/CLI and server-side tooling. These are not bundled into the Android JavaScript release as runtime application code. Automatic blanket overrides were not kept because they upgraded the test toolchain across incompatible major versions and introduced peer conflicts. The lockfile remains on the tested, reproducible dependency set; targeted dependency upgrades should be made alongside the relevant Expo SDK upgrade and a full rebuild.

No source was published to the public GitHub repository. The public repository contains only release materials and APK assets.
