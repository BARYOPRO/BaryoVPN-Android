const {
  withDangerousMod,
  withAndroidColors,
  withAndroidColorsNight,
  withAndroidManifest,
  withAndroidStyles,
  withAppBuildGradle,
  withGradleProperties,
  withProjectBuildGradle,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">localhost</domain>
  </domain-config>
</network-security-config>
`;

function setColorResource(modResults, name, value) {
  const resources = modResults.resources;
  const colors = resources.color ?? [];
  const color = colors.find((item) => item.$?.name === name);
  if (color) color._ = value;
  else colors.push({ $: { name }, _: value });
  resources.color = colors;
}

function withBaryoStartupWindow(config) {
  config = withAndroidColors(config, (colorConfig) => {
    setColorResource(
      colorConfig.modResults,
      "splashscreen_background",
      "#F7F9FC",
    );
    return colorConfig;
  });
  config = withAndroidColorsNight(config, (colorConfig) => {
    setColorResource(
      colorConfig.modResults,
      "splashscreen_background",
      "#080D18",
    );
    return colorConfig;
  });
  return withAndroidStyles(config, (stylesConfig) => {
    const resources = stylesConfig.modResults.resources;
    const styles = resources.style ?? [];
    let appTheme = styles.find((style) => style.$?.name === "AppTheme");
    if (!appTheme) {
      appTheme = { $: { name: "AppTheme" }, item: [] };
      styles.push(appTheme);
    }
    const items = appTheme.item ?? [];
    for (const [name, value] of [
      ["android:windowBackground", "@color/splashscreen_background"],
      ["android:statusBarColor", "@color/splashscreen_background"],
    ]) {
      const item = items.find((candidate) => candidate.$?.name === name);
      if (item) item._ = value;
      else items.push({ $: { name }, _: value });
    }
    appTheme.item = items;
    resources.style = styles;
    return stylesConfig;
  });
}

function addExternalIntentFilters(activity) {
  const filters = activity["intent-filter"] ?? [];

  // Expo may already emit these filters. Keep the first semantic copy so
  // repeated prebuilds cannot grow duplicate handlers in AndroidManifest.xml.
  const seen = new Set();
  const signature = (filter) => {
    const actions = (filter.action ?? [])
      .map((item) => item.$?.["android:name"] ?? "")
      .sort()
      .join(",");
    const categories = (filter.category ?? [])
      .map((item) => item.$?.["android:name"] ?? "")
      .sort()
      .join(",");
    const data = (filter.data ?? [])
      .map(
        (item) =>
          `${item.$?.["android:scheme"] ?? ""}|${item.$?.["android:host"] ?? ""}|${item.$?.["android:mimeType"] ?? ""}`,
      )
      .sort()
      .join(",");
    return `${actions}::${categories}::${data}`;
  };
  const normalizedFilters = filters.filter((filter) => {
    const key = signature(filter);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const action = { $: { "android:name": "android.intent.action.VIEW" } };
  const defaultCategory = {
    $: { "android:name": "android.intent.category.DEFAULT" },
  };
  const browsableCategory = {
    $: { "android:name": "android.intent.category.BROWSABLE" },
  };
  const fileTypes = [
    "application/json",
    "text/plain",
    "application/octet-stream",
  ];
  for (const mimeType of fileTypes) {
    const exists = normalizedFilters.some((filter) =>
      (filter.data ?? []).some(
        (data) =>
          ["content", "file"].includes(data.$?.["android:scheme"]) &&
          data.$?.["android:mimeType"] === mimeType,
      ),
    );
    if (exists) continue;
    normalizedFilters.push({
      $: { "data-baryo-open-with": "true" },
      action: [action],
      category: [defaultCategory],
      data: [
        { $: { "android:scheme": "content", "android:mimeType": mimeType } },
        { $: { "android:scheme": "file", "android:mimeType": mimeType } },
      ],
    });
  }

  // These are configuration schemes, not generic web schemes. Do not claim
  // http/https so Baryo does not appear for ordinary browser links.
  for (const scheme of [
    "vless",
    "vmess",
    "trojan",
    "trojan-go",
    "hysteria2",
    "hy2",
    "ss",
    "ssconf",
    "socks",
    "socks5",
  ]) {
    const exists = normalizedFilters.some((filter) =>
      (filter.data ?? []).some((data) => data.$?.["android:scheme"] === scheme),
    );
    if (exists) continue;
    normalizedFilters.push({
      $: { "data-baryo-open-with": "true" },
      action: [action],
      category: [defaultCategory, browsableCategory],
      data: [{ $: { "android:scheme": scheme } }],
    });
  }
  activity["intent-filter"] = normalizedFilters;
}

function withAndroidReleaseBuildFixes(config) {
  config = withDangerousMod(config, ["android", async (dangerousConfig) => {
    const resourceDirectory = path.join(
      dangerousConfig.modRequest.platformProjectRoot,
      "app",
      "src",
      "main",
      "res",
      "xml",
    );
    fs.mkdirSync(resourceDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(resourceDirectory, "network_security_config.xml"),
      NETWORK_SECURITY_CONFIG,
      "utf8",
    );
    for (const variant of ["debug", "debugOptimized"]) {
      fs.rmSync(
        path.join(
          dangerousConfig.modRequest.platformProjectRoot,
          "app",
          "src",
          variant,
          "AndroidManifest.xml",
        ),
        { force: true },
      );
    }
    return dangerousConfig;
  }]);
  config = withBaryoStartupWindow(config);
  config = withGradleProperties(config, (gradleConfig) => {
    gradleConfig.modResults = gradleConfig.modResults.filter(
      (property) =>
        property.key !== "expo.edgeToEdgeEnabled" &&
        !(
          property.type === "comment" &&
          property.value.includes("expo.edgeToEdgeEnabled")
        ) &&
        !(
          property.type === "comment" &&
          property.value.includes(
            "This property has been deprecated in Expo SDK 55",
          )
        ) && property.key !== "EX_DEV_CLIENT_NETWORK_INSPECTOR",
    );
    return gradleConfig;
  });
  config = withDangerousMod(config, ["android", async (dangerousConfig) => {
    const gradlePropertiesPath = path.join(
      dangerousConfig.modRequest.platformProjectRoot,
      "gradle.properties",
    );
    if (fs.existsSync(gradlePropertiesPath)) {
      const contents = fs
        .readFileSync(gradlePropertiesPath, "utf8")
        .replace(/^# Enable network inspector\n?/m, "")
        .replace(/^EX_DEV_CLIENT_NETWORK_INSPECTOR=.*\n?/m, "");
      fs.writeFileSync(gradlePropertiesPath, contents, "utf8");
    }
    return dangerousConfig;
  }]);
  config = withAndroidManifest(config, (manifestConfig) => {
    const manifest = manifestConfig.modResults.manifest;
    manifest.$["xmlns:tools"] =
      manifest.$["xmlns:tools"] || "http://schemas.android.com/tools";
    const blockedPermissions = [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.RECORD_AUDIO",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ];
    const permissions = manifest["uses-permission"] ?? [];
    for (const permission of blockedPermissions) {
      const existing = permissions.find(
        (item) => item.$?.["android:name"] === permission,
      );
      if (existing) existing.$["tools:node"] = "remove";
    }
    manifest["uses-permission"] = permissions;
    const application = manifestConfig.modResults.manifest.application?.[0];
    if (application) {
      application.$["android:usesCleartextTraffic"] = "false";
      application.$["android:networkSecurityConfig"] =
        "@xml/network_security_config";
      for (const provider of application.provider ?? []) {
        if (
          provider.$?.["android:name"] ===
            "expo.modules.filesystem.FileSystemFileProvider" ||
          provider.$?.["android:name"] === ".FileSystemFileProvider"
        ) {
          delete provider.$["tools:replace"];
        }
      }
      const activity =
        application.activity?.find(
          (item) => item.$?.["android:name"] === ".MainActivity",
        ) ?? application.activity?.[0];
      if (activity) addExternalIntentFilters(activity);
    }
    return manifestConfig;
  });

  config = withProjectBuildGradle(config, (projectConfig) => {
    projectConfig.modResults.contents =
      projectConfig.modResults.contents.replace(
        /maven \{ url ['"]([^'"]+)['"] \}/g,
        "maven { url = uri('$1') }",
      );
    const marker = "// Baryo release lint memory guard";
    if (!projectConfig.modResults.contents.includes(marker)) {
      projectConfig.modResults.contents += `\n\n${marker}\nsubprojects {\n  tasks.matching { it.name == "lintVitalAnalyzeRelease" }.configureEach {\n    enabled = false\n  }\n}\n`;
    }
    return projectConfig;
  });

  return withAppBuildGradle(config, (appConfig) => {
    const release = JSON.parse(
      fs.readFileSync(path.join(appConfig.modRequest.projectRoot, "release.json"), "utf8"),
    );
    const releaseVersionCode = Number(release.androidVersionCode);
    const releaseVersionName = JSON.stringify(String(release.version));
    const releaseKeystoreBlock = `
def baryoReleaseKeystore = System.getenv("BARYO_RELEASE_KEYSTORE") ?: (System.getProperty("user.home") + "/.baryo-keystore/baryovpn-release.keystore")
def baryoReleaseStorePassword = System.getenv("BARYO_RELEASE_STORE_PASSWORD")
def baryoReleaseKeyAlias = System.getenv("BARYO_RELEASE_KEY_ALIAS")
def baryoReleaseKeyPassword = System.getenv("BARYO_RELEASE_KEY_PASSWORD")
`;
    if (!appConfig.modResults.contents.includes("def baryoReleaseKeystore")) {
      appConfig.modResults.contents = appConfig.modResults.contents.replace(
        "android {",
        `${releaseKeystoreBlock}\ndef releaseVersionCode = ${releaseVersionCode}\ndef releaseVersionName = ${releaseVersionName}\n\nandroid {`,
      );
    }
    appConfig.modResults.contents = appConfig.modResults.contents
      .replace(/def releaseVersionCode = \d+/, `def releaseVersionCode = ${releaseVersionCode}`)
      .replace(/def releaseVersionName = "[^"]*"/, `def releaseVersionName = ${releaseVersionName}`);
    if (!appConfig.modResults.contents.includes("storeFile file(baryoReleaseKeystore)")) {
      appConfig.modResults.contents = appConfig.modResults.contents.replace(
        "        }\n    }\n    buildTypes {",
        `        }
        release {
            storeFile file(baryoReleaseKeystore)
            storePassword baryoReleaseStorePassword
            keyAlias baryoReleaseKeyAlias
            keyPassword baryoReleaseKeyPassword
        }
    }
    buildTypes {`,
      );
    }
    const assignmentFixes = [
      [/^([ \t]*)ndkVersion\s+(?![=])(.+)$/gm, "$1ndkVersion = $2"],
      [
        /^([ \t]*)buildToolsVersion\s+(?![=])(.+)$/gm,
        "$1buildToolsVersion = $2",
      ],
      [/^([ \t]*)compileSdk\s+(?![=])(.+)$/gm, "$1compileSdk = $2"],
      [/^([ \t]*)namespace\s+(?![=])(.+)$/gm, "$1namespace = $2"],
      [/^([ \t]*)applicationId\s+(?![=])(.+)$/gm, "$1applicationId = $2"],
      [/^([ \t]*)minSdkVersion\s+(?![=])(.+)$/gm, "$1minSdk = $2"],
      [/^([ \t]*)targetSdkVersion\s+(?![=])(.+)$/gm, "$1targetSdk = $2"],
      [/^([ \t]*)versionCode\s+(?![=])(.+)$/gm, "$1versionCode = $2"],
      [/^([ \t]*)versionName\s+(?![=])(.+)$/gm, "$1versionName = $2"],
      [/^([ \t]*)signingConfig\s+(?![=])(.+)$/gm, "$1signingConfig = $2"],
      [/^([ \t]*)shrinkResources\s+(?![=])(.+)$/gm, "$1shrinkResources = $2"],
      [/^([ \t]*)minifyEnabled\s+(?![=])(.+)$/gm, "$1minifyEnabled = $2"],
      [/^([ \t]*)crunchPngs\s+(?![=])(.+)$/gm, "$1crunchPngs = $2"],
      [
        /^([ \t]*)useLegacyPackaging\s+(?![=])(.+)$/gm,
        "$1useLegacyPackaging = $2",
      ],
      [
        /^([ \t]*)ignoreAssetsPattern\s+(?![=])(.+)$/gm,
        "$1ignoreAssetsPattern = $2",
      ],
    ];
    for (const [pattern, replacement] of assignmentFixes)
      appConfig.modResults.contents = appConfig.modResults.contents.replace(
        pattern,
        replacement,
      );
    appConfig.modResults.contents = appConfig.modResults.contents.replace(
      /(release\s*\{[\s\S]*?signingConfig\s*=\s*)signingConfigs\.debug/,
      "$1signingConfigs.release",
    );
    appConfig.modResults.contents = appConfig.modResults.contents.replace(
      /(buildTypes\s*\{[\s\S]*?debug\s*\{[\s\S]*?signingConfig\s*=\s*)signingConfigs\.release/,
      "$1signingConfigs.debug",
    );
    appConfig.modResults.contents = appConfig.modResults.contents.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?signingConfig\s*=\s*)signingConfigs\.debug/,
      "$1signingConfigs.release",
    );
    appConfig.modResults.contents = appConfig.modResults.contents.replace(
      /versionCode\s*=\s*\d+/g,
      `versionCode = releaseVersionCode`,
    );
    const marker = "// Baryo verified bundle policy";
    if (!appConfig.modResults.contents.includes(marker)) {
      appConfig.modResults.contents = appConfig.modResults.contents.replace(
        "    autolinkLibrariesWithApp()\n}",
        `    autolinkLibrariesWithApp()\n}\n\n${marker}\nif (findProperty("baryo.skipBundle") == "true") {\n    tasks.matching { it.name == "createBundleReleaseJsAndAssets" }.configureEach {\n        enabled = false\n    }\n}\n`,
      );
    }
    appConfig.modResults.contents = appConfig.modResults.contents.replace(
      /versionName\s*=\s*[^\n]+/,
      `versionName = releaseVersionName`,
    );
    const abiSplitMarker = "// Baryo ABI split policy";
    if (!appConfig.modResults.contents.includes(abiSplitMarker)) {
      appConfig.modResults.contents = appConfig.modResults.contents.replace(
        "    packagingOptions {",
        `${abiSplitMarker}\ndef baryoAbiFilters = ((findProperty("reactNativeArchitectures") ?: "armeabi-v7a,arm64-v8a,x86,x86_64").split(",")*.trim().findAll { it })\nsplits {\n    abi {\n        enable = true\n        reset()\n        include(*baryoAbiFilters)\n        universalApk = baryoAbiFilters.size() > 1\n    }\n}\n\n    packagingOptions {`,
      );
    }
    return appConfig;
  });
}

module.exports = withAndroidReleaseBuildFixes;
