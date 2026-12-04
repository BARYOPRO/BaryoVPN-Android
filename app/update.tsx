import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";
import { selectAbiAsset } from "@/lib/update-abi";
import { mergeSettings } from "@/lib/update-settings-merge";

const CURRENT_VERSION = Constants.expoConfig?.version ?? "0.0.0";
const CURRENT_BUILD = Constants.expoConfig?.android?.versionCode ?? 0;
const RELEASES_API =
  "https://api.github.com/repos/BARYOPRO/BaryoVPN-Android/releases";
const SETTINGS_KEY = "baryo.update.settings.v1";
const PENDING_APK_KEY = "baryo.update.pending-apk.v1";
const APK_DIR = `${FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? ""}baryo-updates/`;

type CheckInterval = "5m" | "6h" | "12h" | "24h" | "weekly";
type UpdateStage =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "installed"
  | "error";

type ReleaseAsset = {
  name: string;
  url?: string;
  browser_download_url: string;
  size: number;
  digest?: string | null;
};

type ReleaseInfo = {
  tag_name: string;
  name: string;
  body: string;
  published_at: string;
  assets: ReleaseAsset[];
  draft?: boolean;
  prerelease?: boolean;
};

type UpdateSettings = {
  autoUpdate: boolean;
  checkTime: string;
  interval: CheckInterval;
  wifiOnly: boolean;
  chargingOnly: boolean;
  lastChecked: number | null;
  lastSuccessfulUpdate: number | null;
  lastNotifiedTag?: string | null;
};

const DEFAULT_SETTINGS: UpdateSettings = {
  autoUpdate: false,
  checkTime: "09:00",
  interval: "24h",
  wifiOnly: true,
  chargingOnly: false,
  lastChecked: null,
  lastSuccessfulUpdate: null,
  lastNotifiedTag: null,
};

function formatDate(value: number | string | null | undefined) {
  if (!value) return "Not checked yet";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(typeof value === "number" ? value : value));
}

function formatBytes(bytes: number) {
  if (!bytes) return "Unknown size";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeDigest(value: string | null | undefined) {
  return (
    value
      ?.replace(/^sha256:/i, "")
      .trim()
      .toLowerCase() || null
  );
}

function assertTrustedReleaseUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    !["github.com", "api.github.com"].includes(url.hostname)
  ) {
    throw new Error("The release asset URL is not a trusted GitHub HTTPS URL.");
  }
}

function intervalLabel(interval: CheckInterval) {
  return {
    "5m": "Every 5 minutes",
    "6h": "Every 6 hours",
    "12h": "Every 12 hours",
    "24h": "Every 24 hours",
    weekly: "Weekly",
  }[interval];
}

function versionNumber(value: string) {
  const match = value.trim().match(/v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  return match
    ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
    : [0, 0, 0];
}

function compareVersions(left: string, right: string) {
  const incoming = versionNumber(left);
  const current = versionNumber(right);
  for (let i = 0; i < 3; i += 1) {
    if (incoming[i] !== current[i]) return incoming[i] - current[i];
  }
  return 0;
}

function releaseBuild(info: ReleaseInfo) {
  const sources = [
    info.name,
    info.body,
    ...info.assets.map((asset) => asset.name),
  ];
  for (const source of sources) {
    const match = source.match(/\bBuild\s*(\d+)\b/i);
    if (match) return Number(match[1]);
  }
  return 0;
}

function selectNewestStableRelease(releases: ReleaseInfo[]) {
  return releases
    .filter(
      (item) =>
        !item.draft &&
        !item.prerelease &&
        /^v?\d+\.\d+\.\d+/.test(item.tag_name),
    )
    .sort((left, right) => {
      const versionOrder = compareVersions(right.tag_name, left.tag_name);
      return versionOrder || releaseBuild(right) - releaseBuild(left);
    })[0];
}

function isNewer(info: ReleaseInfo) {
  const versionOrder = compareVersions(info.tag_name, CURRENT_VERSION);
  if (versionOrder !== 0) return versionOrder > 0;
  return releaseBuild(info) > CURRENT_BUILD;
}

type InstalledApkInfo = {
  apkAbis: string[];
  deviceAbis: string[];
  device64Abis?: string[];
  apkSizeBytes: number;
};

function abiLabel(info: InstalledApkInfo | null) {
  if (Platform.OS !== "android") return "Android release required";
  if (!info) return "Detecting installed APK…";
  if (info.apkAbis.length === 0) return "ABI metadata unavailable";
  return info.apkAbis.length === 1
    ? info.apkAbis[0]
    : `Universal · ${info.apkAbis.join(", ")}`;
}

function StatusBadge({ stage }: { stage: UpdateStage }) {
  const colors = useColors();
  const content: Record<
    UpdateStage,
    { label: string; icon: keyof typeof MaterialIcons.glyphMap; color: string }
  > = {
    idle: { label: "Ready", icon: "verified", color: colors.muted },
    checking: { label: "Checking", icon: "sync", color: colors.primary },
    available: {
      label: "Update available",
      icon: "system-update",
      color: colors.error,
    },
    downloading: {
      label: "Downloading",
      icon: "download",
      color: colors.primary,
    },
    downloaded: {
      label: "Ready to install",
      icon: "download-done",
      color: colors.success,
    },
    installing: {
      label: "Installing",
      icon: "install-mobile",
      color: colors.warning,
    },
    installed: {
      label: "Installer opened",
      icon: "open-in-new",
      color: colors.warning,
    },
    error: {
      label: "Action needed",
      icon: "error-outline",
      color: colors.error,
    },
  };
  const item = content[stage];
  return (
    <View style={[styles.statusBadge, { backgroundColor: `${item.color}16` }]}>
      <MaterialIcons name={item.icon} size={16} color={item.color} />
      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        style={[styles.statusBadgeText, { color: item.color }]}
      >
        {item.label}
      </Text>
    </View>
  );
}

function SettingRow({
  icon,
  title,
  description,
  value,
  onValueChange,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  title: string;
  description: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.settingRow, { borderBottomColor: colors.border }]}>
      <View
        style={[styles.settingIcon, { backgroundColor: `${colors.primary}14` }]}
      >
        <MaterialIcons name={icon} size={19} color={colors.primary} />
      </View>
      <View style={styles.settingCopy}>
        <Text style={[styles.settingTitle, { color: colors.foreground }]}>
          {title}
        </Text>
        <Text style={[styles.settingDescription, { color: colors.muted }]}>
          {description}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: `${colors.primary}80` }}
        thumbColor={value ? colors.primary : colors.surface}
      />
    </View>
  );
}

export default function UpdateScreen() {
  const colors = useColors();
  const [settings, setSettings] = useState<UpdateSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<UpdateSettings>(DEFAULT_SETTINGS);
  const settingsLoadedRef = useRef(false);
  const pendingSettingsRef = useRef<Partial<UpdateSettings>[]>([]);
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [stage, setStage] = useState<UpdateStage>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [selectedAsset, setSelectedAsset] = useState<ReleaseAsset | null>(null);
  const [downloadedUri, setDownloadedUri] = useState<string | null>(null);
  const awaitingInstallPermissionRef = useRef(false);
  const resumedInstallRetryRef = useRef(false);
  const [installedApkInfo, setInstalledApkInfo] =
    useState<InstalledApkInfo | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    void BaryoVpnNative.getInstalledApkInfoAsync()
      .then(setInstalledApkInfo)
      .catch(() => setInstalledApkInfo(null));
  }, []);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(PENDING_APK_KEY).then((uri) => {
      if (active && uri) setDownloadedUri(uri);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(SETTINGS_KEY)
      .then((raw) => {
        let persisted: unknown = null;
        if (raw) {
          try {
            persisted = JSON.parse(raw);
          } catch {
            // Ignore corrupt optional preference data and keep safe defaults.
          }
        }
        const merged = mergeSettings(
          DEFAULT_SETTINGS,
          persisted,
          pendingSettingsRef.current,
        );
        settingsRef.current = merged;
        settingsLoadedRef.current = true;
        pendingSettingsRef.current = [];
        if (active) setSettings(merged);
        return AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
      })
      .catch(() => {
        settingsLoadedRef.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  const saveSettings = useCallback((patch: Partial<UpdateSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    if (!settingsLoadedRef.current) {
      pendingSettingsRef.current.push(patch);
    } else {
      void AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    }
    setSettings(next);
  }, []);

  const chooseAsset = useCallback(
    (info: ReleaseInfo, deviceInfo: InstalledApkInfo | null) => {
      return selectAbiAsset(info.assets, deviceInfo);
    },
    [],
  );

  const checkForUpdates = useCallback(async () => {
    setStage("checking");
    setError("");
    try {
      const response = await fetch(`${RELEASES_API}?t=${Date.now()}`, {
        cache: "no-store",
        headers: {
          Accept: "application/vnd.github+json",
          "Cache-Control": "no-cache",
        },
      });
      if (!response.ok)
        throw new Error(`Release service returned ${response.status}.`);
      const releases = (await response.json()) as ReleaseInfo[];
      const info = selectNewestStableRelease(releases);
      if (!info)
        throw new Error("No stable BaryoVPN release is available yet.");
      setRelease(info);
      const currentApkInfo =
        Platform.OS === "android"
          ? await BaryoVpnNative.getInstalledApkInfoAsync()
          : installedApkInfo;
      setInstalledApkInfo(currentApkInfo);
      const asset = chooseAsset(info, currentApkInfo);
      if (!asset) {
        throw new Error(
          "BaryoVPN could not find an APK matching this device's native ABI. The update was stopped safely; no lower-ABI APK was selected.",
        );
      }
      setSelectedAsset(asset);
      const newer = isNewer(info);
      saveSettings({ lastChecked: Date.now() });
      setStage(newer && asset ? "available" : "idle");
      if (
        newer &&
        asset &&
        info.tag_name !== settingsRef.current.lastNotifiedTag
      ) {
        void BaryoVpnNative.showUpdateNotificationAsync(
          info.tag_name,
          `${info.name || info.tag_name} is ready to review · ${formatBytes(asset.size)} APK`,
        )
          .then((result) => {
            if (result.posted) {
              saveSettings({ lastNotifiedTag: info.tag_name });
            } else if (result.notificationsPermissionRequired) {
              setError(
                "Allow BaryoVPN notifications to receive future release alerts, then check again.",
              );
            }
          })
          .catch(() => undefined);
      }
      if (!newer) setError("You already have the latest version.");
    } catch (reason) {
      setStage("error");
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not check for updates.",
      );
    }
  }, [chooseAsset, installedApkInfo, saveSettings]);

  const downloadUpdate = useCallback(() => {
    if (!selectedAsset) return;
    Alert.alert(
      "Download update?",
      `${release?.tag_name ?? "New release"} · ${formatBytes(selectedAsset.size)}\n\nDownload starts only after your confirmation.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Download",
          onPress: () => {
            void (async () => {
              try {
                assertTrustedReleaseUrl(selectedAsset.browser_download_url);
                const expectedDigest = normalizeDigest(selectedAsset.digest);
                if (!expectedDigest) {
                  throw new Error(
                    "This release asset has no SHA-256 digest and cannot be verified safely.",
                  );
                }
                setStage("downloading");
                setProgress(0);
                setError("");
                await FileSystem.makeDirectoryAsync(APK_DIR, {
                  intermediates: true,
                });
                const target = `${APK_DIR}${selectedAsset.name}`;
                let verifiedUri: string | null = null;
                let lastDownloadError: Error | null = null;
                for (let attempt = 1; attempt <= 3; attempt += 1) {
                  try {
                    await FileSystem.deleteAsync(target, { idempotent: true });
                    const assetEndpoint =
                      selectedAsset.url ?? selectedAsset.browser_download_url;
                    assertTrustedReleaseUrl(assetEndpoint);
                    const downloadUrl = `${assetEndpoint}${assetEndpoint.includes("?") ? "&" : "?"}baryo_attempt=${attempt}&t=${Date.now()}`;
                    const resumable = FileSystem.createDownloadResumable(
                      downloadUrl,
                      target,
                      {
                        headers: {
                          Accept: selectedAsset.url
                            ? "application/octet-stream"
                            : "application/vnd.android.package-archive",
                        },
                        md5: false,
                      },
                      (downloadProgress) => {
                        if (downloadProgress.totalBytesExpectedToWrite > 0) {
                          setProgress(
                            downloadProgress.totalBytesWritten /
                              downloadProgress.totalBytesExpectedToWrite,
                          );
                        }
                      },
                    );
                    const result = await resumable.downloadAsync();
                    if (!result?.uri)
                      throw new Error("Download completed without a file.");
                    const downloadedInfo = await FileSystem.getInfoAsync(
                      result.uri,
                    );
                    if (
                      !downloadedInfo.exists ||
                      downloadedInfo.size !== selectedAsset.size
                    ) {
                      await FileSystem.deleteAsync(result.uri, {
                        idempotent: true,
                      });
                      throw new Error("The downloaded APK was incomplete.");
                    }
                    const actualDigest = await BaryoVpnNative.sha256FileAsync(
                      result.uri,
                    );
                    if (actualDigest.toLowerCase() !== expectedDigest) {
                      await FileSystem.deleteAsync(result.uri, {
                        idempotent: true,
                      });
                      throw new Error("Downloaded APK verification mismatch.");
                    }
                    verifiedUri = result.uri;
                    break;
                  } catch (reason) {
                    lastDownloadError =
                      reason instanceof Error
                        ? reason
                        : new Error("Download failed.");
                    if (attempt < 3)
                      await new Promise((resolve) =>
                        setTimeout(resolve, attempt * 1200),
                      );
                  }
                }
                if (!verifiedUri) {
                  throw new Error(
                    `${lastDownloadError?.message ?? "Download failed."} Please try again on a stable connection.`,
                  );
                }
                setDownloadedUri(verifiedUri);
                // Keep the verified file while Android's permission screen is open;
                // enabling the permission must never force a second download.
                void AsyncStorage.setItem(PENDING_APK_KEY, verifiedUri);
                setProgress(1);
                setStage("downloaded");
              } catch (reason) {
                setStage("error");
                setError(
                  reason instanceof Error ? reason.message : "Download failed.",
                );
              }
            })();
          },
        },
      ],
    );
  }, [release?.tag_name, selectedAsset]);

  const openInstaller = useCallback(async (apkUri: string) => {
    try {
      setStage("installing");
      setError("");
      if (Platform.OS !== "android") {
        throw new Error("APK installation is available only on Android.");
      }
      const fileInfo = await FileSystem.getInfoAsync(apkUri);
      if (!fileInfo.exists || !(fileInfo.size && fileInfo.size > 0)) {
        throw new Error(
          "The downloaded APK is missing or empty. Download it again.",
        );
      }
      const contentUri = await FileSystem.getContentUriAsync(apkUri);
      const handoff = await BaryoVpnNative.openApkInstallerAsync(contentUri);
      if (handoff?.requiresUnknownSources) {
        // Settings is now open. Keep the URI and retry when the app resumes.
        awaitingInstallPermissionRef.current = true;
        setStage("downloaded");
        setError(
          "Enable permission to install unknown apps for BaryoVPN. The installer will continue automatically when you return.",
        );
        return;
      }
      if (!handoff?.accepted) {
        throw new Error("Android blocked APK installation.");
      }
      awaitingInstallPermissionRef.current = false;
      // This only means Android's installer was opened; Android owns the final result.
      setStage("installed");
      setError(
        "Android installer opened. Confirm the update in the system dialog.",
      );
    } catch (reason) {
      setStage("error");
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not open Android installer.",
      );
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (
        nextState === "active" &&
        awaitingInstallPermissionRef.current &&
        !resumedInstallRetryRef.current &&
        downloadedUri
      ) {
        // Give Android Settings a moment to commit the permission.
        resumedInstallRetryRef.current = true;
        setTimeout(() => {
          if (awaitingInstallPermissionRef.current) {
            void openInstaller(downloadedUri);
          }
        }, 500);
      }
    });
    return () => subscription.remove();
  }, [downloadedUri, openInstaller]);

  const installUpdate = useCallback(() => {
    if (!downloadedUri) return;
    // A manual retry is allowed after an automatic resume attempt did not find
    // the permission enabled, without creating an automatic Settings loop.
    resumedInstallRetryRef.current = false;
    Alert.alert(
      "Install update?",
      "Android will open its package installer. Nothing is installed without your confirmation in the Android installer.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Open installer",
          onPress: () => {
            void openInstaller(downloadedUri);
          },
        },
      ],
    );
  }, [downloadedUri, openInstaller]);

  const releaseNotes = useMemo(() => {
    if (!release?.body?.trim()) return "No release notes were provided.";
    return release.body.trim();
  }, [release?.body]);

  const progressPercent = Math.round(progress * 100);
  const isBusy =
    stage === "checking" || stage === "downloading" || stage === "installing";
  const processIndex =
    stage === "checking"
      ? 1
      : stage === "available"
        ? 2
        : stage === "downloading"
          ? 3
          : stage === "downloaded" ||
              stage === "installing" ||
              stage === "installed"
            ? 4
            : 0;

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          accessibilityLabel="Back to settings"
        >
          <MaterialIcons name="arrow-back" size={20} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>
            Settings
          </Text>
        </Pressable>

        <View style={[styles.heroPanel, { backgroundColor: colors.primary }]}>
          <View style={styles.heroGlowOne} />
          <View style={styles.heroGlowTwo} />
          <View style={styles.heroPanelTop}>
            <View style={styles.heroPanelCopy}>
              <Text style={styles.heroKicker}>BARYOVPN CARE CENTER</Text>
              <Text style={styles.heroTitle}>Keep your VPN current.</Text>
              <Text style={styles.heroSubtitle}>
                Check, verify and install safely — always on your terms.
              </Text>
            </View>
            <View style={styles.heroLogoTile}>
              <Image
                source={require("../assets/images/baryovpn-logo.png")}
                style={styles.heroLogo}
                resizeMode="contain"
                accessibilityLabel="BaryoVPN logo"
              />
            </View>
          </View>
          <View style={styles.heroVersionRow}>
            <View style={styles.heroVersionPill}>
              <MaterialIcons name="smartphone" size={15} color="#fff" />
              <Text style={styles.heroVersionText}>
                v{CURRENT_VERSION} · Build {CURRENT_BUILD}
              </Text>
            </View>
            <StatusBadge stage={stage} />
          </View>
          <View style={styles.heroStatsRow}>
            <View style={styles.heroStat}>
              <Text style={styles.heroStatLabel}>DEVICE ABI</Text>
              <Text style={styles.heroStatValue} numberOfLines={1}>
                {abiLabel(installedApkInfo)}
              </Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatLabel}>PACKAGE SIZE</Text>
              <Text style={styles.heroStatValue}>
                {formatBytes(installedApkInfo?.apkSizeBytes ?? 0)}
              </Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatLabel}>Last checked</Text>
              <Text style={styles.heroStatValue} numberOfLines={1}>
                {settings.lastChecked
                  ? formatDate(settings.lastChecked)
                  : "Not yet"}
              </Text>
            </View>
          </View>
          <Text style={styles.heroLastSuccess}>
            Last successful update: {formatDate(settings.lastSuccessfulUpdate)}
          </Text>
        </View>

        <View
          style={[
            styles.processCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.processHeader}>
            <View>
              <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>
                UPDATE FLOW
              </Text>
              <Text style={[styles.processTitle, { color: colors.foreground }]}>
                One clear path to a safer update
              </Text>
            </View>
            <MaterialIcons name="route" size={24} color={colors.primary} />
          </View>
          <View style={styles.processRail}>
            {[
              { icon: "search", label: "Check" },
              { icon: "fact-check", label: "Review" },
              { icon: "download", label: "Download" },
              { icon: "install-mobile", label: "Install" },
            ].map((item, index) => {
              const active = processIndex >= index + 1;
              return (
                <View key={item.label} style={styles.processStep}>
                  <View
                    style={[
                      styles.processNode,
                      {
                        backgroundColor: active
                          ? colors.primary
                          : `${colors.primary}12`,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <MaterialIcons
                      name={item.icon as keyof typeof MaterialIcons.glyphMap}
                      size={16}
                      color={active ? "#fff" : colors.muted}
                    />
                  </View>
                  <Text
                    style={[
                      styles.processLabel,
                      { color: active ? colors.primary : colors.muted },
                    ]}
                  >
                    {item.label}
                  </Text>
                  {index < 3 ? (
                    <View
                      style={[
                        styles.processConnector,
                        {
                          backgroundColor:
                            processIndex > index + 1
                              ? colors.primary
                              : colors.border,
                        },
                      ]}
                    />
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>

        <View
          style={[
            styles.checkCard,
            {
              backgroundColor: `${colors.primary}0A`,
              borderColor: `${colors.primary}30`,
            },
          ]}
        >
          <View style={styles.checkIcon}>
            <MaterialIcons
              name={stage === "checking" ? "sync" : "radar"}
              size={25}
              color={colors.primary}
            />
          </View>
          <View style={styles.checkCopy}>
            <Text style={[styles.checkTitle, { color: colors.foreground }]}>
              Is there a newer BaryoVPN?
            </Text>
            <Text style={[styles.checkDescription, { color: colors.muted }]}>
              Checking is safe. Nothing downloads or installs until you approve
              it.
            </Text>
          </View>
          <Pressable
            onPress={() => void checkForUpdates()}
            disabled={isBusy}
            style={({ pressed }) => [
              styles.checkButton,
              {
                backgroundColor: colors.primary,
                opacity: isBusy ? 0.6 : pressed ? 0.8 : 1,
              },
            ]}
          >
            {stage === "checking" ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <MaterialIcons name="refresh" size={18} color="#fff" />
            )}
            <Text style={styles.checkButtonText}>
              {stage === "checking" ? "Checking" : "Check"}
            </Text>
          </Pressable>
        </View>

        {error ? (
          <View
            style={[
              styles.feedbackCard,
              {
                backgroundColor: `${colors.error}0D`,
                borderColor: `${colors.error}40`,
              },
            ]}
          >
            <View
              style={[
                styles.feedbackIcon,
                { backgroundColor: `${colors.error}18` },
              ]}
            >
              <MaterialIcons
                name={stage === "idle" ? "info-outline" : "error-outline"}
                size={21}
                color={colors.error}
              />
            </View>
            <View style={styles.feedbackCopy}>
              <Text style={[styles.feedbackTitle, { color: colors.error }]}>
                {stage === "idle"
                  ? "You're up to date"
                  : "Update needs attention"}
              </Text>
              <Text style={[styles.feedbackText, { color: colors.foreground }]}>
                {error}
              </Text>
              <Pressable onPress={() => void checkForUpdates()}>
                <Text style={[styles.retryText, { color: colors.primary }]}>
                  Check again
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {release && isNewer(release) ? (
          <View
            style={[
              styles.availableCard,
              {
                backgroundColor: colors.surface,
                borderColor: `${colors.warning}55`,
              },
            ]}
          >
            <View
              style={[
                styles.availableMark,
                { backgroundColor: colors.warning },
              ]}
            >
              <MaterialIcons name="system-update" size={23} color="#fff" />
            </View>
            <View style={styles.availableCopy}>
              <View style={styles.availableTitleRow}>
                <Text
                  style={[styles.availableTitle, { color: colors.foreground }]}
                >
                  New version ready
                </Text>
                <Text
                  style={[
                    styles.availableTag,
                    {
                      color: colors.warning,
                      backgroundColor: `${colors.warning}18`,
                    },
                  ]}
                >
                  {release.tag_name}
                </Text>
              </View>
              <Text style={[styles.availableText, { color: colors.muted }]}>
                Build {releaseBuild(release)} is available for your device.
              </Text>
            </View>
          </View>
        ) : null}

        <View
          style={[
            styles.releaseCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.releaseCardHeader}>
            <View
              style={[
                styles.releaseIcon,
                { backgroundColor: `${colors.primary}14` },
              ]}
            >
              <MaterialIcons
                name="inventory-2"
                size={22}
                color={colors.primary}
              />
            </View>
            <View style={styles.releaseHeaderCopy}>
              <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>
                RELEASE CENTER
              </Text>
              <Text style={[styles.releaseTitle, { color: colors.foreground }]}>
                {release?.tag_name ?? "No release loaded"}
              </Text>
            </View>
            {release ? <StatusBadge stage={stage} /> : null}
          </View>
          {release && selectedAsset ? (
            <>
              <View style={styles.releaseMetrics}>
                <View style={styles.releaseMetric}>
                  <Text
                    style={[styles.releaseMetricLabel, { color: colors.muted }]}
                  >
                    APK size
                  </Text>
                  <Text
                    style={[
                      styles.releaseMetricValue,
                      { color: colors.foreground },
                    ]}
                  >
                    {formatBytes(selectedAsset.size)}
                  </Text>
                </View>
                <View style={styles.releaseMetric}>
                  <Text
                    style={[styles.releaseMetricLabel, { color: colors.muted }]}
                  >
                    Release build
                  </Text>
                  <Text
                    style={[
                      styles.releaseMetricValue,
                      { color: colors.foreground },
                    ]}
                  >
                    {releaseBuild(release) || "—"}
                  </Text>
                </View>
                <View style={styles.releaseMetric}>
                  <Text
                    style={[styles.releaseMetricLabel, { color: colors.muted }]}
                  >
                    PUBLISHED
                  </Text>
                  <Text
                    style={[
                      styles.releaseMetricValue,
                      { color: colors.foreground },
                    ]}
                    numberOfLines={1}
                  >
                    {formatDate(release.published_at)}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.assetStrip,
                  {
                    backgroundColor: `${colors.primary}08`,
                    borderColor: `${colors.primary}20`,
                  },
                ]}
              >
                <MaterialIcons
                  name="phone-android"
                  size={18}
                  color={colors.primary}
                />
                <View style={styles.assetCopy}>
                  <Text style={[styles.assetLabel, { color: colors.muted }]}>
                    Selected APK
                  </Text>
                  <Text
                    style={[styles.assetName, { color: colors.foreground }]}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                  >
                    {selectedAsset.name}
                  </Text>
                  <Text style={[styles.assetAbi, { color: colors.primary }]}>
                    Installed APK ABI · {abiLabel(installedApkInfo)}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.securityBox,
                  {
                    backgroundColor: `${colors.success}0D`,
                    borderColor: `${colors.success}35`,
                  },
                ]}
              >
                <MaterialIcons
                  name="verified-user"
                  size={19}
                  color={colors.success}
                />
                <View style={styles.securityCopy}>
                  <Text
                    style={[styles.securityTitle, { color: colors.foreground }]}
                  >
                    Verified before install
                  </Text>
                  <Text
                    style={[styles.securityText, { color: colors.muted }]}
                    numberOfLines={3}
                  >
                    Android signature and SHA-256 are checked before the
                    installer opens. Published SHA-256:{" "}
                    {selectedAsset.digest?.replace(/^sha256:/, "") ??
                      "provided in the release checksum file"}
                  </Text>
                </View>
              </View>
              {isNewer(release) && stage === "available" ? (
                <Pressable
                  onPress={downloadUpdate}
                  style={[
                    styles.downloadButton,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <MaterialIcons name="download" size={20} color="#fff" />
                  <Text style={styles.downloadButtonText}>
                    Download selected APK
                  </Text>
                  <MaterialIcons name="arrow-forward" size={18} color="#fff" />
                </Pressable>
              ) : null}
            </>
          ) : (
            <View style={styles.emptyRelease}>
              <MaterialIcons
                name="cloud-download"
                size={28}
                color={colors.muted}
              />
              <Text
                style={[styles.emptyReleaseTitle, { color: colors.foreground }]}
              >
                No release selected yet
              </Text>
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                Use Check above to load the newest compatible APK.
              </Text>
            </View>
          )}
        </View>

        {stage === "downloading" ||
        stage === "downloaded" ||
        stage === "installing" ||
        stage === "installed" ? (
          <View
            style={[
              styles.progressCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.progressHeader}>
              <View>
                <Text
                  style={[styles.sectionEyebrow, { color: colors.primary }]}
                >
                  LIVE PROGRESS
                </Text>
                <Text
                  style={[styles.progressTitle, { color: colors.foreground }]}
                >
                  {stage === "downloaded"
                    ? "Ready for installation"
                    : stage === "installed"
                      ? "Android installer is open"
                      : "Preparing your update"}
                </Text>
              </View>
              <Text style={[styles.progressPercent, { color: colors.primary }]}>
                {stage === "downloaded" || stage === "installed"
                  ? 100
                  : progressPercent}
                %
              </Text>
            </View>
            <View
              style={[styles.progressTrack, { backgroundColor: colors.border }]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: colors.primary,
                    width: `${stage === "downloaded" || stage === "installed" ? 100 : progressPercent}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.progressText, { color: colors.muted }]}>
              {stage === "downloaded"
                ? "The APK is verified and waiting for your confirmation."
                : stage === "installed"
                  ? "Android installer was opened. Confirm the installation in Android's system dialog."
                  : "The app remains usable while the APK is downloaded."}
            </Text>
            {stage === "downloaded" ? (
              <Pressable
                onPress={installUpdate}
                style={[
                  styles.downloadButton,
                  { backgroundColor: colors.primary },
                ]}
              >
                <MaterialIcons name="install-mobile" size={20} color="#fff" />
                <Text style={styles.downloadButtonText}>
                  Open Android installer
                </Text>
                <MaterialIcons name="arrow-forward" size={18} color="#fff" />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <View
          style={[
            styles.settingsCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.settingsHeader}>
            <View
              style={[
                styles.settingsIcon,
                { backgroundColor: `${colors.primary}14` },
              ]}
            >
              <MaterialIcons name="tune" size={22} color={colors.primary} />
            </View>
            <View style={styles.settingsHeaderCopy}>
              <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>
                YOUR PREFERENCES
              </Text>
              <Text
                style={[styles.settingsTitle, { color: colors.foreground }]}
              >
                Automatic checks
              </Text>
            </View>
          </View>
          <SettingRow
            icon="autorenew"
            title="Automatic updates"
            description="Checks for a new release, but never downloads or installs without your confirmation."
            value={settings.autoUpdate}
            onValueChange={(value) => saveSettings({ autoUpdate: value })}
          />
          <Text style={[styles.fieldLabel, { color: colors.muted }]}>
            CHECK TIME
          </Text>
          <View style={styles.choiceRow}>
            {["09:00", "12:00", "18:00", "22:00"].map((value) => (
              <Pressable
                key={value}
                onPress={() => saveSettings({ checkTime: value })}
                style={[
                  styles.choice,
                  {
                    backgroundColor:
                      settings.checkTime === value
                        ? `${colors.primary}18`
                        : "transparent",
                    borderColor:
                      settings.checkTime === value
                        ? colors.primary
                        : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.choiceText,
                    {
                      color:
                        settings.checkTime === value
                          ? colors.primary
                          : colors.foreground,
                    },
                  ]}
                >
                  {value}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={[styles.fieldLabel, { color: colors.muted }]}>
            CHECK INTERVAL
          </Text>
          <View style={styles.choiceRow}>
            {(["5m", "6h", "12h", "24h", "weekly"] as CheckInterval[]).map(
              (value) => (
                <Pressable
                  key={value}
                  onPress={() => saveSettings({ interval: value })}
                  style={[
                    styles.choice,
                    {
                      backgroundColor:
                        settings.interval === value
                          ? `${colors.primary}18`
                          : "transparent",
                      borderColor:
                        settings.interval === value
                          ? colors.primary
                          : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.choiceText,
                      {
                        color:
                          settings.interval === value
                            ? colors.primary
                            : colors.foreground,
                      },
                    ]}
                  >
                    {intervalLabel(value)}
                  </Text>
                </Pressable>
              ),
            )}
          </View>
          <SettingRow
            icon="wifi"
            title="Wi-Fi only"
            description="Avoids automatic checks and downloads over mobile data."
            value={settings.wifiOnly}
            onValueChange={(value) => saveSettings({ wifiOnly: value })}
          />
          <SettingRow
            icon="battery-charging-full"
            title="Charging only"
            description="Allows automatic download only while the device is charging."
            value={settings.chargingOnly}
            onValueChange={(value) => saveSettings({ chargingOnly: value })}
          />
        </View>

        <View
          style={[
            styles.notesCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.notesHeader}>
            <View
              style={[
                styles.notesIcon,
                { backgroundColor: `${colors.warning}18` },
              ]}
            >
              <MaterialIcons
                name="description"
                size={20}
                color={colors.warning}
              />
            </View>
            <View style={styles.notesHeaderCopy}>
              <Text style={[styles.sectionEyebrow, { color: colors.warning }]}>
                RELEASE NOTES
              </Text>
              <Text style={[styles.notesTitle, { color: colors.foreground }]}>
                What changed in this release
              </Text>
            </View>
          </View>
          <Text
            numberOfLines={10}
            ellipsizeMode="tail"
            style={[styles.notes, { color: colors.muted }]}
          >
            {releaseNotes}
          </Text>
        </View>
        <View style={styles.footerSeal}>
          <MaterialIcons name="lock-outline" size={15} color={colors.muted} />
          <Text style={[styles.footerNote, { color: colors.muted }]}>
            Nothing downloads or installs without your confirmation.
          </Text>
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 14,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 44,
  },
  back: {
    alignItems: "center",
    flexDirection: "row",
    gap: 7,
    marginBottom: 4,
    minHeight: 32,
  },
  backText: { fontSize: 12, fontWeight: "800", letterSpacing: 0.1 },
  headerLine: {
    alignItems: "center",
    flexDirection: "row",
    gap: 13,
    marginBottom: 4,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  newReleaseBanner: {
    alignItems: "center",
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 12,
  },
  newReleaseIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  newReleaseCopy: { flex: 1, gap: 3 },
  newReleaseEyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.1 },
  newReleaseText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "800",
    lineHeight: 16,
  },
  logoFrame: {
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 1,
    height: 76,
    justifyContent: "center",
    width: 76,
  },
  heroLogo: { height: 68, width: 68 },
  eyebrow: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5 },
  title: { fontSize: 21, fontWeight: "900", letterSpacing: -0.7 },
  subtitle: { flexShrink: 1, fontSize: 12, lineHeight: 17, marginTop: 2 },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    elevation: 1,
    gap: 12,
    minWidth: 0,
    padding: 16,
    shadowColor: "#0B1220",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
  },
  featureCallout: {
    alignItems: "flex-start",
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 11,
  },
  featureIcon: {
    alignItems: "center",
    borderRadius: 10,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  featureCopy: { flex: 1, gap: 3 },
  featureTitle: { fontSize: 12, fontWeight: "900" },
  featureText: { fontSize: 11, lineHeight: 15 },
  primaryTopline: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
  },
  primarySummary: { flex: 1, minWidth: 0 },
  primaryEyebrow: {
    color: "#FFFFFFB8",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  primaryVersion: {
    color: "#fff",
    flexShrink: 1,
    fontSize: 18,
    fontWeight: "900",
    marginTop: 3,
  },
  primaryMeta: {
    color: "#FFFFFFD8",
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 17,
  },
  primaryDivider: { backgroundColor: "#FFFFFF33", height: 1 },
  statusLine: { alignItems: "center", flexDirection: "row", gap: 8 },
  statusBadge: {
    alignItems: "center",
    borderRadius: 99,
    flexDirection: "row",
    flexShrink: 1,
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  statusBadgeText: { flexShrink: 1, fontSize: 11, fontWeight: "900" },
  sectionEyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.35 },
  cardTitle: { flexShrink: 1, fontSize: 16, fontWeight: "900", marginTop: -4 },
  cardDescription: { fontSize: 12, lineHeight: 17 },
  primaryButton: {
    alignItems: "center",
    borderRadius: 14,
    flexDirection: "row",
    flexShrink: 1,
    gap: 8,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 15,
  },
  primaryButtonText: {
    color: "#fff",
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "900",
    textAlign: "center",
  },
  errorBox: {
    alignItems: "flex-start",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    padding: 11,
  },
  errorCopy: { flex: 1, gap: 5 },
  errorText: { fontSize: 11, lineHeight: 16 },
  retryText: { fontSize: 12, fontWeight: "900" },
  sectionHeader: {
    alignItems: "center",
    flexDirection: "row",
    minWidth: 0,
    justifyContent: "space-between",
  },
  detailGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, minWidth: 0 },
  detailCell: {
    flexBasis: "46%",
    flexGrow: 1,
    flexShrink: 1,
    gap: 3,
    minWidth: 0,
  },
  detailLabel: { flexShrink: 1, fontSize: 11, fontWeight: "700" },
  detailValue: { flexShrink: 1, fontSize: 12, fontWeight: "900" },
  securityBox: {
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    padding: 11,
  },
  securityCopy: { flex: 1, gap: 3, minWidth: 0 },
  securityTitle: { fontSize: 12, fontWeight: "900" },
  securityText: { fontSize: 11, lineHeight: 15 },
  emptyText: { fontSize: 12, lineHeight: 18 },
  progressTrack: { borderRadius: 99, height: 10, overflow: "hidden" },
  progressFill: { borderRadius: 99, height: "100%" },
  progressText: { flexShrink: 1, fontSize: 11, lineHeight: 17 },
  settingRow: {
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    minHeight: 72,
    paddingVertical: 10,
  },
  settingIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  settingCopy: { flex: 1, gap: 2, minWidth: 0 },
  settingTitle: { flexShrink: 1, fontSize: 12, fontWeight: "900" },
  settingDescription: { flexShrink: 1, fontSize: 11, lineHeight: 15 },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.2,
    marginTop: 4,
  },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  choice: {
    borderRadius: 12,
    borderWidth: 1,
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 36,
    minWidth: 56,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  choiceText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "800",
    textAlign: "center",
  },
  notes: { flexShrink: 1, fontSize: 12, lineHeight: 18 },
  heroPanel: {
    borderRadius: 28,
    gap: 18,
    minWidth: 0,
    overflow: "hidden",
    padding: 18,
    position: "relative",
  },
  heroGlowOne: {
    backgroundColor: "#FFFFFF18",
    borderRadius: 100,
    height: 160,
    position: "absolute",
    right: -55,
    top: -70,
    width: 160,
  },
  heroGlowTwo: {
    backgroundColor: "#0000000D",
    borderRadius: 100,
    bottom: -90,
    height: 180,
    left: -80,
    position: "absolute",
    width: 180,
  },
  heroPanelTop: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 12,
    minWidth: 0,
  },
  heroPanelCopy: { flex: 1, gap: 5, minWidth: 0 },
  heroKicker: {
    color: "#FFFFFFA8",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  heroTitle: {
    color: "#fff",
    flexShrink: 1,
    fontSize: 24,
    fontWeight: "900",
    letterSpacing: -0.8,
    lineHeight: 28,
  },
  heroSubtitle: {
    color: "#FFFFFFC8",
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 16,
  },
  heroLogoTile: {
    alignItems: "center",
    backgroundColor: "#FFFFFF1C",
    borderColor: "#FFFFFF30",
    borderRadius: 18,
    borderWidth: 1,
    height: 60,
    justifyContent: "center",
    width: 60,
  },
  heroVersionRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    justifyContent: "space-between",
    minWidth: 0,
  },
  heroVersionPill: {
    alignItems: "center",
    backgroundColor: "#00000018",
    borderRadius: 99,
    flexDirection: "row",
    gap: 6,
    maxWidth: "62%",
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  heroVersionText: {
    color: "#fff",
    flexShrink: 1,
    fontSize: 10,
    fontWeight: "800",
  },
  heroStatsRow: {
    alignItems: "stretch",
    backgroundColor: "#00000018",
    borderRadius: 16,
    flexDirection: "row",
    minWidth: 0,
    padding: 11,
  },
  heroStat: { flex: 1, gap: 4, minWidth: 0 },
  heroStatDivider: {
    backgroundColor: "#FFFFFF30",
    marginHorizontal: 9,
    width: 1,
  },
  heroStatLabel: {
    color: "#FFFFFFA8",
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  heroStatValue: {
    color: "#fff",
    flexShrink: 1,
    fontSize: 10,
    fontWeight: "800",
  },
  heroLastSuccess: {
    color: "#FFFFFFA8",
    flexShrink: 1,
    fontSize: 10,
    lineHeight: 15,
  },
  processCard: {
    borderRadius: 22,
    borderWidth: 1,
    gap: 17,
    minWidth: 0,
    padding: 16,
  },
  processHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
    minWidth: 0,
  },
  processTitle: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 3,
  },
  processRail: { alignItems: "flex-start", flexDirection: "row", minWidth: 0 },
  processStep: {
    alignItems: "center",
    flex: 1,
    minWidth: 0,
    position: "relative",
  },
  processNode: {
    alignItems: "center",
    borderRadius: 99,
    borderWidth: 1,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  processLabel: { fontSize: 10, fontWeight: "800", marginTop: 6 },
  processConnector: {
    height: 2,
    left: "64%",
    position: "absolute",
    right: "-36%",
    top: 16,
  },
  checkCard: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: "row",
    gap: 11,
    minWidth: 0,
    padding: 13,
  },
  checkIcon: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 15,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  checkCopy: { flex: 1, gap: 3, minWidth: 0 },
  checkTitle: { flexShrink: 1, fontSize: 13, fontWeight: "900" },
  checkDescription: { flexShrink: 1, fontSize: 10, lineHeight: 14 },
  checkButton: {
    alignItems: "center",
    borderRadius: 13,
    flexDirection: "row",
    gap: 5,
    minHeight: 39,
    paddingHorizontal: 10,
  },
  checkButtonText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  feedbackCard: {
    alignItems: "flex-start",
    borderRadius: 19,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    minWidth: 0,
    padding: 13,
  },
  feedbackIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  feedbackCopy: { flex: 1, gap: 4, minWidth: 0 },
  feedbackTitle: { fontSize: 12, fontWeight: "900" },
  feedbackText: { flexShrink: 1, fontSize: 11, lineHeight: 16 },
  availableCard: {
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: "row",
    gap: 11,
    minWidth: 0,
    padding: 12,
  },
  availableMark: {
    alignItems: "center",
    borderRadius: 14,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  availableCopy: { flex: 1, gap: 4, minWidth: 0 },
  availableTitleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    minWidth: 0,
  },
  availableTitle: { flexShrink: 1, fontSize: 13, fontWeight: "900" },
  availableTag: {
    borderRadius: 7,
    flexShrink: 1,
    fontSize: 9,
    fontWeight: "900",
    overflow: "hidden",
    paddingHorizontal: 5,
    paddingVertical: 3,
  },
  availableText: { fontSize: 11, lineHeight: 15 },
  releaseCard: {
    borderRadius: 24,
    borderWidth: 1,
    gap: 14,
    minWidth: 0,
    padding: 16,
  },
  releaseCardHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    minWidth: 0,
  },
  releaseIcon: {
    alignItems: "center",
    borderRadius: 14,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  releaseHeaderCopy: { flex: 1, gap: 3, minWidth: 0 },
  releaseTitle: { flexShrink: 1, fontSize: 19, fontWeight: "900" },
  releaseMetrics: {
    backgroundColor: "#00000005",
    borderRadius: 16,
    flexDirection: "row",
    gap: 8,
    minWidth: 0,
    padding: 12,
  },
  releaseMetric: { flex: 1, gap: 4, minWidth: 0 },
  releaseMetricLabel: { fontSize: 8, fontWeight: "900", letterSpacing: 0.7 },
  releaseMetricValue: { flexShrink: 1, fontSize: 11, fontWeight: "900" },
  assetStrip: {
    alignItems: "center",
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    minWidth: 0,
    padding: 11,
  },
  assetCopy: { flex: 1, gap: 3, minWidth: 0 },
  assetLabel: { fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  assetName: { flexShrink: 1, fontSize: 11, fontWeight: "900" },
  assetAbi: { fontSize: 10, fontWeight: "800" },
  downloadButton: {
    alignItems: "center",
    borderRadius: 15,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 49,
    paddingHorizontal: 14,
  },
  downloadButtonText: {
    color: "#fff",
    flex: 1,
    fontSize: 12,
    fontWeight: "900",
    textAlign: "center",
  },
  emptyRelease: { alignItems: "center", gap: 7, paddingVertical: 22 },
  emptyReleaseTitle: { fontSize: 13, fontWeight: "900" },
  progressCard: {
    borderRadius: 22,
    borderWidth: 1,
    gap: 12,
    minWidth: 0,
    padding: 16,
  },
  progressHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    minWidth: 0,
  },
  progressTitle: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 3,
  },
  progressPercent: { fontSize: 24, fontWeight: "900" },
  settingsCard: {
    borderRadius: 24,
    borderWidth: 1,
    gap: 12,
    minWidth: 0,
    padding: 16,
  },
  settingsHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginBottom: 2,
  },
  settingsIcon: {
    alignItems: "center",
    borderRadius: 14,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  settingsHeaderCopy: { flex: 1, gap: 3, minWidth: 0 },
  settingsTitle: { fontSize: 17, fontWeight: "900" },
  notesCard: {
    borderRadius: 22,
    borderWidth: 1,
    gap: 13,
    minWidth: 0,
    padding: 16,
  },
  notesHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  notesIcon: {
    alignItems: "center",
    borderRadius: 13,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  notesHeaderCopy: { flex: 1, gap: 3, minWidth: 0 },
  notesTitle: { flexShrink: 1, fontSize: 15, fontWeight: "900" },
  footerSeal: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  footerNote: {
    fontSize: 11,
    lineHeight: 16,
    paddingHorizontal: 4,
    textAlign: "center",
  },
});
