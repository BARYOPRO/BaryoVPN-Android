import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import Svg, { Circle } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyCard } from "@/components/baryo-ui";
import { ScreenContainer } from "@/components/screen-container";
import { useTabContentPadding } from "@/components/tab-content-inset";
import { useColors } from "@/hooks/use-colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useVpnConnectionState, useVpnServers } from "@/lib/vpn/VpnProvider";
import {
  indexProfiles,
  resolveActiveTabKey,
  sortProfilesNewestFirst,
} from "@/lib/vpn/selection";
import { getSecureOutbound, getSubscriptionUrl } from "@/lib/vpn/store";
import { buildStandardShareUri } from "@/lib/vpn/profile-share";
import type {
  ServerProfile,
  SubscriptionSkippedEntry,
  SubscriptionSource,
} from "@/lib/vpn/types";
import { pingTone as semanticPingTone } from "@/lib/vpn/status-palette";

type Tab = {
  key: string;
  title: string;
  subtitle: string;
  source?: SubscriptionSource;
  data: ServerProfile[];
};

type Notice = {
  title: string;
  message: string;
  tone: "success" | "error" | "info";
  skippedReasons?: SubscriptionSkippedEntry[];
};
type SortMode = "newest" | "latency" | "name" | "protocol";

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(value) / Math.log(1024)),
  );
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function responseLoad(profile: ServerProfile) {
  if (profile.lastPingError)
    return { label: "Unavailable", color: "error" as const };
  if (typeof profile.lastPing !== "number")
    return { label: "Not tested", color: "muted" as const };
  if (profile.lastPing >= 800)
    return { label: "Very busy", color: "error" as const };
  if (profile.lastPing >= 350)
    return { label: "Busy", color: "warning" as const };
  if (profile.lastPing <= 180)
    return { label: "Low response load", color: "success" as const };
  return { label: "Normal", color: "primary" as const };
}

function sortByMode(profiles: ServerProfile[], mode: SortMode) {
  if (mode === "newest") return sortProfilesNewestFirst(profiles);
  if (mode === "name")
    return [...profiles].sort(
      (a, b) => a.name.localeCompare(b.name) || b.createdAt - a.createdAt,
    );
  if (mode === "protocol")
    return [...profiles].sort(
      (a, b) =>
        a.protocol.localeCompare(b.protocol) || b.createdAt - a.createdAt,
    );
  return [...profiles].sort((a, b) => {
    const aScore =
      typeof a.lastPing === "number" ? a.lastPing : Number.POSITIVE_INFINITY;
    const bScore =
      typeof b.lastPing === "number" ? b.lastPing : Number.POSITIVE_INFINITY;
    return aScore - bScore || b.createdAt - a.createdAt;
  });
}

function summarizeProfiles(profiles: ServerProfile[]) {
  const measured = profiles.filter((p) => typeof p.lastPing === "number");
  const best = measured.length
    ? Math.min(...measured.map((p) => p.lastPing as number))
    : undefined;
  return { total: profiles.length, responding: measured.length, best };
}

const PingRing = memo(function PingRing({
  value,
  failed,
  color,
  track,
}: {
  value?: number;
  failed: boolean;
  color: string;
  track: string;
}) {
  const size = 58;
  const stroke = 4.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction =
    value === undefined || failed
      ? 0
      : Math.max(0.08, 1 - Math.min(value, 800) / 800);
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Svg
        width={size}
        height={size}
        style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}
      >
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={track}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference * fraction} ${circumference}`}
        />
      </Svg>
      <Text style={{ fontSize: 13, fontWeight: "800", color }}>
        {failed ? "!" : value !== undefined ? String(value) : "—"}
      </Text>
    </View>
  );
});

export default function ServersScreen() {
  const colors = useColors();
  const scheme = (useColorScheme() ?? "light") as "light" | "dark";
  const insets = useSafeAreaInsets();
  const tabContentPadding = useTabContentPadding();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const {
    profiles,
    subscriptions,
    refreshingSubscriptionId,
    selectedId,
    cancelPing,
    selectProfile,
    removeProfile,
    removeProfiles,
    makeDefault,
    duplicateProfile,
    test,
    refreshSubscription,
    removeSubscription,
    markProfileSeen,
  } = useVpnServers();
  const status = useVpnConnectionState();
  // No tab parameter means “follow the selected profile”. Defaulting to
  // Manual here made dashboard navigation hide a selected subscription.
  const [activeTab, setActiveTab] = useState(tab || "");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [testingId, setTestingId] = useState<string | null>(null);
  const [pingProgress, setPingProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const pingCancelRequested = useRef(false);
  const [menuProfile, setMenuProfile] = useState<ServerProfile | null>(null);
  const [menuSource, setMenuSource] = useState<SubscriptionSource | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [qrProfile, setQrProfile] = useState<ServerProfile | null>(null);
  const [qrSubscription, setQrSubscription] =
    useState<SubscriptionSource | null>(null);
  const [qrPayload, setQrPayload] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const synchronizedConnectedTab = useRef(false);
  const handleTabPress = useCallback((key: string) => {
    setActiveTab((current) => (current === key ? current : key));
  }, []);
  const profileIndex = useMemo(() => indexProfiles(profiles), [profiles]);

  useEffect(() => {
    let active = true;
    if (qrSubscription) {
      void getSubscriptionUrl(qrSubscription.id)
        .then((url) => active && setQrPayload(url || null))
        .catch(() => active && setQrPayload(null));
      return () => {
        active = false;
      };
    }
    if (!qrProfile) {
      setQrPayload(null);
      return () => {
        active = false;
      };
    }
    void (async () => {
      try {
        const outbound = await getSecureOutbound(qrProfile.id);
        if (!outbound) throw new Error("Secure profile data is unavailable.");
        const uri = buildStandardShareUri(qrProfile, outbound);
        if (!uri)
          throw new Error(
            "This profile cannot be represented as a standard VLESS, VMess, Trojan, or Shadowsocks link.",
          );
        if (active) setQrPayload(uri);
      } catch (error) {
        if (active) {
          setQrProfile(null);
          setNotice({
            title: "QR unavailable",
            tone: "error",
            message:
              error instanceof Error
                ? error.message
                : "The profile could not be prepared for QR sharing.",
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [qrProfile, qrSubscription]);

  const showSubscriptionQr = async (source: SubscriptionSource) => {
    try {
      const url = await getSubscriptionUrl(source.id);
      if (!url)
        throw new Error(
          "The encrypted subscription URL is unavailable on this device.",
        );
      setMenuSource(null);
      setQrSubscription(source);
      setQrPayload(url);
    } catch (error) {
      setNotice({
        title: "Subscription QR unavailable",
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "The subscription URL could not be prepared.",
      });
    }
  };

  const shareSubscription = async (source: SubscriptionSource) => {
    try {
      const url = await getSubscriptionUrl(source.id);
      if (!url)
        throw new Error(
          "The encrypted subscription URL is unavailable on this device.",
        );
      setMenuSource(null);
      await Share.share({ title: `Share ${source.name}`, message: url });
    } catch (error) {
      setNotice({
        title: "Subscription share failed",
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "The subscription URL could not be shared.",
      });
    }
  };

  const shareProfile = async (profile: ServerProfile) => {
    try {
      const outbound = await getSecureOutbound(profile.id);
      if (!outbound) throw new Error("Secure profile data is unavailable.");
      const uri = buildStandardShareUri(profile, outbound);
      if (!uri)
        throw new Error(
          "This profile cannot be represented as a standard VLESS, VMess, Trojan, or Shadowsocks link.",
        );
      await Share.share({ title: `Share ${profile.name}`, message: uri });
    } catch (error) {
      setNotice({
        title: "Share failed",
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "The profile could not be shared.",
      });
    }
  };

  const tabs = useMemo<Tab[]>(() => {
    return [
      ...(profileIndex.manual.length
        ? [
            {
              key: "manual",
              title: "Manual",
              subtitle: `${profileIndex.manual.length} profile${profileIndex.manual.length === 1 ? "" : "s"}`,
              data: profileIndex.manual,
            },
          ]
        : []),
      ...subscriptions.map((source) => {
        const data = profileIndex.bySource.get(source.id) ?? [];
        return {
          key: source.id,
          title: source.name,
          subtitle: `${data.length} profile${data.length === 1 ? "" : "s"}`,
          source,
          data,
        };
      }),
    ];
  }, [profileIndex, subscriptions]);

  const selectedProfileForTab = selectedId
    ? profileIndex.byId.get(selectedId)
    : undefined;
  const resolvedActiveTab = resolveActiveTabKey(
    tabs.map((tab) => tab.key),
    activeTab,
    selectedProfileForTab,
  );
  const currentTab =
    tabs.find((tab) => tab.key === resolvedActiveTab) ?? tabs[0];
  const usageSource = currentTab?.source;
  const usageQuota = usageSource?.quota;
  const usageBytes = usageQuota
    ? usageQuota.uploadBytes + usageQuota.downloadBytes
    : 0;
  const usagePercent = usageQuota
    ? usageQuota.totalBytes > 0
      ? Math.min(100, Math.max(0, (usageBytes / usageQuota.totalBytes) * 100))
      : 0
    : 0;
  const usageRemaining = usageQuota
    ? Math.max(0, usageQuota.totalBytes - usageBytes)
    : 0;
  const usageExpired = Boolean(
    usageQuota?.expireAt && usageQuota.expireAt < Date.now(),
  );
  const usageComplete = Boolean(
    usageQuota && (usageExpired || usageRemaining <= 0 || usagePercent >= 100),
  );
  const usageState = !usageQuota
    ? "NO USAGE DATA"
    : usageExpired
      ? "EXPIRED"
      : usageComplete
        ? "EXHAUSTED"
        : usagePercent >= 90
          ? "ALMOST USED"
          : "ACTIVE";
  const usageTone =
    usageComplete || usageExpired || usagePercent >= 90
      ? colors.error
      : usagePercent >= 70
        ? colors.warning
        : colors.success;
  const currentProfiles = useMemo(
    () => sortByMode(currentTab?.data ?? [], sortMode),
    [currentTab?.data, sortMode],
  );
  const profilePickerItems = useMemo(
    () => tabs.filter((item) => item.key === "manual" || item.source),
    [tabs],
  );
  const showSubscriptionCue =
    profiles.length === 0 && subscriptions.length === 0;

  // Apply the route's `tab` parameter only when the parameter itself changes.
  // Re-applying it whenever `subscriptions` changes (every Update does that)
  // pulled the screen back to whatever tab the dashboard link named.
  const appliedTabParam = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!tab || tab === appliedTabParam.current) return;
    if (!subscriptions.some((source) => source.id === tab)) return;
    appliedTabParam.current = tab;
    setActiveTab(tab);
  }, [tab, subscriptions]);

  useEffect(() => {
    if (activeTab !== resolvedActiveTab) setActiveTab(resolvedActiveTab);
  }, [activeTab, resolvedActiveTab]);

  useEffect(() => {
    if (status.state !== "connected") {
      synchronizedConnectedTab.current = false;
      return;
    }
    if (synchronizedConnectedTab.current || !selectedProfileForTab) return;
    const connectedTab = selectedProfileForTab.sourceId ?? "manual";
    if (tabs.some((tab) => tab.key === connectedTab))
      setActiveTab(connectedTab);
    synchronizedConnectedTab.current = true;
  }, [selectedProfileForTab, status.state, tabs]);

  const toggleSelected = (id: string) =>
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectAllCurrent = () =>
    setSelectedIds(new Set(currentProfiles.map((profile) => profile.id)));
  const clearSelection = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };
  const deleteSelected = () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    Alert.alert(
      "Delete selected profiles?",
      `${ids.length} manual/profile configuration${ids.length === 1 ? "" : "s"} will be removed from this device.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            void removeProfiles(ids)
              .then(clearSelection)
              .catch((error) =>
                setNotice({
                  title: "Delete failed",
                  tone: "error",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Selected profiles could not be deleted.",
                }),
              ),
        },
      ],
    );
  };
  const deleteAllCurrent = () => {
    const ids = (currentTab?.data ?? []).map((profile) => profile.id);
    if (!ids.length) return;
    const isSubscription = Boolean(currentTab?.source);
    Alert.alert(
      `Delete all in ${currentTab?.title ?? "this section"}?`,
      isSubscription
        ? "All profiles in this subscription tab will be removed from this device. You can download them again with Update profiles."
        : "Every manual profile in this section will be removed from this device. This action cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete all",
          style: "destructive",
          onPress: () =>
            void removeProfiles(ids)
              .then(clearSelection)
              .catch((error) =>
                setNotice({
                  title: "Delete failed",
                  tone: "error",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Profiles could not be deleted.",
                }),
              ),
        },
      ],
      { cancelable: true },
    );
  };

  const choose = (profile: ServerProfile) => {
    setActiveTab(profile.sourceId ?? "manual");
    void selectProfile(profile.id);
    if (profile.changeState) void markProfileSeen(profile.id);
    // Haptics is deliberately best-effort and must never delay the visual
    // selection or serialize behind AsyncStorage on large profile lists.
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const testProfile = async (profile: ServerProfile, showNotice = true) => {
    try {
      setTestingId(profile.id);
      const ping = await test(profile);
      if (showNotice)
        setNotice({
          title: "Test result",
          tone: ping ? "success" : "info",
          message: ping
            ? `${profile.name} returned ${ping} ms.`
            : `${profile.name} passed configuration validation, but no latency value was returned.`,
        });
      return ping;
    } catch (error) {
      if (showNotice)
        setNotice({
          title: "Test failed",
          tone: "error",
          message:
            error instanceof Error
              ? error.message
              : "Unable to test this server.",
        });
      return undefined;
    } finally {
      setTestingId(null);
    }
  };

  const testSelected = async () => {
    const targets = currentProfiles.filter((profile) =>
      selectedIds.has(profile.id),
    );
    if (!targets.length || pingProgress) return;
    pingCancelRequested.current = false;
    setPingProgress({ done: 0, total: targets.length });
    let completed = 0;
    for (const profile of targets) {
      if (pingCancelRequested.current) break;
      await testProfile(profile, false);
      completed += 1;
      setPingProgress({ done: completed, total: targets.length });
    }
    setPingProgress(null);
    const cancelled = pingCancelRequested.current;
    pingCancelRequested.current = false;
    setNotice({
      title: cancelled ? "Selected test cancelled" : "Selected profiles tested",
      tone: cancelled ? "info" : "success",
      message: cancelled
        ? `${completed} of ${targets.length} selected profiles were tested. The remaining profiles were skipped.`
        : `${targets.length} selected profile${targets.length === 1 ? "" : "s"} were checked. Measured latency is now available in the list.`,
    });
  };
  const pingAll = async () => {
    if (!currentProfiles.length || pingProgress) return;
    pingCancelRequested.current = false;
    setPingProgress({ done: 0, total: currentProfiles.length });
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    let completed = 0;
    for (const profile of currentProfiles) {
      if (pingCancelRequested.current) break;
      await testProfile(profile, false);
      completed += 1;
      setPingProgress({ done: completed, total: currentProfiles.length });
    }
    setPingProgress(null);
    const cancelled = pingCancelRequested.current;
    pingCancelRequested.current = false;
    setNotice({
      title: cancelled ? "Ping all cancelled" : "Ping all complete",
      tone: cancelled ? "info" : "success",
      message: cancelled
        ? `${completed} of ${currentProfiles.length} profiles were tested. The current test finished safely and the remaining profiles were skipped.`
        : `${completed} profile${completed === 1 ? "" : "s"} in ${currentTab?.title ?? "this category"} were tested. Profiles with measured latency are now sorted to the top.`,
    });
  };
  const cancelPingAll = () => {
    if (!pingProgress) return;
    pingCancelRequested.current = true;
    cancelPing();
  };

  const refresh = async (source: SubscriptionSource) => {
    try {
      const result = await refreshSubscription(source.id);
      setShowSkipped(false);
      setNotice({
        title: "Subscription updated",
        tone: "success",
        skippedReasons: result.skippedReasons,
        message: `${source.name}: ${result.diff?.added ?? 0} new · ${result.diff?.changed ?? 0} changed · ${result.diff?.retained ?? 0} unchanged · ${result.diff?.removed ?? 0} removed · ${result.diff?.retainedMissing ?? 0} kept from a partial provider response. ${result.skippedCount} entries skipped. Supported profiles missing from one response are kept locally and marked, not deleted. Imported profiles are not connection-tested; use Ping all or Test server.`,
      });
    } catch (error) {
      setNotice({
        title: "Update failed",
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "Subscription could not be refreshed.",
      });
    }
  };

  const profileSummary = summarizeProfiles(currentProfiles);
  if (!tabs.length)
    return (
      <ScreenContainer className="flex-1">
        <View style={styles.serverEmpty}>
          <View
            style={[
              styles.serverEmptyOrb,
              { backgroundColor: `${colors.primary}16` },
            ]}
          >
            <MaterialIcons name="dns" size={34} color={colors.primary} />
          </View>
          <Text style={[styles.serverEmptyEyebrow, { color: colors.primary }]}>
            SERVER LIBRARY · 00
          </Text>
          <Text style={[styles.serverEmptyTitle, { color: colors.foreground }]}>
            Build your private server shelf.
          </Text>
          <Text style={[styles.serverEmptyBody, { color: colors.muted }]}>
            Keep subscriptions and individual configurations organized here.
            This workspace is focused on profiles, refresh and quick connection
            checks.
          </Text>
          <View
            style={[
              styles.serverEmptySteps,
              { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
          >
            <View style={styles.serverEmptyStep}>
              <Text
                style={[styles.serverEmptyStepNo, { color: colors.primary }]}
              >
                01
              </Text>
              <View style={styles.serverEmptyStepCopy}>
                <Text
                  style={[
                    styles.serverEmptyStepTitle,
                    { color: colors.foreground },
                  ]}
                >
                  Choose a source
                </Text>
                <Text
                  style={[styles.serverEmptyStepBody, { color: colors.muted }]}
                >
                  Subscription or one manual server
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.serverEmptyDivider,
                { backgroundColor: colors.border },
              ]}
            />
            <View style={styles.serverEmptyStep}>
              <Text
                style={[styles.serverEmptyStepNo, { color: colors.primary }]}
              >
                02
              </Text>
              <View style={styles.serverEmptyStepCopy}>
                <Text
                  style={[
                    styles.serverEmptyStepTitle,
                    { color: colors.foreground },
                  ]}
                >
                  Test and select
                </Text>
                <Text
                  style={[styles.serverEmptyStepBody, { color: colors.muted }]}
                >
                  Ping, edit and make default
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.emptyActions}>
            <View style={styles.emptyActionsHeading}>
              <Text
                style={[styles.emptyActionsTitle, { color: colors.foreground }]}
              >
                Add your first route
              </Text>
              <Text
                style={[styles.emptyActionsSubtitle, { color: colors.muted }]}
              >
                Pick the fastest way to bring a server into your private
                library.
              </Text>
            </View>
            <View style={styles.emptyButtonGrid}>
              <Pressable
                accessibilityLabel="Add subscription"
                onPress={() => router.push("/subscription" as never)}
                style={({ pressed }) => [
                  styles.emptyButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.emptyButtonIcon,
                    { backgroundColor: `${colors.primary}20` },
                  ]}
                >
                  <MaterialIcons name="link" size={19} color={colors.primary} />
                </View>
                <View style={styles.emptyButtonCopy}>
                  <Text
                    style={[
                      styles.emptyButtonText,
                      { color: colors.foreground },
                    ]}
                  >
                    Subscription
                  </Text>
                  <Text
                    style={[styles.emptyButtonHint, { color: colors.muted }]}
                  >
                    Manage multiple profiles from one link
                  </Text>
                </View>
                <MaterialIcons
                  name="arrow-forward"
                  size={19}
                  color={colors.primary}
                />
              </Pressable>
              <Pressable
                accessibilityLabel="Import manual server"
                onPress={() => router.push("/import" as never)}
                style={({ pressed }) => [
                  styles.emptyButton,
                  {
                    backgroundColor: `${colors.primary}10`,
                    borderColor: `${colors.primary}48`,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.emptyButtonIcon,
                    { backgroundColor: `${colors.primary}18` },
                  ]}
                >
                  <MaterialIcons
                    name="add-link"
                    size={19}
                    color={colors.primary}
                  />
                </View>
                <View style={styles.emptyButtonCopy}>
                  <Text
                    style={[
                      styles.emptyButtonText,
                      { color: colors.foreground },
                    ]}
                  >
                    Manual import
                  </Text>
                  <Text
                    style={[styles.emptyButtonHint, { color: colors.muted }]}
                  >
                    Paste a link, JSON file, or scan a QR
                  </Text>
                </View>
                <MaterialIcons
                  name="arrow-forward"
                  size={19}
                  color={colors.primary}
                />
              </Pressable>
              <Pressable
                accessibilityLabel="Import BaryoVPN configuration"
                onPress={() => router.push("/config-transfer" as never)}
                style={({ pressed }) => [
                  styles.emptyButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.emptyButtonIcon,
                    { backgroundColor: `${colors.primary}14` },
                  ]}
                >
                  <MaterialIcons
                    name="file-download"
                    size={19}
                    color={colors.primary}
                  />
                </View>
                <View style={styles.emptyButtonCopy}>
                  <Text
                    style={[
                      styles.emptyButtonText,
                      { color: colors.foreground },
                    ]}
                  >
                    Import .baryovpn
                  </Text>
                  <Text
                    style={[styles.emptyButtonHint, { color: colors.muted }]}
                  >
                    Restore an encrypted profile bundle
                  </Text>
                </View>
                <MaterialIcons
                  name="arrow-forward"
                  size={19}
                  color={colors.muted}
                />
              </Pressable>
              <Pressable
                accessibilityLabel="Create Cloudflare Argo profile"
                onPress={() => router.push("/argo" as never)}
                style={({ pressed }) => [
                  styles.emptyButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.emptyButtonIcon,
                    { backgroundColor: `${colors.primary}14` },
                  ]}
                >
                  <MaterialIcons
                    name="cloud-queue"
                    size={19}
                    color={colors.primary}
                  />
                </View>
                <View style={styles.emptyButtonCopy}>
                  <Text
                    style={[
                      styles.emptyButtonText,
                      { color: colors.foreground },
                    ]}
                  >
                    Cloudflare / Argo
                  </Text>
                  <Text
                    style={[styles.emptyButtonHint, { color: colors.muted }]}
                  >
                    Create a tunnel-based profile
                  </Text>
                </View>
                <MaterialIcons
                  name="arrow-forward"
                  size={19}
                  color={colors.muted}
                />
              </Pressable>
            </View>
          </View>
          <Text style={[styles.serverEmptyHint, { color: colors.muted }]}>
            Your profiles and encrypted source URLs stay on this device.
          </Text>
        </View>
      </ScreenContainer>
    );

  return (
    <ScreenContainer className="flex-1">
      <FlatList
        data={currentProfiles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabContentPadding },
        ]}
        // A shorter batch interval prevents visible stalls during fast flings
        // while the larger window keeps the next viewport ready on long lists.
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        updateCellsBatchingPeriod={16}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={
          <>
            <View style={sx.hero}>
              <View style={sx.heroTop}>
                <View style={sx.heroCopy}>
                  <Text style={[sx.eyebrow, { color: colors.primary }]}>
                    PROFILES & SOURCES
                  </Text>
                  <Text
                    accessibilityRole="header"
                    style={[sx.heroTitle, { color: colors.foreground }]}
                  >
                    Servers
                  </Text>
                  <Text style={[sx.heroCaption, { color: colors.muted }]}>
                    {currentTab?.title ?? "Your library"} ·{" "}
                    {currentTab?.subtitle ?? ""}
                  </Text>
                </View>
                <View style={sx.actions}>
                  <Pressable
                    accessibilityLabel="Create Cloudflare Argo profile"
                    onPress={() => router.push("/argo" as never)}
                    style={({ pressed }) => [
                      sx.actionCircle,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons
                      name="cloud-queue"
                      size={19}
                      color={colors.primary}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Add subscription"
                    accessibilityHint={
                      showSubscriptionCue
                        ? "Recommended first step: add a subscription link"
                        : "Add a subscription URL"
                    }
                    onPress={() => router.push("/subscription" as never)}
                    style={({ pressed }) => [
                      sx.actionCircle,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons
                      name="link"
                      size={19}
                      color={colors.primary}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Select profiles for bulk actions"
                    onPress={() => setSelectionMode((current) => !current)}
                    style={({ pressed }) => [
                      sx.actionCircle,
                      {
                        backgroundColor: selectionMode
                          ? colors.primary
                          : colors.background,
                        borderColor: selectionMode
                          ? colors.primary
                          : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons
                      name="checklist"
                      size={19}
                      color={selectionMode ? "#fff" : colors.primary}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Import server"
                    onPress={() => router.push("/import" as never)}
                    style={({ pressed }) => [
                      sx.addCircle,
                      { backgroundColor: colors.primary },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons name="add" size={24} color="#fff" />
                  </Pressable>
                </View>
              </View>
              <View style={sx.statRow}>
                {[
                  {
                    icon: "dns",
                    label: "Profiles",
                    value: String(profileSummary.total),
                  },
                  {
                    icon: "wifi-tethering",
                    label: "Responding",
                    value: String(profileSummary.responding),
                  },
                  {
                    icon: "bolt",
                    label: "Best ping",
                    value:
                      profileSummary.best !== undefined
                        ? `${profileSummary.best} ms`
                        : "—",
                  },
                ].map((stat) => (
                  <View
                    key={stat.label}
                    style={[
                      sx.statTile,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <MaterialIcons
                      name={stat.icon as never}
                      size={16}
                      color={colors.primary}
                    />
                    <Text style={[sx.statValue, { color: colors.foreground }]}>
                      {stat.value}
                    </Text>
                    <Text style={[sx.statLabel, { color: colors.muted }]}>
                      {stat.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
            {selectionMode ? (
              <View
                style={[
                  styles.selectionBar,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.selectionHeader}>
                  <View style={styles.selectionSummary}>
                    <Text
                      style={[
                        styles.selectionCount,
                        { color: colors.foreground },
                      ]}
                    >
                      {selectedIds.size} selected
                    </Text>
                    <Text
                      style={[styles.selectionScope, { color: colors.muted }]}
                    >
                      in {currentTab?.title ?? "this section"} · tap a row to
                      select
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close bulk selection"
                    onPress={clearSelection}
                    style={[
                      styles.selectionClose,
                      { borderColor: colors.border },
                    ]}
                  >
                    <MaterialIcons
                      name="close"
                      size={18}
                      color={colors.foreground}
                    />
                  </Pressable>
                </View>
                <View style={styles.selectionActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Test selected profiles"
                    onPress={() => void testSelected()}
                    disabled={!selectedIds.size || Boolean(pingProgress)}
                    style={[
                      styles.selectionActionButton,
                      {
                        borderColor: selectedIds.size
                          ? `${colors.primary}55`
                          : colors.border,
                        backgroundColor: selectedIds.size
                          ? `${colors.primary}0D`
                          : "transparent",
                      },
                      (!selectedIds.size || pingProgress) &&
                        styles.disabledAction,
                    ]}
                  >
                    <MaterialIcons
                      name="speed"
                      size={17}
                      color={selectedIds.size ? colors.primary : colors.muted}
                    />
                    <Text
                      style={[
                        styles.selectionActionText,
                        {
                          color: selectedIds.size
                            ? colors.primary
                            : colors.muted,
                        },
                      ]}
                    >
                      Test selected
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Select all profiles in this section"
                    onPress={selectAllCurrent}
                    style={[
                      styles.selectionActionButton,
                      {
                        borderColor: colors.border,
                        backgroundColor: `${colors.primary}0D`,
                      },
                    ]}
                  >
                    <MaterialIcons
                      name="select-all"
                      size={17}
                      color={colors.primary}
                    />
                    <Text
                      style={[
                        styles.selectionActionText,
                        { color: colors.primary },
                      ]}
                    >
                      Select all
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Delete selected profiles"
                    onPress={deleteSelected}
                    disabled={!selectedIds.size}
                    style={[
                      styles.selectionActionButton,
                      {
                        borderColor: selectedIds.size
                          ? `${colors.error}55`
                          : colors.border,
                        backgroundColor: selectedIds.size
                          ? `${colors.error}0D`
                          : "transparent",
                      },
                      !selectedIds.size && styles.disabledAction,
                    ]}
                  >
                    <MaterialIcons
                      name="delete-outline"
                      size={17}
                      color={selectedIds.size ? colors.error : colors.muted}
                    />
                    <Text
                      style={[
                        styles.selectionActionText,
                        {
                          color: selectedIds.size ? colors.error : colors.muted,
                        },
                      ]}
                    >
                      Delete selected
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Delete all profiles in this section"
                    onPress={deleteAllCurrent}
                    disabled={!currentProfiles.length}
                    style={[
                      styles.selectionActionButton,
                      {
                        borderColor: currentProfiles.length
                          ? `${colors.error}55`
                          : colors.border,
                        backgroundColor: currentProfiles.length
                          ? `${colors.error}0D`
                          : "transparent",
                      },
                      !currentProfiles.length && styles.disabledAction,
                    ]}
                  >
                    <MaterialIcons
                      name="delete-sweep"
                      size={17}
                      color={
                        currentProfiles.length ? colors.error : colors.muted
                      }
                    />
                    <Text
                      style={[
                        styles.selectionActionText,
                        {
                          color: currentProfiles.length
                            ? colors.error
                            : colors.muted,
                        },
                      ]}
                    >
                      Delete all
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            {usageSource ? (
              <View
                style={[
                  styles.usageCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: usageComplete
                      ? `${usageTone}66`
                      : colors.border,
                  },
                ]}
              >
                <View style={styles.usageHeader}>
                  <View
                    style={[
                      styles.usageIcon,
                      { backgroundColor: `${usageTone}18` },
                    ]}
                  >
                    <MaterialIcons
                      name="data-usage"
                      size={21}
                      color={usageTone}
                    />
                  </View>
                  <View style={styles.usageCopy}>
                    <Text style={[styles.usageEyebrow, { color: usageTone }]}>
                      SUBSCRIPTION USAGE
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.usageTitle, { color: colors.foreground }]}
                    >
                      {usageSource.name}
                    </Text>
                    <Text
                      style={[styles.usageSubtitle, { color: colors.muted }]}
                    >
                      {usageQuota
                        ? `${formatBytes(usageBytes)} used · ${formatBytes(usageRemaining)} remaining`
                        : "No usage metadata reported yet"}
                    </Text>
                  </View>
                  <View style={styles.usagePercentBlock}>
                    <View
                      style={[
                        styles.usageStatusBadge,
                        { backgroundColor: `${usageTone}18` },
                      ]}
                    >
                      <View
                        style={[
                          styles.usageStatusDot,
                          { backgroundColor: usageTone },
                        ]}
                      />
                      <Text
                        style={[styles.usageStatusText, { color: usageTone }]}
                      >
                        {usageState}
                      </Text>
                    </View>
                    <Text style={[styles.usagePercent, { color: usageTone }]}>
                      {usageQuota ? `${usagePercent.toFixed(0)}%` : "—"}
                    </Text>
                    <Text
                      style={[
                        styles.usagePercentLabel,
                        { color: colors.muted },
                      ]}
                    >
                      used
                    </Text>
                  </View>
                </View>
                {usageQuota ? (
                  <>
                    <View
                      style={[
                        styles.usageTrack,
                        { backgroundColor: colors.border },
                      ]}
                    >
                      <View
                        style={[
                          styles.usageFill,
                          {
                            backgroundColor: usageTone,
                            width: `${usagePercent}%`,
                          },
                        ]}
                      />
                    </View>
                    <View style={styles.usageFooter}>
                      <Text style={[styles.usageMeta, { color: colors.muted }]}>
                        Plan: {formatBytes(usageQuota.totalBytes)}
                      </Text>
                      <Text
                        style={[
                          styles.usageMeta,
                          { color: usageExpired ? colors.error : colors.muted },
                        ]}
                      >
                        {usageQuota.expireAt
                          ? `Expires ${new Date(usageQuota.expireAt).toLocaleDateString()}`
                          : "No expiry reported"}
                      </Text>
                    </View>
                    <View style={styles.usageBreakdown}>
                      <View style={styles.usageBreakdownItem}>
                        <View
                          style={[
                            styles.usageBreakdownDot,
                            { backgroundColor: colors.success },
                          ]}
                        />
                        <Text
                          style={[
                            styles.usageBreakdownLabel,
                            { color: colors.muted },
                          ]}
                        >
                          Download
                        </Text>
                        <Text
                          style={[
                            styles.usageBreakdownValue,
                            { color: colors.foreground },
                          ]}
                        >
                          {formatBytes(usageQuota.downloadBytes)}
                        </Text>
                      </View>
                      <View style={styles.usageBreakdownItem}>
                        <View
                          style={[
                            styles.usageBreakdownDot,
                            { backgroundColor: colors.warning },
                          ]}
                        />
                        <Text
                          style={[
                            styles.usageBreakdownLabel,
                            { color: colors.muted },
                          ]}
                        >
                          Upload
                        </Text>
                        <Text
                          style={[
                            styles.usageBreakdownValue,
                            { color: colors.foreground },
                          ]}
                        >
                          {formatBytes(usageQuota.uploadBytes)}
                        </Text>
                      </View>
                    </View>
                  </>
                ) : (
                  <View
                    style={[
                      styles.usageEmpty,
                      { backgroundColor: `${colors.warning}0D` },
                    ]}
                  >
                    <MaterialIcons
                      name="info-outline"
                      size={15}
                      color={colors.warning}
                    />
                    <Text
                      style={[styles.usageEmptyText, { color: colors.muted }]}
                    >
                      Refresh this subscription when your provider supports
                      Subscription-Userinfo.
                    </Text>
                  </View>
                )}
              </View>
            ) : null}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={sx.rail}
            >
              {tabs.map((item) => {
                const active = item.key === resolvedActiveTab;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => handleTabPress(item.key)}
                    style={({ pressed }) => [
                      sx.railCard,
                      {
                        backgroundColor: active
                          ? colors.primary
                          : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View
                      style={[
                        sx.railIcon,
                        {
                          backgroundColor: active
                            ? "rgba(255,255,255,0.2)"
                            : `${colors.primary}18`,
                        },
                      ]}
                    >
                      <MaterialIcons
                        name={item.source ? "sync" : "edit"}
                        size={16}
                        color={active ? "#fff" : colors.primary}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[
                        sx.railTitle,
                        { color: active ? "#fff" : colors.foreground },
                      ]}
                    >
                      {item.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        sx.railSub,
                        {
                          color: active
                            ? "rgba(255,255,255,0.82)"
                            : colors.muted,
                        },
                      ]}
                    >
                      {item.subtitle}
                    </Text>
                    {item.source ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open actions for ${item.source.name}`}
                        hitSlop={8}
                        onPress={(event) => {
                          event.stopPropagation();
                          const source = item.source;
                          if (source) setMenuSource(source);
                        }}
                        style={({ pressed }) => [
                          sx.railOptions,
                          pressed && styles.pressed,
                        ]}
                      >
                        <MaterialIcons
                          name="more-horiz"
                          size={18}
                          color={active ? "#fff" : colors.muted}
                        />
                      </Pressable>
                    ) : null}
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="All profile sources"
                onPress={() => setProfilePickerOpen(true)}
                style={({ pressed }) => [
                  sx.railMore,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.surface,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name="grid-view"
                  size={18}
                  color={colors.primary}
                />
                <Text style={[sx.railTitle, { color: colors.foreground }]}>
                  All
                </Text>
              </Pressable>
            </ScrollView>
            <View style={{ height: 14 }} />
            <Modal
              visible={profilePickerOpen}
              transparent
              animationType="slide"
              onRequestClose={() => setProfilePickerOpen(false)}
            >
              <Pressable
                style={styles.profilePickerBackdrop}
                onPress={() => setProfilePickerOpen(false)}
              >
                <Pressable
                  style={[
                    styles.profilePickerSheet,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      paddingBottom: Math.max(insets.bottom + 12, 24),
                    },
                  ]}
                  onPress={(event) => event.stopPropagation()}
                >
                  <View style={styles.profilePickerGrip} />
                  <View style={styles.profilePickerSheetHeader}>
                    <View style={styles.profilePickerSheetCopy}>
                      <Text
                        style={[
                          styles.profilePickerSheetTitle,
                          { color: colors.foreground },
                        ]}
                      >
                        Choose profile source
                      </Text>
                      <Text
                        style={[
                          styles.profilePickerSheetSubtitle,
                          { color: colors.muted },
                        ]}
                      >
                        Keep subscriptions separated and easy to manage.
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close profile source picker"
                      onPress={() => setProfilePickerOpen(false)}
                      style={[
                        styles.profilePickerClose,
                        { borderColor: colors.border },
                      ]}
                    >
                      <MaterialIcons
                        name="close"
                        size={19}
                        color={colors.foreground}
                      />
                    </Pressable>
                  </View>
                  <ScrollView
                    style={styles.profilePickerScroll}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={styles.profilePickerList}
                  >
                    {profilePickerItems.map((item) => {
                      const active = item.key === resolvedActiveTab;
                      const sourceError = item.source?.lastError;
                      return (
                        <Pressable
                          key={item.key}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          onPress={() => {
                            handleTabPress(item.key);
                            setProfilePickerOpen(false);
                          }}
                          style={({ pressed }) => [
                            styles.profilePickerOption,
                            {
                              backgroundColor: active
                                ? `${colors.primary}10`
                                : colors.background,
                              borderColor: active
                                ? `${colors.primary}75`
                                : colors.border,
                            },
                            pressed && styles.pressed,
                          ]}
                        >
                          <View
                            style={[
                              styles.profilePickerOptionIcon,
                              {
                                backgroundColor: active
                                  ? colors.primary
                                  : `${colors.primary}14`,
                              },
                            ]}
                          >
                            <MaterialIcons
                              name={item.source ? "sync" : "dns"}
                              size={19}
                              color={active ? "#fff" : colors.primary}
                            />
                          </View>
                          <View style={styles.profilePickerOptionCopy}>
                            <View style={styles.profilePickerOptionTitleRow}>
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.profilePickerOptionTitle,
                                  { color: colors.foreground },
                                ]}
                              >
                                {item.title}
                              </Text>
                              {active && (
                                <MaterialIcons
                                  name="check-circle"
                                  size={18}
                                  color={colors.primary}
                                />
                              )}
                            </View>
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.profilePickerOptionMeta,
                                {
                                  color: sourceError
                                    ? colors.error
                                    : colors.muted,
                                },
                              ]}
                            >
                              {sourceError || item.subtitle}
                            </Text>
                          </View>
                          <MaterialIcons
                            name="chevron-right"
                            size={21}
                            color={colors.muted}
                          />
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Open encrypted BaryoVPN config import and export"
                    onPress={() => {
                      setProfilePickerOpen(false);
                      router.push("/config-transfer" as never);
                    }}
                    style={({ pressed }) => [
                      styles.profileTransferAction,
                      {
                        backgroundColor: `${colors.primary}10`,
                        borderColor: `${colors.primary}45`,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.profileTransferIcon,
                        { backgroundColor: `${colors.primary}18` },
                      ]}
                    >
                      <MaterialIcons
                        name="swap-vert"
                        size={20}
                        color={colors.primary}
                      />
                    </View>
                    <View style={styles.profileTransferCopy}>
                      <Text
                        style={[
                          styles.profileTransferTitle,
                          { color: colors.foreground },
                        ]}
                      >
                        Import / Export configs
                      </Text>
                      <Text
                        style={[
                          styles.profileTransferSubtitle,
                          { color: colors.muted },
                        ]}
                      >
                        Encrypted .baryovpn · profiles and subscriptions only
                      </Text>
                    </View>
                    <MaterialIcons
                      name="chevron-right"
                      size={21}
                      color={colors.primary}
                    />
                  </Pressable>
                </Pressable>
              </Pressable>
            </Modal>
            <View
              style={[
                sx.segmented,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {(
                [
                  { mode: "newest", label: "Newest" },
                  { mode: "latency", label: "Fastest" },
                  { mode: "name", label: "A–Z" },
                  { mode: "protocol", label: "Protocol" },
                ] as { mode: SortMode; label: string }[]
              ).map((item) => {
                const active = sortMode === item.mode;
                return (
                  <Pressable
                    key={item.mode}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSortMode(item.mode)}
                    style={[
                      sx.segment,
                      active && { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text
                      style={[
                        sx.segmentText,
                        { color: active ? "#fff" : colors.muted },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {pingProgress && (
              <View
                style={[
                  styles.scanProgressCard,
                  {
                    backgroundColor: `${colors.primary}0B`,
                    borderColor: `${colors.primary}24`,
                  },
                ]}
              >
                <View style={styles.scanProgressHeader}>
                  <View style={styles.scanProgressTitleRow}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text
                      style={[
                        styles.scanProgressTitle,
                        { color: colors.foreground },
                      ]}
                    >
                      Scanning server latency
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.scanProgressCount,
                      { color: colors.primary },
                    ]}
                  >
                    {pingProgress.done}/{pingProgress.total}
                  </Text>
                </View>
                <View
                  style={[
                    styles.progressTrack,
                    { backgroundColor: colors.border },
                  ]}
                >
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: colors.primary,
                        width: `${Math.min(100, (pingProgress.done / pingProgress.total) * 100)}%`,
                      },
                    ]}
                  />
                </View>
                <Text
                  style={[styles.scanProgressHint, { color: colors.muted }]}
                >
                  Stop is immediate and the current network request will be
                  interrupted.
                </Text>
              </View>
            )}
            <View style={sx.utilityRow}>
              {currentTab?.source ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Refresh profiles from ${currentTab.source.name}`}
                  onPress={() => void refresh(currentTab.source!)}
                  disabled={Boolean(refreshingSubscriptionId)}
                  style={({ pressed }) => [
                    styles.refreshAction,
                    {
                      backgroundColor: `${colors.primary}12`,
                      borderColor: `${colors.primary}28`,
                    },
                    pressed && styles.pressed,
                    refreshingSubscriptionId && styles.disabledAction,
                  ]}
                >
                  <MaterialIcons
                    name={refreshingSubscriptionId ? "hourglass-top" : "sync"}
                    size={17}
                    color={colors.primary}
                  />
                  <Text
                    style={[
                      styles.refreshActionText,
                      { color: colors.primary },
                    ]}
                  >
                    {refreshingSubscriptionId ? "Updating…" : "Update profiles"}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  pingProgress ? "Cancel ping all" : "Ping all profiles"
                }
                onPress={() =>
                  pingProgress ? cancelPingAll() : void pingAll()
                }
                disabled={!pingProgress && !currentProfiles.length}
                style={({ pressed }) => [
                  styles.pingAll,
                  {
                    backgroundColor: pingProgress
                      ? `${colors.error}16`
                      : `${colors.primary}16`,
                  },
                  pressed && styles.pressed,
                  (pingProgress || !currentProfiles.length) &&
                    styles.disabledAction,
                ]}
              >
                <MaterialIcons
                  name={pingProgress ? "close" : "speed"}
                  size={17}
                  color={pingProgress ? colors.error : colors.primary}
                />
                <Text
                  style={[
                    styles.pingAllText,
                    { color: pingProgress ? colors.error : colors.primary },
                  ]}
                >
                  {pingProgress
                    ? `Cancel · ${pingProgress.done}/${pingProgress.total}`
                    : "Ping all"}
                </Text>
              </Pressable>
            </View>
          </>
        }
        renderItem={({ item }) => {
          const selected = selectedIds.has(item.id);
          const active = selectedId === item.id;
          const highlighted = selected || active;
          const ping =
            typeof item.lastPing === "number" ? item.lastPing : undefined;
          const failed = Boolean(item.lastPingError);
          const loadColor = semanticPingTone(ping, failed, scheme);
          const load = responseLoad(item);
          return (
            <Pressable
              accessibilityRole={selectionMode ? "checkbox" : "button"}
              accessibilityState={
                selectionMode ? { checked: selected } : undefined
              }
              onPress={() =>
                selectionMode ? toggleSelected(item.id) : void choose(item)
              }
              onLongPress={() => {
                setSelectionMode(true);
                toggleSelected(item.id);
              }}
              style={({ pressed }) => [
                sx.card,
                {
                  backgroundColor: colors.surface,
                  borderColor: highlighted ? colors.primary : colors.border,
                  borderWidth: highlighted ? 1.5 : 1,
                },
                pressed && styles.pressed,
              ]}
            >
              <View style={sx.cardTop}>
                <PingRing
                  value={ping}
                  failed={failed}
                  color={loadColor}
                  track={colors.border}
                />
                <View style={sx.cardCopy}>
                  <View style={sx.nameLine}>
                    <Text
                      numberOfLines={1}
                      style={[sx.name, { color: colors.foreground }]}
                    >
                      {item.name}
                    </Text>
                    {item.isDefault ? (
                      <MaterialIcons
                        name="star"
                        size={16}
                        color={colors.primary}
                      />
                    ) : null}
                  </View>
                  <Text
                    style={[sx.meta, { color: colors.muted }]}
                    numberOfLines={1}
                  >
                    {item.host}:{item.port}
                  </Text>
                  <View style={sx.chipRow}>
                    <View
                      style={[
                        sx.chip,
                        { backgroundColor: `${colors.primary}1C` },
                      ]}
                    >
                      <Text style={[sx.chipText, { color: colors.primary }]}>
                        {item.protocol.toUpperCase()}
                      </Text>
                    </View>
                    <View
                      style={[sx.chip, { backgroundColor: `${loadColor}1C` }]}
                    >
                      <Text style={[sx.chipText, { color: loadColor }]}>
                        {load.label}
                      </Text>
                    </View>
                    {item.changeState ? (
                      <View
                        style={[
                          sx.chip,
                          {
                            backgroundColor:
                              item.changeState === "new"
                                ? `${colors.success}1C`
                                : `${colors.warning}24`,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            sx.chipText,
                            {
                              color:
                                item.changeState === "new"
                                  ? colors.success
                                  : colors.warning,
                            },
                          ]}
                        >
                          {item.changeState === "new" ? "NEW" : "UPDATED"}
                        </Text>
                      </View>
                    ) : null}
                    {item.protectedPolicy?.locked ? (
                      <View
                        style={[
                          sx.chip,
                          { backgroundColor: `${colors.primary}1C` },
                        ]}
                      >
                        <MaterialIcons
                          name="lock"
                          size={11}
                          color={colors.primary}
                        />
                        <Text style={[sx.chipText, { color: colors.primary }]}>
                          PROTECTED
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                {selectionMode ? (
                  <View
                    style={[
                      sx.checkbox,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected
                          ? colors.primary
                          : "transparent",
                      },
                    ]}
                  >
                    {selected ? (
                      <MaterialIcons name="check" size={15} color="#fff" />
                    ) : null}
                  </View>
                ) : null}
              </View>

              {item.description ? (
                <Text
                  style={[sx.description, { color: colors.muted }]}
                  numberOfLines={2}
                >
                  {item.description}
                </Text>
              ) : null}
              {item.changeState === "updated" && item.changeReasons?.length ? (
                <Text
                  style={[sx.note, { color: colors.warning }]}
                  numberOfLines={1}
                >
                  Changed:{" "}
                  {item.changeReasons
                    .map((reason) =>
                      reason === "technical" ? "connection settings" : reason,
                    )
                    .join(" · ")}
                </Text>
              ) : null}
              {item.refreshStatus === "missing-from-latest" ? (
                <Text
                  style={[sx.note, { color: colors.warning }]}
                  numberOfLines={2}
                >
                  Kept locally · missing from the latest provider response
                </Text>
              ) : null}

              <View style={[sx.cardFooter, { borderTopColor: colors.border }]}>
                <Text
                  style={[
                    sx.footerNote,
                    { color: failed ? colors.error : colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  {ping
                    ? `${ping} ms · HTTP ${item.lastPingStatus ?? "OK"}`
                    : failed
                      ? `${item.lastPingError}`
                      : "Imported · Not tested"}
                </Text>
                <View style={sx.footerButtons}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Test server"
                    onPress={() => void testProfile(item)}
                    style={({ pressed }) => [
                      sx.textButton,
                      { backgroundColor: `${colors.primary}14` },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons
                      name={testingId === item.id ? "hourglass-top" : "speed"}
                      size={16}
                      color={colors.primary}
                    />
                    <Text
                      style={[sx.textButtonText, { color: colors.primary }]}
                    >
                      Test
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Server options"
                    onPress={() => setMenuProfile(item)}
                    style={({ pressed }) => [
                      sx.textButton,
                      { backgroundColor: `${colors.muted}16` },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons
                      name="more-horiz"
                      size={16}
                      color={colors.foreground}
                    />
                    <Text
                      style={[sx.textButtonText, { color: colors.foreground }]}
                    >
                      Options
                    </Text>
                  </Pressable>
                </View>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <EmptyCard
            icon="dns"
            title="No profiles in this category"
            body="Refresh this subscription or import a profile into the library."
          />
        }
        ListFooterComponent={
          <View
            style={[styles.tip, { backgroundColor: `${colors.primary}10` }]}
          >
            <MaterialIcons name="sort" size={18} color={colors.primary} />
            <Text style={[styles.tipText, { color: colors.muted }]}>
              Profiles with a real measured latency stay above untested
              profiles. Use Ping all or Test server to check connections after
              import. The load badge is a response-latency estimate; exact
              provider-wide traffic requires an API from the server operator.
            </Text>
          </View>
        }
      />
      <Modal
        visible={Boolean(menuSource)}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuSource(null)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuSource(null)}
        >
          <Pressable
            style={[
              styles.menuCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 18, 34),
              },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            <Text style={[styles.menuTitle, { color: colors.foreground }]}>
              {menuSource?.name}
            </Text>
            <Text style={[styles.menuSubtitle, { color: colors.muted }]}>
              {menuSource?.lastError ||
                "This source refreshes only when requested."}
            </Text>
            <View style={sx.menuGrid}>
              <Pressable
                onPress={() => {
                  const source = menuSource;
                  if (source) void showSubscriptionQr(source);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons
                  name="qr-code-2"
                  size={19}
                  color={colors.primary}
                />
                <View style={styles.menuActionCopy}>
                  <Text
                    style={[
                      styles.menuActionText,
                      { color: colors.foreground },
                    ]}
                  >
                    Share full subscription QR
                  </Text>
                  <Text
                    style={[styles.menuActionHint, { color: colors.muted }]}
                  >
                    Transfer the provider link and all its profiles
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={() => {
                  const source = menuSource;
                  if (source) void shareSubscription(source);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons name="share" size={19} color={colors.primary} />
                <View style={styles.menuActionCopy}>
                  <Text
                    style={[
                      styles.menuActionText,
                      { color: colors.foreground },
                    ]}
                  >
                    Share full subscription link
                  </Text>
                  <Text
                    style={[styles.menuActionHint, { color: colors.muted }]}
                  >
                    Share the complete provider URL directly
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={() => {
                  const source = menuSource;
                  setMenuSource(null);
                  if (source) void refresh(source);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons
                  name="refresh"
                  size={19}
                  color={colors.primary}
                />
                <Text
                  style={[styles.menuActionText, { color: colors.foreground }]}
                >
                  Refresh now
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const source = menuSource;
                  setMenuSource(null);
                  if (source)
                    router.push({
                      pathname: "/subscription" as never,
                      params: { id: source.id, returnTab: source.id },
                    } as never);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons name="edit" size={19} color={colors.primary} />
                <Text
                  style={[styles.menuActionText, { color: colors.foreground }]}
                >
                  Edit subscription
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const source = menuSource;
                  setMenuSource(null);
                  if (source)
                    Alert.alert(
                      "Delete subscription?",
                      "All profiles from this source and its encrypted URL will be removed from this device.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Delete",
                          style: "destructive",
                          onPress: () => void removeSubscription(source.id),
                        },
                      ],
                      { cancelable: true },
                    );
                }}
                style={styles.menuAction}
              >
                <MaterialIcons
                  name="delete-outline"
                  size={19}
                  color={colors.error}
                />
                <Text style={[styles.menuActionText, { color: colors.error }]}>
                  Delete entire subscription
                </Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => setMenuSource(null)}
              style={[styles.menuCancel, { borderColor: colors.border }]}
            >
              <Text
                style={[styles.menuCancelText, { color: colors.foreground }]}
              >
                Cancel
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <Modal
        visible={Boolean(menuProfile)}
        transparent
        animationType="slide"
        onRequestClose={() => setMenuProfile(null)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuProfile(null)}
        >
          <Pressable
            style={[
              styles.menuCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 18, 34),
              },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.menuHandle} />
            <Text style={[styles.menuTitle, { color: colors.foreground }]}>
              {menuProfile?.name}
            </Text>
            <Text style={[styles.menuSubtitle, { color: colors.muted }]}>
              {menuProfile
                ? `${menuProfile.protocol.toUpperCase()} · ${menuProfile.host}:${menuProfile.port}`
                : ""}
            </Text>
            <View style={sx.menuGrid}>
              <Pressable
                onPress={() => {
                  const profile = menuProfile;
                  setMenuProfile(null);
                  if (profile) void testProfile(profile);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons name="speed" size={19} color={colors.primary} />
                <Text
                  style={[styles.menuActionText, { color: colors.foreground }]}
                >
                  Test connection
                </Text>
              </Pressable>
              {menuProfile && !menuProfile.isDefault && (
                <Pressable
                  onPress={() => {
                    const profile = menuProfile;
                    setMenuProfile(null);
                    if (profile) void makeDefault(profile.id);
                  }}
                  style={styles.menuAction}
                >
                  <MaterialIcons
                    name="star-outline"
                    size={19}
                    color={colors.primary}
                  />
                  <Text
                    style={[
                      styles.menuActionText,
                      { color: colors.foreground },
                    ]}
                  >
                    Make default
                  </Text>
                </Pressable>
              )}
              {menuProfile && !menuProfile.sourceId && (
                <Pressable
                  onPress={() => {
                    const profile = menuProfile;
                    setMenuProfile(null);
                    if (profile)
                      void duplicateProfile(profile.id)
                        .then((copy) =>
                          setNotice({
                            title: "Manual profile duplicated",
                            tone: "success",
                            message: `${copy.name} is ready for independent editing.`,
                          }),
                        )
                        .catch((error) =>
                          setNotice({
                            title: "Duplicate failed",
                            tone: "error",
                            message:
                              error instanceof Error
                                ? error.message
                                : "The manual profile could not be duplicated.",
                          }),
                        );
                  }}
                  style={styles.menuAction}
                >
                  <MaterialIcons
                    name="content-copy"
                    size={19}
                    color={colors.primary}
                  />
                  <Text
                    style={[
                      styles.menuActionText,
                      { color: colors.foreground },
                    ]}
                  >
                    Duplicate manual profile
                  </Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  const profile = menuProfile;
                  setMenuProfile(null);
                  if (profile)
                    router.push({
                      pathname: "/editor" as never,
                      params: { id: profile.id },
                    } as never);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons name="edit" size={19} color={colors.primary} />
                <Text
                  style={[styles.menuActionText, { color: colors.foreground }]}
                >
                  Edit profile
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const profile = menuProfile;
                  setMenuProfile(null);
                  if (profile) void removeProfile(profile.id);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons
                  name="delete-outline"
                  size={19}
                  color={colors.error}
                />
                <Text style={[styles.menuActionText, { color: colors.error }]}>
                  Delete profile
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const profile = menuProfile;
                  setMenuProfile(null);
                  if (profile) void shareProfile(profile);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons name="share" size={19} color={colors.primary} />
                <Text
                  style={[styles.menuActionText, { color: colors.foreground }]}
                >
                  Share profile
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const profile = menuProfile;
                  setMenuProfile(null);
                  if (profile) setQrProfile(profile);
                }}
                style={styles.menuAction}
              >
                <MaterialIcons
                  name="qr-code-2"
                  size={19}
                  color={colors.primary}
                />
                <Text
                  style={[styles.menuActionText, { color: colors.foreground }]}
                >
                  Share with QR code
                </Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => setMenuProfile(null)}
              style={[styles.menuCancel, { borderColor: colors.border }]}
            >
              <Text
                style={[styles.menuCancelText, { color: colors.foreground }]}
              >
                Cancel
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <Modal
        visible={Boolean(qrProfile || qrSubscription)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setQrProfile(null);
          setQrSubscription(null);
        }}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => {
            setQrProfile(null);
            setQrSubscription(null);
          }}
        >
          <Pressable
            style={[
              styles.qrCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 18, 40),
              },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            <View
              style={[
                styles.qrHeader,
                { backgroundColor: `${colors.primary}12` },
              ]}
            >
              <MaterialIcons
                name="qr-code-2"
                size={24}
                color={colors.primary}
              />
              <View style={styles.qrCopy}>
                <Text style={[styles.menuTitle, { color: colors.foreground }]}>
                  {qrSubscription
                    ? "Share full subscription QR"
                    : "Share profile QR"}
                </Text>
                <Text style={[styles.menuSubtitle, { color: colors.muted }]}>
                  {qrSubscription?.name ?? qrProfile?.name}
                </Text>
              </View>
            </View>
            {qrPayload ? (
              <View style={styles.qrImage}>
                <QRCode
                  value={qrPayload}
                  size={236}
                  color="#111827"
                  backgroundColor="#fff"
                  quietZone={8}
                />
              </View>
            ) : (
              <View style={styles.qrLoading}>
                <ActivityIndicator color={colors.primary} />
                <Text style={[styles.menuSubtitle, { color: colors.muted }]}>
                  {qrSubscription
                    ? "Preparing the complete subscription link…"
                    : "Preparing secure profile payload…"}
                </Text>
              </View>
            )}
            <Text style={[styles.qrHint, { color: colors.muted }]}>
              {qrSubscription
                ? "Scan this QR on another phone to add the complete subscription. The receiving phone will fetch all profiles from the provider link."
                : "This QR contains a standard configuration link for compatible VPN clients. Share it only with a trusted recipient."}
            </Text>
            <Pressable
              onPress={() => {
                setQrProfile(null);
                setQrSubscription(null);
              }}
              style={[styles.menuCancel, { borderColor: colors.border }]}
            >
              <Text
                style={[styles.menuCancelText, { color: colors.foreground }]}
              >
                Close
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <Modal
        visible={Boolean(notice)}
        transparent
        animationType="fade"
        onRequestClose={() => setNotice(null)}
      >
        <Pressable style={styles.menuBackdrop} onPress={() => setNotice(null)}>
          <Pressable
            style={[
              styles.noticeCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 18, 40),
              },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.noticeHeader}>
              <View
                style={[
                  styles.noticeIcon,
                  {
                    backgroundColor:
                      notice?.tone === "error"
                        ? `${colors.error}18`
                        : notice?.tone === "success"
                          ? `${colors.success}18`
                          : `${colors.primary}18`,
                  },
                ]}
              >
                <MaterialIcons
                  name={
                    notice?.tone === "error"
                      ? "error-outline"
                      : notice?.tone === "success"
                        ? "check"
                        : "info-outline"
                  }
                  size={25}
                  color={
                    notice?.tone === "error"
                      ? colors.error
                      : notice?.tone === "success"
                        ? colors.success
                        : colors.primary
                  }
                />
              </View>
              <Text
                style={[
                  styles.menuTitle,
                  styles.noticeTitle,
                  { color: colors.foreground },
                ]}
              >
                {notice?.title}
              </Text>
            </View>
            <Text style={[styles.noticeMessage, { color: colors.muted }]}>
              {notice?.message}
            </Text>
            {notice?.skippedReasons?.length ? (
              <Pressable
                onPress={() => setShowSkipped((value) => !value)}
                style={[styles.reasonToggle, { borderColor: colors.border }]}
              >
                <Text
                  style={[styles.reasonToggleText, { color: colors.primary }]}
                >
                  {showSkipped ? "Hide skip reasons" : "View skip reasons"}
                </Text>
                <MaterialIcons
                  name={showSkipped ? "expand-less" : "expand-more"}
                  size={18}
                  color={colors.primary}
                />
              </Pressable>
            ) : null}
            {showSkipped && notice?.skippedReasons ? (
              <ScrollView style={styles.reasonList}>
                {notice.skippedReasons.map((item) => (
                  <View
                    key={`${item.index}-${item.reason}`}
                    style={[
                      styles.reasonRow,
                      { borderTopColor: colors.border },
                    ]}
                  >
                    <Text
                      style={[styles.reasonLabel, { color: colors.foreground }]}
                    >
                      #{item.index} · {item.reason}
                    </Text>
                    <Text
                      style={[styles.reasonDetail, { color: colors.muted }]}
                    >
                      {item.detail}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            ) : null}
            <Pressable
              onPress={() => setNotice(null)}
              style={[styles.menuCancel, { borderColor: colors.border }]}
            >
              <Text
                style={[styles.menuCancelText, { color: colors.foreground }]}
              >
                Done
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, paddingTop: 10 },
  pressed: { opacity: 0.86, transform: [{ scale: 0.985 }] },
  disabledAction: { opacity: 0.42 },

  categoryHeader: { marginBottom: 12 },
  categoryHeaderTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  categoryCopy: { flex: 1, minWidth: 0 },
  categoryTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.2 },
  categorySubtitle: { fontSize: 12, marginTop: 2 },
  categoryActions: { flexDirection: "row", alignItems: "center", gap: 8 },

  changeLegend: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 12,
  },

  selectionBar: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  selectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  selectionSummary: { flex: 1, minWidth: 0 },
  selectionCount: { fontSize: 17, fontWeight: "800", letterSpacing: -0.2 },
  selectionScope: { fontSize: 12, marginTop: 2 },
  selectionClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  selectionActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
  },
  selectionActionButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  selectionActionText: { fontSize: 12, fontWeight: "800" },

  usageCard: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 18,
    marginBottom: 14,
  },
  usageHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  usageIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  usageCopy: { flex: 1, minWidth: 0 },
  usageEyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.2 },
  usageTitle: { fontSize: 16, fontWeight: "800", marginTop: 2 },
  usageSubtitle: { fontSize: 12, marginTop: 2 },
  usagePercentBlock: { alignItems: "flex-end", gap: 3 },
  usageStatusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  usageStatusDot: { width: 6, height: 6, borderRadius: 3 },
  usageStatusText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.6 },
  usagePercent: { fontSize: 18, fontWeight: "800", letterSpacing: -0.3 },
  usagePercentLabel: { fontSize: 11, fontWeight: "600" },
  usageTrack: {
    height: 8,
    borderRadius: 4,
    marginTop: 16,
    overflow: "hidden",
  },
  usageFill: { height: "100%", borderRadius: 4 },
  usageFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 10,
  },
  usageMeta: { fontSize: 12, fontWeight: "600" },
  usageBreakdown: { flexDirection: "row", gap: 10, marginTop: 14 },
  usageBreakdownItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(127,127,127,0.10)",
  },
  usageBreakdownDot: { width: 8, height: 8, borderRadius: 4 },
  usageBreakdownLabel: { fontSize: 12, fontWeight: "600" },
  usageBreakdownValue: {
    marginLeft: "auto",
    fontSize: 13,
    fontWeight: "800",
  },
  usageStateNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 16,
    marginTop: 14,
  },
  usageStateNoteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
  },
  usageEmpty: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 16,
    marginTop: 14,
  },
  usageEmptyText: { flex: 1, fontSize: 12, lineHeight: 17 },

  scanProgressCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  scanProgressHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  scanProgressTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  scanProgressTitle: { fontSize: 14, fontWeight: "800" },
  scanProgressCount: { fontSize: 13, fontWeight: "800" },
  progressTrack: { height: 8, borderRadius: 4, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
  scanProgressHint: { fontSize: 12, lineHeight: 17, marginTop: 10 },

  tip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 20,
    marginTop: 4,
    marginBottom: 8,
  },
  tipText: { flex: 1, fontSize: 12, lineHeight: 18 },

  noticeCard: {
    gap: 12,
    borderRadius: 22,
    borderWidth: 1,
    padding: 14,
  },
  noticeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  noticeTitle: { flex: 1, minWidth: 0 },
  noticeIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeMessage: { fontSize: 13, lineHeight: 19 },

  serverEmpty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 40,
  },
  serverEmptyOrb: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  serverEmptyEyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 1.4 },
  serverEmptyTitle: {
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.5,
    textAlign: "center",
    marginTop: 6,
  },
  serverEmptyBody: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
    marginTop: 8,
    maxWidth: 320,
  },
  serverEmptySteps: { width: "100%", marginTop: 22, gap: 10 },
  serverEmptyStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  serverEmptyStepNo: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  serverEmptyStepCopy: { flex: 1 },
  serverEmptyStepTitle: { fontSize: 14, fontWeight: "800" },
  serverEmptyStepBody: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  serverEmptyDivider: { height: 1, width: "100%", marginVertical: 18 },
  serverEmptyHint: { fontSize: 12, lineHeight: 18, textAlign: "center" },

  emptyActions: { width: "100%", gap: 10, marginTop: 18 },
  emptyActionsHeading: { marginBottom: 2 },
  emptyActionsTitle: { fontSize: 15, fontWeight: "800" },
  emptyActionsSubtitle: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  emptyButtonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  emptyButton: {
    flexGrow: 1,
    flexBasis: 140,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  emptyButtonIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyButtonCopy: { flex: 1, minWidth: 0 },
  emptyButtonText: { fontSize: 14, fontWeight: "800" },
  emptyButtonHint: { fontSize: 11, marginTop: 2 },

  profileTransferAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 8,
  },
  profileTransferIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  profileTransferCopy: { flex: 1 },
  profileTransferTitle: { fontSize: 14, fontWeight: "800" },
  profileTransferSubtitle: { fontSize: 12, marginTop: 2 },

  menuBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(4,8,16,0.55)",
  },
  menuCard: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 34,
  },
  menuHandle: {
    alignSelf: "center",
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: "rgba(127,127,127,0.40)",
    marginBottom: 16,
  },
  menuTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.2 },
  menuSubtitle: { fontSize: 13, marginTop: 4, marginBottom: 14 },
  menuAction: {
    flexBasis: "48%",
    flexGrow: 1,
    gap: 10,
    padding: 14,
    borderRadius: 22,
    backgroundColor: "rgba(127,127,127,0.09)",
  },
  menuActionCopy: { flex: 1 },
  menuActionText: { fontSize: 14, fontWeight: "700" },
  menuActionHint: { fontSize: 12, marginTop: 2 },
  menuCancel: {
    alignItems: "center",
    paddingVertical: 15,
    borderRadius: 18,
    borderWidth: 1,
    marginTop: 8,
  },
  menuCancelText: { fontSize: 13, fontWeight: "800" },

  profilePickerBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(4,8,16,0.55)",
  },
  profilePickerSheet: {
    maxHeight: "82%",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 10,
    paddingHorizontal: 18,
    paddingBottom: 28,
  },
  profilePickerGrip: {
    alignSelf: "center",
    width: 42,
    height: 5,
    borderRadius: 3,
    marginBottom: 14,
    backgroundColor: "rgba(127,127,127,0.40)",
  },
  profilePickerSheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  profilePickerSheetCopy: { flex: 1, minWidth: 0 },
  profilePickerSheetTitle: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  profilePickerSheetSubtitle: { fontSize: 12, marginTop: 2 },
  profilePickerClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  profilePickerScroll: { flexShrink: 1 },
  profilePickerList: { gap: 8, paddingBottom: 8 },
  profilePickerOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  profilePickerOptionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  profilePickerOptionCopy: { flex: 1, minWidth: 0 },
  profilePickerOptionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  profilePickerOptionTitle: { fontSize: 15, fontWeight: "800", flexShrink: 1 },
  profilePickerOptionMeta: { fontSize: 12, marginTop: 3 },

  reasonList: { maxHeight: 320, marginTop: 10 },
  reasonRow: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  reasonLabel: { fontSize: 13, fontWeight: "700" },
  reasonDetail: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  reasonToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    paddingVertical: 8,
  },
  reasonToggleText: { fontSize: 13, fontWeight: "700" },

  qrCard: {
    borderRadius: 28,
    borderWidth: 1,
    padding: 22,
    alignItems: "center",
  },
  qrHeader: { alignItems: "center", marginBottom: 6 },
  qrCopy: { alignItems: "center" },
  qrImage: {
    padding: 14,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    marginVertical: 14,
  },
  qrLoading: {
    width: 200,
    height: 200,
    alignItems: "center",
    justifyContent: "center",
  },
  qrHint: { fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 6 },

  refreshAction: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  refreshActionText: { fontSize: 14, fontWeight: "800" },

  pingAll: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  pingAllText: { fontSize: 13, fontWeight: "800" },
});

const sx = StyleSheet.create({
  hero: {
    borderRadius: 30,
    padding: 20,
    backgroundColor: "rgba(127,127,127,0.06)",
    marginBottom: 14,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  heroCopy: { flex: 1, minWidth: 0 },
  eyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 1.4 },
  heroTitle: {
    fontSize: 26,
    fontWeight: "800",
    letterSpacing: -0.6,
    marginTop: 3,
  },
  heroCaption: { fontSize: 11, marginTop: 3 },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  actionCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  addCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  statRow: { flexDirection: "row", gap: 10, marginTop: 18 },
  statTile: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  statValue: {
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.2,
    marginTop: 5,
  },
  statLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.3 },

  rail: { gap: 10, paddingVertical: 4, paddingRight: 4 },
  railCard: {
    width: 142,
    borderRadius: 22,
    borderWidth: 1,
    padding: 14,
    gap: 2,
  },
  railIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  railTitle: { fontSize: 14, fontWeight: "800" },
  railSub: { fontSize: 11, fontWeight: "600" },
  railOptions: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  railMore: {
    width: 64,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },

  segmented: {
    flexDirection: "row",
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    marginBottom: 14,
  },
  utilityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    borderRadius: 999,
  },
  segmentText: { fontSize: 12, fontWeight: "800" },

  card: { borderRadius: 26, padding: 16, marginBottom: 12 },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  cardCopy: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { fontSize: 14, fontWeight: "800", letterSpacing: -0.1, flexShrink: 1 },
  meta: { fontSize: 11, marginTop: 2 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  chipText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  description: { fontSize: 13, lineHeight: 18, marginTop: 12 },
  note: { fontSize: 12, marginTop: 8 },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerNote: { flex: 1, fontSize: 12, fontWeight: "600" },
  footerButtons: { flexDirection: "row", gap: 8 },
  textButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  textButtonText: { fontSize: 12, fontWeight: "800" },

  menuGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 6,
  },
});
