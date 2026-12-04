import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Clipboard from "expo-clipboard";
import { useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { EmptyCard } from "@/components/baryo-ui";
import { ScreenContainer } from "@/components/screen-container";
import { useTabContentPadding } from "@/components/tab-content-inset";
import { useColors } from "@/hooks/use-colors";
import { useVpnRuntime } from "@/lib/vpn/VpnProvider";
import { prepareDiagnosticLog } from "@/lib/vpn/diagnostics";
import type { ConnectionLog } from "@/lib/vpn/types";
import { ERROR_CATALOG, type ErrorCategory } from "@/shared/_core/errors";

type Filter = "all" | ConnectionLog["level"];
type ViewMode = "events" | "catalog";

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = value / 1024;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024;
    index += 1;
  }
  return `${amount >= 100 ? amount.toFixed(0) : amount.toFixed(1)} ${units[index]}`;
}

function formatRate(value: number) {
  return `${formatBytes(Math.max(0, value))}/s`;
}

function formatAge(timestamp: number) {
  if (!timestamp) return "Waiting for first sample";
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 2) return "Updated just now";
  if (seconds < 60) return `Updated ${seconds}s ago`;
  return `Updated ${Math.floor(seconds / 60)}m ago`;
}

export default function ActivityScreen() {
  const colors = useColors();
  const tabContentPadding = useTabContentPadding();
  const { logs, status, clearLogs } = useVpnRuntime();
  const [filter, setFilter] = useState<Filter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("events");
  const [category, setCategory] = useState<ErrorCategory | "all">("all");

  const liveLogs = useMemo(() => {
    const runtimeError =
      status.state === "error" && status.error
        ? [
            {
              id: `runtime-${status.startedAt}-${status.error}`,
              timestamp:
                status.trafficSampledAt || status.startedAt || Date.now(),
              level: "error" as const,
              message: status.error,
            },
          ]
        : [];
    const unique = new Map<string, ConnectionLog>();
    [...runtimeError, ...logs].forEach((entry) => unique.set(entry.id, entry));
    return [...unique.values()].sort((a, b) => b.timestamp - a.timestamp);
  }, [
    logs,
    status.error,
    status.startedAt,
    status.state,
    status.trafficSampledAt,
  ]);

  const preparedLogs = useMemo(
    () => liveLogs.map(prepareDiagnosticLog),
    [liveLogs],
  );
  const filteredLogs = useMemo(
    () =>
      filter === "all"
        ? preparedLogs
        : preparedLogs.filter((item) => item.level === filter),
    [filter, preparedLogs],
  );
  const counts = useMemo(
    () => ({
      all: liveLogs.length,
      info: liveLogs.filter((item) => item.level === "info").length,
      warn: liveLogs.filter((item) => item.level === "warn").length,
      error: liveLogs.filter((item) => item.level === "error").length,
    }),
    [liveLogs],
  );
  const catalog = useMemo(
    () =>
      Object.entries(ERROR_CATALOG).filter(
        ([key]) => category === "all" || key === category,
      ) as [ErrorCategory, (typeof ERROR_CATALOG)[ErrorCategory]][],
    [category],
  );
  const copyLogs = async () => {
    const text = filteredLogs
      .map(
        (item) =>
          `[${new Date(item.timestamp).toISOString()}] ${item.level.toUpperCase()} ${item.message}`,
      )
      .join("\n");
    await Clipboard.setStringAsync(text || "No filtered events.");
  };

  const stateMeta = {
    connected: {
      label: "Protected",
      color: colors.success,
      icon: "verified-user",
    },
    connecting: { label: "Connecting", color: colors.warning, icon: "sync" },
    disconnecting: {
      label: "Disconnecting",
      color: colors.warning,
      icon: "sync",
    },
    error: {
      label: "Needs attention",
      color: colors.error,
      icon: "error-outline",
    },
    disconnected: {
      label: "Standby",
      color: colors.muted,
      icon: "pause-circle-outline",
    },
  }[status.stopPending ? "disconnecting" : status.state];
  const icon = {
    info: "check-circle-outline",
    warn: "warning-amber",
    error: "error-outline",
  } as const;
  const tint = {
    info: colors.success,
    warn: colors.warning,
    error: colors.error,
  } as const;

  return (
    <ScreenContainer className="flex-1">
      <View style={[styles.heroShell, { backgroundColor: `${colors.surface}E8`, borderColor: colors.border }]}>
        <View style={styles.heroGlowOne} />
        <View style={styles.heroGlowTwo} />
        <View style={styles.topHeader}>
          <View style={styles.headerCopy}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>DIAGNOSTICS CENTER</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Activity</Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>Live connection health, recovery signals and sanitized runtime events.</Text>
          </View>
          <View style={[styles.activityBadge, { backgroundColor: `${stateMeta.color}18`, borderColor: `${stateMeta.color}35` }]}>
            <MaterialIcons name={stateMeta.icon as never} size={21} color={stateMeta.color} />
            <Text style={[styles.activityBadgeValue, { color: stateMeta.color }]}>{counts.all}</Text>
            <Text style={[styles.activityBadgeLabel, { color: colors.muted }]}>EVENTS</Text>
          </View>
        </View>
        <View style={[styles.heroFooter, { borderTopColor: colors.border }]}>
          <View style={styles.heroStateLine}>
            <View style={[styles.liveDot, { backgroundColor: stateMeta.color }]} />
            <Text style={[styles.heroStateText, { color: colors.muted }]}>{stateMeta.label} · {status.profileName || "No active profile"}</Text>
          </View>
          {viewMode === "events" && logs.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear recent activity"
              onPress={clearLogs}
              style={({ pressed }) => [styles.clear, { borderColor: colors.border, backgroundColor: `${colors.background}B8` }, pressed && styles.pressed]}
            >
              <MaterialIcons name="delete-sweep" size={16} color={colors.muted} />
              <Text style={[styles.clearText, { color: colors.foreground }]}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={[styles.modeTabs, { backgroundColor: `${colors.background}80`, borderColor: colors.border }]}>
          {(["events", "catalog"] as const).map((mode) => (
            <Pressable key={mode} onPress={() => setViewMode(mode)} style={[styles.modeTab, viewMode === mode && { backgroundColor: colors.primary }]}>
              <MaterialIcons name={mode === "events" ? "timeline" : "error-outline"} size={17} color={viewMode === mode ? "#fff" : colors.muted} />
              <Text style={[styles.modeText, { color: viewMode === mode ? "#fff" : colors.foreground }]}>{mode === "events" ? "Live activity" : "Error catalog"}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {viewMode === "catalog" ? (
        <ScrollView
          contentContainerStyle={[
            styles.catalogContent,
            { paddingBottom: tabContentPadding },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.catalogSummary,
              {
                backgroundColor: `${colors.primary}10`,
                borderColor: `${colors.primary}30`,
              },
            ]}
          >
            <MaterialIcons name="fact-check" size={22} color={colors.primary} />
            <View style={styles.catalogSummaryCopy}>
              <Text
                style={[
                  styles.catalogSummaryTitle,
                  { color: colors.foreground },
                ]}
              >
                22 stable support codes
              </Text>
              <Text
                style={[styles.catalogSummaryBody, { color: colors.muted }]}
              >
                Share a code instead of exposing credentials, UUIDs, URLs or raw
                configuration.
              </Text>
            </View>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryStrip}
          >
            {["all", ...Object.keys(ERROR_CATALOG)].map((key) => (
              <Pressable
                key={key}
                onPress={() => setCategory(key as ErrorCategory | "all")}
                style={[
                  styles.categoryChip,
                  {
                    backgroundColor:
                      category === key ? colors.primary : colors.surface,
                    borderColor:
                      category === key ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    { color: category === key ? "#fff" : colors.foreground },
                  ]}
                >
                  {key === "all" ? "ALL" : key.replace("_", " ")}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {catalog.map(([key, item]) => (
            <View
              key={key}
              style={[
                styles.errorCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.errorCardTop}>
                <View
                  style={[
                    styles.errorIcon,
                    { backgroundColor: `${colors.error}15` },
                  ]}
                >
                  <MaterialIcons
                    name="error-outline"
                    size={20}
                    color={colors.error}
                  />
                </View>
                <View style={styles.errorIdentity}>
                  <Text style={[styles.errorCode, { color: colors.error }]}>
                    {item.code}
                  </Text>
                  <Text
                    style={[styles.errorTitle, { color: colors.foreground }]}
                  >
                    {item.title}
                  </Text>
                </View>
                <View
                  style={[
                    styles.retryPill,
                    {
                      backgroundColor: item.action.includes("Retry")
                        ? `${colors.success}16`
                        : `${colors.warning}16`,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.retryText,
                      {
                        color: item.action.includes("Retry")
                          ? colors.success
                          : colors.warning,
                      },
                    ]}
                  >
                    {item.action.includes("Retry") ? "RETRYABLE" : "GUIDED FIX"}
                  </Text>
                </View>
              </View>
              <View
                style={[styles.detailRow, { borderTopColor: colors.border }]}
              >
                <Text style={[styles.detailLabel, { color: colors.muted }]}>
                  CATEGORY
                </Text>
                <Text
                  style={[styles.detailValue, { color: colors.foreground }]}
                >
                  {key.replace("_", " ")}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={[styles.detailLabel, { color: colors.muted }]}>
                  RECOVERY
                </Text>
                <Text
                  style={[styles.detailValue, { color: colors.foreground }]}
                >
                  {item.action}
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>
      ) : (
        <FlatList
          data={filteredLogs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: tabContentPadding },
          ]}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <>
              <View
                style={[
                  styles.statusCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.statusTop}>
                  <View
                    style={[
                      styles.statusIcon,
                      { backgroundColor: `${stateMeta.color}18` },
                    ]}
                  >
                    <MaterialIcons
                      name={stateMeta.icon as never}
                      size={23}
                      color={stateMeta.color}
                    />
                  </View>
                  <View style={styles.statusIdentity}>
                    <Text
                      style={[styles.statusLabel, { color: stateMeta.color }]}
                    >
                      {stateMeta.label}
                    </Text>
                    <Text
                      style={[
                        styles.statusProfile,
                        { color: colors.foreground },
                      ]}
                      numberOfLines={1}
                    >
                      {status.profileName || "No active profile"}
                    </Text>
                    <Text style={[styles.statusMeta, { color: colors.muted }]}>
                      {status.error ||
                        (status.state === "connected"
                          ? "Tunnel is running and traffic is protected."
                          : "No active VPN session.")}
                    </Text>
                  </View>
                </View>
                <View
                  style={[
                    styles.telemetryGrid,
                    { borderTopColor: colors.border },
                  ]}
                >
                  <View style={styles.metric}>
                    <Text
                      style={[styles.metricValue, { color: colors.foreground }]}
                    >
                      {formatRate(status.downloadRate)}
                    </Text>
                    <Text style={[styles.metricLabel, { color: colors.muted }]}>
                      DOWNLOAD
                    </Text>
                  </View>
                  <View style={styles.metric}>
                    <Text
                      style={[styles.metricValue, { color: colors.foreground }]}
                    >
                      {formatRate(status.uploadRate)}
                    </Text>
                    <Text style={[styles.metricLabel, { color: colors.muted }]}>
                      UPLOAD
                    </Text>
                  </View>
                  <View style={styles.metric}>
                    <Text
                      style={[styles.metricValue, { color: colors.foreground }]}
                    >
                      {formatBytes(status.downloadBytes + status.uploadBytes)}
                    </Text>
                    <Text style={[styles.metricLabel, { color: colors.muted }]}>
                      SESSION TOTAL
                    </Text>
                  </View>
                </View>
                <View style={styles.sampleRow}>
                  <MaterialIcons
                    name="schedule"
                    size={14}
                    color={colors.muted}
                  />
                  <Text style={[styles.sampleText, { color: colors.muted }]}>
                    {status.trafficAvailable
                      ? formatAge(status.trafficSampledAt)
                      : "Traffic counters unavailable"}
                  </Text>
                  <Text style={[styles.sampleSource, { color: colors.muted }]}>
                    {status.trafficAvailable
                      ? status.trafficSource.replace("xray-inbound", "XRAY")
                      : "NO DATA"}
                  </Text>
                </View>
              </View>
              <View style={styles.summaryRow}>
                {(["all", "info", "warn", "error"] as const).map((value) => (
                  <Pressable
                    key={value}
                    onPress={() => setFilter(value)}
                    style={[
                      styles.filter,
                      {
                        backgroundColor:
                          filter === value ? colors.primary : colors.surface,
                        borderColor:
                          filter === value ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        {
                          color: filter === value ? "#fff" : colors.foreground,
                        },
                      ]}
                    >
                      {value === "all" ? "ALL" : value.toUpperCase()}{" "}
                      {counts[value]}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  onPress={() => void copyLogs()}
                  style={[
                    styles.copy,
                    { backgroundColor: `${colors.primary}16` },
                  ]}
                >
                  <MaterialIcons
                    name="content-copy"
                    size={16}
                    color={colors.primary}
                  />
                  <Text style={[styles.copyText, { color: colors.primary }]}>
                    Copy
                  </Text>
                </Pressable>
              </View>
              <Text style={[styles.sectionCaption, { color: colors.muted }]}>
                {counts.all} total sanitized events · newest first
              </Text>
            </>
          }
          ListEmptyComponent={
            <EmptyCard
              icon="receipt-long"
              title={
                logs.length
                  ? "No events in this filter"
                  : "No connection events"
              }
              body={
                logs.length
                  ? "Choose another event level to review activity."
                  : "Import a server and start a connection to see diagnostic events."
              }
            />
          }
          renderItem={({ item }) => (
            <View
              style={styles.timelineItem}
            >
              <View style={styles.timelineRail}>
                <View style={[styles.timelineDot, { backgroundColor: tint[item.level], shadowColor: tint[item.level] }]} />
                <View style={[styles.timelineLine, { backgroundColor: `${tint[item.level]}30` }]} />
              </View>
              <View style={[styles.log, { backgroundColor: `${colors.surface}D9`, borderColor: colors.border }]}>
                <View style={styles.logHeader}>
                  <View style={[styles.logIcon, { backgroundColor: `${tint[item.level]}16` }]}>
                    <MaterialIcons name={icon[item.level]} size={17} color={tint[item.level]} />
                  </View>
                  <Text style={[styles.logLevel, { color: tint[item.level] }]}>{item.level.toUpperCase()}</Text>
                  <Text style={[styles.logTime, { color: colors.muted }]}>{new Date(item.timestamp).toLocaleTimeString()}</Text>
                </View>
                <Text style={[styles.logText, { color: colors.foreground }]}>{item.message}</Text>
                <Text style={[styles.logMeta, { color: colors.muted }]}>{new Date(item.timestamp).toLocaleDateString()} · sanitized runtime event</Text>
              </View>
            </View>
          )}
        />
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  heroShell: {
    borderRadius: 26,
    borderWidth: 1,
    marginHorizontal: 14,
    marginTop: 12,
    overflow: "hidden",
    position: "relative",
  },
  heroGlowOne: {
    backgroundColor: "#7C3AED18",
    borderRadius: 100,
    height: 180,
    position: "absolute",
    right: -65,
    top: -92,
    width: 180,
  },
  heroGlowTwo: {
    backgroundColor: "#22C55E0D",
    borderRadius: 80,
    bottom: -70,
    height: 150,
    left: -60,
    position: "absolute",
    width: 150,
  },
  topHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
    padding: 17,
    paddingBottom: 14,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.4,
    marginBottom: 4,
  },
  title: { fontSize: 20, fontWeight: "900", lineHeight: 31 },
  subtitle: { fontSize: 11, fontWeight: "600", lineHeight: 16, marginTop: 7 },
  activityBadge: {
    alignItems: "center",
    borderRadius: 18,
    borderWidth: 1,
    minWidth: 62,
    paddingHorizontal: 9,
    paddingVertical: 9,
  },
  activityBadgeValue: { fontSize: 18, fontWeight: "900", marginTop: 3 },
  activityBadgeLabel: { fontSize: 7, fontWeight: "900", letterSpacing: 0.7, marginTop: 1 },
  heroFooter: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    justifyContent: "space-between",
    marginHorizontal: 17,
    paddingVertical: 11,
  },
  heroStateLine: { alignItems: "center", flex: 1, flexDirection: "row", gap: 6, minWidth: 0 },
  liveDot: { borderRadius: 5, height: 9, width: 9 },
  heroStateText: { flex: 1, fontSize: 10, fontWeight: "800" },
  clear: {
    alignItems: "center",
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  clearText: { fontSize: 11, fontWeight: "800" },
  modeTabs: {
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: "row",
    marginHorizontal: 12,
    marginBottom: 12,
    padding: 4,
  },
  modeTab: {
    alignItems: "center",
    borderRadius: 11,
    flex: 1,
    flexDirection: "row",
    gap: 7,
    justifyContent: "center",
    paddingVertical: 10,
  },
  modeText: { fontSize: 11, fontWeight: "900" },
  content: { padding: 20, paddingTop: 14, paddingBottom: 30 },
  statusCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 15,
  },
  statusTop: { alignItems: "center", flexDirection: "row", gap: 11 },
  statusIcon: {
    alignItems: "center",
    borderRadius: 15,
    height: 46,
    justifyContent: "center",
    width: 46,
  },
  statusIdentity: { flex: 1, minWidth: 0 },
  statusLabel: { fontSize: 11, fontWeight: "900", letterSpacing: 0.4 },
  statusProfile: { fontSize: 13, fontWeight: "900", marginTop: 2 },
  statusMeta: { fontSize: 11, fontWeight: "600", lineHeight: 15, marginTop: 3 },
  telemetryGrid: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 8,
    marginTop: 15,
    paddingTop: 13,
  },
  metric: { flex: 1, minWidth: 0 },
  metricValue: { fontSize: 11, fontWeight: "900" },
  metricLabel: {
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.5,
    marginTop: 3,
  },
  sampleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
    marginTop: 13,
  },
  sampleText: { flex: 1, fontSize: 10, fontWeight: "700" },
  sampleSource: { fontSize: 9, fontWeight: "900", letterSpacing: 0.4 },
  summaryRow: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 13,
  },
  filter: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  filterText: { fontSize: 9, fontWeight: "900" },
  copy: {
    alignItems: "center",
    borderRadius: 11,
    flexDirection: "row",
    gap: 5,
    marginLeft: "auto",
    paddingHorizontal: 9,
    paddingVertical: 9,
  },
  copyText: { fontSize: 10, fontWeight: "900" },
  sectionCaption: {
    fontSize: 10,
    fontWeight: "700",
    marginBottom: 9,
    marginTop: 13,
  },
  log: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    minWidth: 0,
    padding: 12,
  },
  timelineItem: { alignItems: "stretch", flexDirection: "row", gap: 9, marginBottom: 9 },
  timelineRail: { alignItems: "center", paddingTop: 17, width: 14 },
  timelineDot: { borderRadius: 6, elevation: 2, height: 10, shadowOpacity: 0.45, shadowRadius: 5, width: 10 },
  timelineLine: { flex: 1, marginTop: 4, width: 1 },
  logHeader: { alignItems: "center", flexDirection: "row", gap: 7, marginBottom: 8 },
  logIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  logBody: { flex: 1, minWidth: 0 },
  logText: { fontSize: 12, fontWeight: "700", lineHeight: 17 },
  logMeta: { fontSize: 10, fontWeight: "700", lineHeight: 14, marginTop: 5 },
  logLevel: { fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  logTime: { fontSize: 9, fontWeight: "800", marginLeft: "auto" },
  catalogContent: { padding: 20, paddingTop: 14, paddingBottom: 30 },
  catalogSummary: {
    alignItems: "flex-start",
    borderRadius: 17,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 14,
  },
  catalogSummaryCopy: { flex: 1 },
  catalogSummaryTitle: { fontSize: 12, fontWeight: "900" },
  catalogSummaryBody: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 4,
  },
  categoryStrip: { gap: 7, paddingVertical: 14 },
  categoryChip: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  categoryChipText: { fontSize: 9, fontWeight: "900" },
  errorCard: {
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 10,
    padding: 13,
  },
  errorCardTop: { alignItems: "center", flexDirection: "row", gap: 10 },
  errorIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 37,
    justifyContent: "center",
    width: 37,
  },
  errorIdentity: { flex: 1, minWidth: 0 },
  errorCode: { fontSize: 11, fontWeight: "900" },
  errorTitle: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 16,
    marginTop: 2,
  },
  retryPill: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 5 },
  retryText: { fontSize: 8, fontWeight: "900" },
  detailRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    marginTop: 11,
    paddingTop: 10,
  },
  detailLabel: { fontSize: 9, fontWeight: "900", width: 72 },
  detailValue: {
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 15,
    minWidth: 0,
  },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
