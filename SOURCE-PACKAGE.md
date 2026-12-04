# BaryoVPN Mobile Source Package

This archive is the complete mobile application source for the version shown in `app.config.ts` and `android/app/build.gradle`. It includes the React Native/Expo source, Android native module, Xray integration code, configuration files, plugins, tests, and project metadata.

Generated files are intentionally excluded: `node_modules`, Gradle caches, Android build output, desktop vendor binaries, and packaged installers. These are reproducible or separately delivered artifacts, not source code. Their removal makes the archive smaller without removing application functionality.

To install dependencies, run `npm install` or `pnpm install` in the project root. To validate, run `pnpm check` and `pnpm test`. To build Android, use the documented Android environment and run the release Gradle task.

The APK is delivered separately because it is a compiled artifact. The ZIP containing the APK is only for convenient Telegram transfer and is not a source archive.
