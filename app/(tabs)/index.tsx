import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { DashboardView } from "@/components/dashboard-view";
import { ScreenContainer } from "@/components/screen-container";
import { useTabContentPadding } from "@/components/tab-content-inset";
import { useColors } from "@/hooks/use-colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import {
  describeDiagnosticForUser,
  formatDiagnosticTimestamp,
  sanitizeDiagnosticMessage,
} from "@/lib/vpn/diagnostic-logs";
import { useGhostMode } from "@/lib/vpn/use-ghost";
import { useVpn, useVpnRuntime } from "@/lib/vpn/VpnProvider";
import {
  connectionTone,
  pingTone,
  statusTone,
  trafficTone,
} from "@/lib/vpn/status-palette";
import { formatError } from "@/shared/_core/errors";

function FirstRun() {
  const colors = useColors();
  const choice = (
    icon: keyof typeof MaterialIcons.glyphMap,
    title: string,
    body: string,
    tag: string,
    path: string,
    highlighted: boolean,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={() => router.push(path as never)}
      style={({ pressed }) => [
        styles.choice,
        {
          backgroundColor: highlighted ? `${colors.primary}12` : colors.surface,
          borderColor: highlighted ? `${colors.primary}55` : colors.border,
        },
        pressed && styles.pressed,
      ]}
    >
      <View
        style={[styles.choiceIcon, { backgroundColor: `${colors.primary}18` }]}
      >
        <MaterialIcons name={icon} size={24} color={colors.primary} />
      </View>
      <View style={styles.choiceCopy}>
        <Text style={[styles.choiceTitle, { color: colors.foreground }]}>
          {title}
        </Text>
        <Text style={[styles.choiceBody, { color: colors.muted }]}>{body}</Text>
        <Text style={[styles.choiceTag, { color: colors.primary }]}>{tag}</Text>
      </View>
      <View
        style={[
          styles.choiceArrow,
          {
            backgroundColor: highlighted
              ? `${colors.primary}18`
              : colors.background,
          },
        ]}
      >
        <MaterialIcons name="arrow-forward" size={18} color={colors.primary} />
      </View>
    </Pressable>
  );
  return (
    <View style={styles.firstRun}>
      <View
        style={[
          styles.firstRunHero,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <View
          style={[
            styles.firstRunLogo,
            { backgroundColor: `${colors.primary}14` },
          ]}
        >
          <MaterialIcons name="shield" size={30} color={colors.primary} />
        </View>
        <Text style={[styles.firstRunKicker, { color: colors.primary }]}>
          PRIVATE CONNECTION
        </Text>
        <Text style={[styles.firstRunTitle, { color: colors.foreground }]}>
          Your private route starts here
        </Text>
        <Text style={[styles.firstRunBody, { color: colors.muted }]}>
          Add a server source to connect securely. Your credentials stay
          encrypted on this device.
        </Text>
      </View>
      <View style={styles.firstRunSectionHeading}>
        <Text
          style={[styles.firstRunSectionTitle, { color: colors.foreground }]}
        >
          Choose a starting point
        </Text>
        <Text style={[styles.firstRunSectionBody, { color: colors.muted }]}>
          You can always add more servers later.
        </Text>
      </View>
      {choice(
        "link",
        "Add subscription",
        "Paste or scan a provider link and manage every profile in one place.",
        "RECOMMENDED",
        "/subscription",
        true,
      )}
      {choice(
        "add-link",
        "Manual import",
        "Import a link, JSON file, or server QR code.",
        "SINGLE SERVER",
        "/import",
        false,
      )}
      <View
        style={[
          styles.trust,
          {
            backgroundColor: `${colors.primary}0A`,
            borderColor: `${colors.primary}20`,
          },
        ]}
      >
        <MaterialIcons name="verified-user" size={19} color={colors.primary} />
        <Text style={[styles.trustText, { color: colors.muted }]}>
          No account is required. Credentials, UUIDs and subscription URLs are
          kept locally and never sent to Baryo.
        </Text>
      </View>
    </View>
  );
}

type Notice = { title: string; message: string; tone: "ok" | "error" };

export default function HomeScreen() {
  const colors = useColors();
  const scheme = (useColorScheme() ?? "light") as "light" | "dark";
  const {
    loaded,
    selectedProfile,
    connect,
    disconnect,
    settings,
    test,
    smartPause,
    startSmartPause,
    cancelSmartPause,
  } = useVpn();
  const { status, logs, logsLoaded, clearLogs } = useVpnRuntime();
  const insets = useSafeAreaInsets();
  const tabContentPadding = useTabContentPadding();
  const ghost = useGhostMode();
  const [busy, setBusy] = useState(false);
  const [smartPauseBusy, setSmartPauseBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [diagnosticsTab, setDiagnosticsTab] = useState<"overview" | "logs">(
    "overview",
  );
  const [logFilter, setLogFilter] = useState<"all" | "error" | "warn" | "info">(
    "all",
  );
  const [logsCopied, setLogsCopied] = useState(false);
  const disconnecting = status.state === "disconnecting" || status.stopPending;
  const connected = status.state === "connected" && !disconnecting;
  const connecting = status.state === "connecting" && !disconnecting;
  const { visibleLogs, logCounts } = useMemo(() => {
    const counts = {
      all: logs.length,
      error: 0,
      warn: 0,
      info: 0,
    };
    for (const entry of logs) {
      if (entry.level === "error") counts.error += 1;
      else if (entry.level === "warn") counts.warn += 1;
      else if (entry.level === "info") counts.info += 1;
    }
    const filtered =
      logFilter === "all"
        ? logs
        : logs.filter((entry) => entry.level === logFilter);
    return {
      visibleLogs: filtered
        .slice()
        .sort((left, right) => right.timestamp - left.timestamp),
      logCounts: counts,
    };
  }, [logFilter, logs]);

  const copyVisibleLogs = async () => {
    const text = visibleLogs
      .map(
        (entry) =>
          `${formatDiagnosticTimestamp(entry.timestamp)}  ${entry.level.toUpperCase()}  ${sanitizeDiagnosticMessage(entry.message)}`,
      )
      .join("\n");
    try {
      await Clipboard.setStringAsync(text || "No logs in this filter.");
      setLogsCopied(true);
      setTimeout(() => setLogsCopied(false), 1800);
    } catch {
      setNotice({
        title: "Could not copy logs",
        message: "Clipboard access is unavailable on this device.",
        tone: "error",
      });
    }
  };

  const testSelectedServer = useCallback(async () => {
    if (!selectedProfile || testing) return;
    try {
      setTesting(true);
      const ping = await test(selectedProfile);
      setNotice({
        title: "Server test complete",
        message: ping
          ? `${selectedProfile.name} responded in ${ping} ms.`
          : "The server configuration was checked, but no latency value was returned.",
        tone: "ok",
      });
    } catch (error) {
      setNotice({
        title: "Server test failed",
        message: formatError(error, "NETWORK"),
        tone: "error",
      });
    } finally {
      setTesting(false);
    }
  }, [selectedProfile, test, testing]);

  const toggleConnection = useCallback(async () => {
    try {
      setBusy(true);
      // Haptics must never delay or reject the connection lifecycle.
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => undefined,
      );
      if (connected || connecting) await disconnect();
      else if (!disconnecting) await connect();
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => undefined);
    } catch (error) {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error,
      ).catch(() => undefined);
      setNotice({
        title: "Connection unavailable",
        message: formatError(error, "VPN_RUNTIME"),
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  }, [connect, connected, connecting, disconnect, disconnecting]);
  const handleToggleConnection = useCallback(
    () => void toggleConnection(),
    [toggleConnection],
  );
  const handleTestServer = useCallback(
    () => void testSelectedServer(),
    [testSelectedServer],
  );
  const openDiagnostics = useCallback(() => setDiagnosticsOpen(true), []);
  const handleStartSmartPause = useCallback(
    async (minutes: 5 | 10 | 20 | 30) => {
      if (smartPauseBusy) return;
      setSmartPauseBusy(true);
      try {
        await startSmartPause(minutes);
        setNotice({
          title: "Smart Pause enabled",
          message: `VPN paused for ${minutes} minutes and will resume automatically.`,
          tone: "ok",
        });
      } catch (error) {
        const rawMessage = formatError(error, "VPN_RUNTIME");
        const exactAlarmPermission =
          rawMessage.toLowerCase().includes("alarms & reminders") ||
          rawMessage.toLowerCase().includes("exact alarm");
        setNotice({
          title: exactAlarmPermission
            ? "Allow Alarms & reminders"
            : "Smart Pause unavailable",
          message: exactAlarmPermission
            ? "Android settings opened. Enable Alarms & reminders for Baryo VPN, return to the app, then tap Smart Pause again. Your VPN stays connected until the pause is successfully scheduled."
            : rawMessage,
          tone: "error",
        });
      } finally {
        setSmartPauseBusy(false);
      }
    },
    [smartPauseBusy, startSmartPause],
  );
  const handleCancelSmartPause = useCallback(async () => {
    if (smartPauseBusy) return;
    setSmartPauseBusy(true);
    try {
      await cancelSmartPause();
      setNotice({
        title: "Smart Pause cancelled",
        message: "The automatic resume timer was removed.",
        tone: "ok",
      });
    } catch (error) {
      setNotice({
        title: "Could not cancel Smart Pause",
        message: formatError(error, "VPN_RUNTIME"),
        tone: "error",
      });
    } finally {
      setSmartPauseBusy(false);
    }
  }, [cancelSmartPause, smartPauseBusy]);

  const trafficLive = connected && status.trafficAvailable;
  const trafficWarning = logs.find(
    (item) =>
      item.level === "warn" &&
      item.message.toLowerCase().includes("traffic counters"),
  );
  const diagnostics: {
    icon: keyof typeof MaterialIcons.glyphMap;
    label: string;
    value: string;
    tone: string;
  }[] = [
    {
      icon: connected
        ? "check-circle"
        : disconnecting
          ? "sync"
          : status.state === "error"
            ? "error-outline"
            : "radio-button-unchecked",
      label: "Connection",
      value: connected
        ? "Connected"
        : disconnecting
          ? "Disconnecting"
          : connecting
            ? "Connecting"
            : status.state === "error"
              ? "Needs attention"
              : "Not connected",
      tone: connectionTone(
        status.state === "error"
          ? "error"
          : connected
            ? "connected"
            : connecting
              ? "connecting"
              : disconnecting
                ? "disconnecting"
                : "idle",
        scheme,
      ),
    },
    {
      icon: "monitor-heart",
      label: "Server status",
      value:
        selectedProfile?.lastPing !== undefined
          ? "Responding"
          : selectedProfile?.lastPingError
            ? "No recent response"
            : "Not checked yet",
      tone: pingTone(
        typeof selectedProfile?.lastPing === "number"
          ? selectedProfile.lastPing
          : undefined,
        Boolean(selectedProfile?.lastPingError),
        scheme,
      ),
    },
    {
      icon: settings.mode === "vpn" ? "devices" : "apps",
      label: "Coverage",
      value: settings.mode === "vpn" ? "Whole device" : "Selected apps",
      tone: statusTone("purple", scheme),
    },
    {
      icon: "visibility-off",
      label: "Privacy mode",
      value: ghost.enabled ? "On" : "Off",
      tone: ghost.enabled
        ? statusTone("success", scheme)
        : statusTone("neutral", scheme),
    },
    {
      icon: trafficLive ? "update" : "hourglass-empty",
      label: "Activity",
      value: trafficLive
        ? "Active now"
        : connected
          ? "Waiting for activity"
          : "Available after connecting",
      tone: trafficTone(trafficLive, connected, scheme),
    },
  ];

  return (
    <ScreenContainer className="flex-1" containerClassName="bg-background">
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabContentPadding },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {Platform.OS !== "android" && (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: `${colors.warning}18`,
                borderColor: `${colors.warning}38`,
              },
            ]}
          >
            <MaterialIcons name="android" size={18} color={colors.warning} />
            <Text style={[styles.bannerText, { color: colors.foreground }]}>
              Preview mode only. Use the installed Android release for a real
              Xray connection.
            </Text>
          </View>
        )}
        {status.state === "error" && selectedProfile && (
          <Pressable
            onPress={() => router.push("/activity" as never)}
            style={({ pressed }) => [
              styles.banner,
              {
                backgroundColor: `${colors.error}12`,
                borderColor: `${colors.error}38`,
              },
              pressed && styles.pressed,
            ]}
          >
            <MaterialIcons
              name="error-outline"
              size={18}
              color={colors.error}
            />
            <Text style={[styles.bannerText, { color: colors.foreground }]}>
              {status.error || "Connection needs attention. Open Activity."}
            </Text>
            <MaterialIcons
              name="chevron-right"
              size={20}
              color={colors.error}
            />
          </Pressable>
        )}
        <DashboardView
          selectedProfile={selectedProfile}
          status={status}
          settings={settings}
          busy={busy}
          smartPauseBusy={smartPauseBusy}
          testing={testing}
          ghostBusy={ghost.busy}
          onToggleConnection={handleToggleConnection}
          onTestServer={handleTestServer}
          onToggleGhost={ghost.toggle}
          onOpenDiagnostics={openDiagnostics}
          smartPause={smartPause}
          onStartSmartPause={(minutes) => void handleStartSmartPause(minutes)}
          onCancelSmartPause={() => void handleCancelSmartPause()}
          hydrating={!loaded}
          firstRun={<FirstRun />}
        />
        {loaded ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Hotspot Gateway"
            onPress={() => router.push("/hotspot" as never)}
            style={({ pressed }) => [
              styles.hotspotCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
              pressed && styles.pressed,
            ]}
          >
            <View
              style={[
                styles.hotspotIcon,
                { backgroundColor: `${colors.primary}18` },
              ]}
            >
              <MaterialIcons
                name="wifi-tethering"
                size={24}
                color={colors.primary}
              />
            </View>
            <View style={styles.choiceCopy}>
              <Text style={[styles.choiceTitle, { color: colors.foreground }]}>
                Hotspot Gateway
              </Text>
              <Text style={[styles.choiceBody, { color: colors.muted }]}>
                Share the protected route with trusted hotspot clients through
                SOCKS5 or HTTP.
              </Text>
              <Text style={[styles.choiceTag, { color: colors.primary }]}>
                NEW · MANUAL CLIENT PROXY
              </Text>
            </View>
            <MaterialIcons
              name="arrow-forward"
              size={20}
              color={colors.primary}
            />
          </Pressable>
        ) : null}
      </ScrollView>

      <Modal
        visible={diagnosticsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setDiagnosticsOpen(false)}
      >
        <View
          style={[
            styles.backdrop,
            { paddingBottom: Math.max(insets.bottom + 10, 18) },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss quick diagnostics"
            style={StyleSheet.absoluteFill}
            onPress={() => setDiagnosticsOpen(false)}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 16, 26),
              },
            ]}
          >
            <View style={styles.sheetGrip} />
            <View style={styles.sheetHeading}>
              <View
                style={[
                  styles.sheetIcon,
                  { backgroundColor: `${colors.primary}16` },
                ]}
              >
                <MaterialIcons
                  name="monitor-heart"
                  size={20}
                  color={colors.primary}
                />
              </View>
              <View style={styles.sheetHeadingCopy}>
                <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
                  Connection status
                </Text>
                <Text style={[styles.sheetBody, { color: colors.muted }]}>
                  A simple summary of your connection
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.diagnosticsTabs,
                { backgroundColor: colors.background },
              ]}
            >
              {(
                [
                  ["overview", "Status", "monitor-heart"],
                  ["logs", `Logs (${logs.length})`, "receipt-long"],
                ] as const
              ).map(([tab, label, icon]) => {
                const active = diagnosticsTab === tab;
                return (
                  <Pressable
                    key={tab}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setDiagnosticsTab(tab)}
                    style={[
                      styles.diagnosticsTab,
                      active && { backgroundColor: colors.surface },
                    ]}
                  >
                    <MaterialIcons
                      name={icon}
                      size={16}
                      color={active ? colors.primary : colors.muted}
                    />
                    <Text
                      style={[
                        styles.diagnosticsTabText,
                        { color: active ? colors.foreground : colors.muted },
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {diagnosticsTab === "overview" ? (
              <>
                <ScrollView
                  style={styles.sheetScroll}
                  contentContainerStyle={styles.sheetScrollContent}
                  showsVerticalScrollIndicator={false}
                >
                  {diagnostics.map((item) => (
                    <View
                      key={item.label}
                      style={[
                        styles.diagRow,
                        { borderBottomColor: colors.border },
                      ]}
                    >
                      <View
                        style={[
                          styles.diagIcon,
                          { backgroundColor: `${item.tone}14` },
                        ]}
                      >
                        <MaterialIcons
                          name={item.icon}
                          size={17}
                          color={item.tone}
                        />
                      </View>
                      <Text style={[styles.diagLabel, { color: colors.muted }]}>
                        {item.label}
                      </Text>
                      <Text
                        style={[styles.diagValue, { color: colors.foreground }]}
                        numberOfLines={2}
                      >
                        {item.value}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
                {settings.mode === "proxy" && (
                  <Text
                    style={[
                      styles.proxyHint,
                      {
                        color: colors.muted,
                        backgroundColor: `${colors.primary}0C`,
                      },
                    ]}
                  >
                    Selected apps use this connection only when configured to do
                    so. To include the whole phone, choose Whole device in
                    Settings.
                  </Text>
                )}
                {connected && !trafficLive && trafficWarning ? (
                  <Text style={[styles.metricsHint, { color: colors.warning }]}>
                    {describeDiagnosticForUser(trafficWarning.message, "warn")}
                  </Text>
                ) : null}
              </>
            ) : (
              <View style={styles.logPanel}>
                <View style={styles.logFilters}>
                  {(
                    [
                      ["all", "All"],
                      ["error", "Problems"],
                      ["warn", "Warnings"],
                      ["info", "Updates"],
                    ] as const
                  ).map(([filter, title]) => {
                    const active = logFilter === filter;
                    return (
                      <Pressable
                        key={filter}
                        accessibilityRole="button"
                        accessibilityLabel={`${title}: ${logCounts[filter]}`}
                        accessibilityState={{ selected: active }}
                        onPress={() => setLogFilter(filter)}
                        style={[
                          styles.logFilter,
                          {
                            backgroundColor: active
                              ? `${colors.primary}18`
                              : colors.background,
                            borderColor: active
                              ? `${colors.primary}55`
                              : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.logFilterText,
                            { color: active ? colors.primary : colors.muted },
                          ]}
                        >
                          {title} {logCounts[filter]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.logToolbar}>
                  <View style={styles.logLiveLabel}>
                    <View
                      style={[
                        styles.logLiveDot,
                        {
                          backgroundColor: connected
                            ? colors.success
                            : colors.muted,
                        },
                      ]}
                    />
                    <Text style={[styles.logMeta, { color: colors.muted }]}>
                      {logsLoaded
                        ? `${logs.length} recent updates · newest first`
                        : "Loading recent updates…"}
                    </Text>
                  </View>
                  <View style={styles.logActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Copy redacted logs"
                      onPress={() => void copyVisibleLogs()}
                      style={styles.logAction}
                    >
                      <MaterialIcons
                        name={logsCopied ? "check" : "content-copy"}
                        size={16}
                        color={logsCopied ? colors.success : colors.primary}
                      />
                      <Text
                        style={[
                          styles.logActionText,
                          {
                            color: logsCopied ? colors.success : colors.primary,
                          },
                        ]}
                      >
                        {logsCopied ? "Copied" : "Copy"}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear recent activity"
                      onPress={() =>
                        Alert.alert(
                          "Clear recent activity?",
                          "This removes recent connection updates from this phone.",
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Clear activity",
                              style: "destructive",
                              onPress: clearLogs,
                            },
                          ],
                        )
                      }
                      style={styles.logAction}
                    >
                      <MaterialIcons
                        name="delete-sweep"
                        size={17}
                        color={colors.muted}
                      />
                    </Pressable>
                  </View>
                </View>
                <FlatList
                  data={visibleLogs}
                  keyExtractor={(entry) => entry.id}
                  renderItem={({ item: entry }) => {
                    const tone =
                      entry.level === "error"
                        ? colors.error
                        : entry.level === "warn"
                          ? colors.warning
                          : colors.primary;
                    return (
                      <View
                        style={[
                          styles.logEntry,
                          {
                            backgroundColor: colors.background,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View style={styles.logEntryTop}>
                          <View style={styles.logEntryLevel}>
                            <MaterialIcons
                              name={
                                entry.level === "error"
                                  ? "error-outline"
                                  : entry.level === "warn"
                                    ? "warning-amber"
                                    : "info-outline"
                              }
                              size={14}
                              color={tone}
                            />
                            <Text
                              style={[styles.logLevelText, { color: tone }]}
                            >
                              {entry.level === "error"
                                ? "PROBLEM"
                                : entry.level === "warn"
                                  ? "NOTICE"
                                  : "UPDATE"}
                            </Text>
                          </View>
                          <Text
                            style={[styles.logTime, { color: colors.muted }]}
                          >
                            {formatDiagnosticTimestamp(entry.timestamp)}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.logMessage,
                            { color: colors.foreground },
                          ]}
                          numberOfLines={2}
                          ellipsizeMode="tail"
                        >
                          {describeDiagnosticForUser(
                            entry.message,
                            entry.level,
                          )}
                        </Text>
                      </View>
                    );
                  }}
                  ListEmptyComponent={
                    <View style={styles.logEmpty}>
                      {logsLoaded ? (
                        <MaterialIcons
                          name="receipt-long"
                          size={28}
                          color={colors.muted}
                        />
                      ) : (
                        <ActivityIndicator color={colors.primary} />
                      )}
                      <Text
                        style={[
                          styles.logEmptyTitle,
                          { color: colors.foreground },
                        ]}
                      >
                        {!logsLoaded
                          ? "Getting your recent activity…"
                          : logs.length
                            ? "No updates in this group"
                            : "No recent activity yet"}
                      </Text>
                      <Text style={[styles.logMeta, { color: colors.muted }]}>
                        {!logsLoaded
                          ? "This should only take a moment."
                          : logs.length
                            ? "Choose a different group to see more."
                            : "Connect or run a check to see updates here."}
                      </Text>
                    </View>
                  }
                  style={styles.logList}
                  contentContainerStyle={styles.logListContent}
                  showsVerticalScrollIndicator
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled
                  initialNumToRender={8}
                  maxToRenderPerBatch={12}
                  windowSize={7}
                  removeClippedSubviews={false}
                  maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
                />
              </View>
            )}
            <Pressable
              onPress={() => setDiagnosticsOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close quick diagnostics"
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: colors.primary },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.buttonText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(notice)}
        transparent
        animationType="fade"
        onRequestClose={() => setNotice(null)}
      >
        <Pressable
          style={[styles.backdrop, styles.center]}
          onPress={() => setNotice(null)}
        >
          <Pressable
            style={[
              styles.dialog,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            {(() => {
              const tone =
                notice?.tone === "ok" ? colors.success : colors.error;
              return (
                <View
                  style={[styles.dialogIcon, { backgroundColor: `${tone}18` }]}
                >
                  <MaterialIcons
                    name={
                      notice?.tone === "ok" ? "check-circle" : "error-outline"
                    }
                    size={28}
                    color={tone}
                  />
                </View>
              );
            })()}
            <Text
              style={[
                styles.sheetTitle,
                { color: colors.foreground, textAlign: "center" },
              ]}
            >
              {notice?.title}
            </Text>
            <Text
              style={[
                styles.sheetBody,
                { color: colors.muted, textAlign: "center" },
              ]}
            >
              {notice?.message}
            </Text>
            <Pressable
              onPress={() => setNotice(null)}
              style={[styles.button, { backgroundColor: colors.primary }]}
            >
              <Text style={styles.buttonText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, paddingBottom: 40 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },
  banner: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    marginBottom: 12,
    padding: 12,
  },
  bannerText: { flex: 1, fontSize: 11, fontWeight: "700", lineHeight: 16 },
  firstRun: { gap: 12, marginTop: 18 },
  firstRunHero: {
    alignItems: "center",
    borderRadius: 26,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 22,
  },
  firstRunHeroTop: { alignItems: "center", flexDirection: "row", gap: 13 },
  firstRunLogo: {
    alignItems: "center",
    borderRadius: 22,
    height: 58,
    justifyContent: "center",
    marginBottom: 12,
    width: 58,
  },
  firstRunHeroMeta: { flex: 1, gap: 4, minWidth: 0 },
  firstRunKicker: { fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  firstRunMeta: { fontSize: 11, fontWeight: "600" },
  firstRunTitle: {
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: -0.7,
    marginTop: 7,
    textAlign: "center",
  },
  firstRunBody: {
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 18,
    marginTop: 8,
    textAlign: "center",
  },
  firstRunSectionHeading: { gap: 4, marginTop: 8, paddingHorizontal: 2 },
  firstRunSectionTitle: {
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: -0.2,
  },
  firstRunSectionBody: { fontSize: 11, fontWeight: "600" },
  choiceArrow: {
    alignItems: "center",
    borderRadius: 14,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  choice: {
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: "row",
    gap: 14,
    minHeight: 78,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  choiceIcon: {
    alignItems: "center",
    borderRadius: 16,
    height: 46,
    justifyContent: "center",
    width: 46,
  },
  hotspotCard: {
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    marginTop: 24,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  hotspotIcon: {
    alignItems: "center",
    borderRadius: 15,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  choiceCopy: { flex: 1, minWidth: 0 },
  choiceTitle: { fontSize: 14, fontWeight: "800" },
  choiceBody: { fontSize: 11, fontWeight: "500", lineHeight: 16, marginTop: 3 },
  choiceTag: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.8,
    marginTop: 8,
  },
  trust: {
    alignItems: "flex-start",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 14,
  },
  trustText: { flex: 1, fontSize: 11, fontWeight: "500", lineHeight: 17 },
  backdrop: {
    backgroundColor: "#00000088",
    flex: 1,
    justifyContent: "flex-end",
  },
  center: { alignItems: "center", justifyContent: "center", padding: 24 },
  sheet: {
    height: "92%",
    maxHeight: "92%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    flexDirection: "column",
    paddingHorizontal: 22,
    paddingTop: 12,
  },
  sheetGrip: {
    alignSelf: "center",
    backgroundColor: "#8B91A033",
    borderRadius: 4,
    height: 4,
    marginBottom: 16,
    width: 38,
  },
  sheetHeading: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    marginBottom: 8,
  },
  sheetIcon: {
    alignItems: "center",
    borderRadius: 14,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  sheetHeadingCopy: { flex: 1, minWidth: 0 },
  sheetScroll: { flex: 1, minHeight: 0 },
  sheetScrollContent: { paddingBottom: 4 },
  diagnosticsTabs: {
    borderRadius: 14,
    flexDirection: "row",
    gap: 4,
    marginBottom: 10,
    padding: 4,
  },
  diagnosticsTab: {
    alignItems: "center",
    borderRadius: 11,
    flex: 1,
    flexDirection: "row",
    gap: 7,
    justifyContent: "center",
    minHeight: 38,
    paddingHorizontal: 6,
  },
  diagnosticsTabText: { fontSize: 11, fontWeight: "800" },
  logPanel: { flex: 1, minHeight: 0 },
  logFilters: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    paddingBottom: 9,
  },
  logFilter: {
    alignItems: "center",
    borderRadius: 18,
    borderWidth: 1,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 4,
    paddingVertical: 7,
  },
  logFilterText: { fontSize: 9, fontWeight: "800", textAlign: "center" },
  logToolbar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  logLiveLabel: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 6,
    minWidth: 0,
  },
  logLiveDot: { borderRadius: 5, height: 7, width: 7 },
  logMeta: { fontSize: 10, fontWeight: "600" },
  logActions: { alignItems: "center", flexDirection: "row", gap: 6 },
  logAction: { alignItems: "center", flexDirection: "row", gap: 4, padding: 5 },
  logActionText: { fontSize: 10, fontWeight: "800" },
  logList: { flex: 1, minHeight: 0 },
  logListContent: { gap: 6, paddingBottom: 6 },
  logEntry: {
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
    minHeight: 54,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  logEntryTop: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  logEntryLevel: { alignItems: "center", flexDirection: "row", gap: 5 },
  logLevelText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.6 },
  logTime: { fontSize: 10, fontWeight: "600" },
  logMessage: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 14,
  },
  logEmpty: {
    alignItems: "center",
    gap: 7,
    justifyContent: "center",
    padding: 24,
  },
  logEmptyTitle: { fontSize: 12, fontWeight: "800", textAlign: "center" },
  dialog: {
    alignItems: "center",
    borderRadius: 26,
    borderWidth: 1,
    maxWidth: 380,
    padding: 24,
    width: "100%",
  },
  dialogIcon: {
    alignItems: "center",
    borderRadius: 18,
    height: 56,
    justifyContent: "center",
    marginBottom: 14,
    width: 56,
  },
  sheetTitle: { fontSize: 17, fontWeight: "900" },
  sheetBody: { fontSize: 12, fontWeight: "600", lineHeight: 17, marginTop: 6 },
  diagRow: {
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    paddingVertical: 11,
  },
  diagIcon: {
    alignItems: "center",
    borderRadius: 10,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  diagLabel: { fontSize: 11, fontWeight: "700", width: 96 },
  diagValue: { flex: 1, fontSize: 11, fontWeight: "800", textAlign: "right" },
  proxyHint: {
    borderRadius: 12,
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 10,
    overflow: "hidden",
    padding: 11,
  },
  metricsHint: {
    fontSize: 10,
    fontWeight: "700",
    lineHeight: 15,
    marginTop: 8,
  },
  button: {
    alignItems: "center",
    alignSelf: "stretch",
    borderRadius: 14,
    marginTop: 12,
    paddingVertical: 13,
  },
  buttonText: { color: "#fff", fontSize: 12, fontWeight: "900" },
});
