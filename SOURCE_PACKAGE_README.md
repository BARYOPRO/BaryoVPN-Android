# Public Source Package Notes

This repository contains the safe BaryoVPN application source, generated Android project configuration, native module, bundled native integration, tests, build scripts and dependency lockfiles.

## Included
- TypeScript/React Native/Expo source
- Android project and Gradle wrapper
- Kotlin native VPN module and native integration
- `package.json`, `pnpm-lock.yaml`, tests and technical documentation
- Android toolchain and release-build guidance

## Intentionally excluded
`node_modules`, Android/Expo caches, build outputs, APKs, `local.properties`, keystores, credentials, environment secrets and private server/subscription data are not committed. Android SDK and NDK installations remain machine-specific; required versions are documented rather than copied into the repository.

## Build
Install the documented toolchain, configure a private signing environment, install dependencies, and run the checked-in release script. Never place signing material or private configuration in the public repository.
