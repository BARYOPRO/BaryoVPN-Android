import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { memo, ReactNode } from "react";
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";

import { useColors } from "@/hooks/use-colors";

export const StatusBadge = memo(function StatusBadge({
  state,
}: {
  state: "connected" | "connecting" | "disconnecting" | "disconnected" | "error";
}) {
  const colors = useColors();
  const config = {
    connected: { label: "Connected", color: colors.success },
    connecting: { label: "Connecting", color: colors.warning },
    disconnecting: { label: "Disconnecting", color: colors.warning },
    disconnected: { label: "Disconnected", color: colors.muted },
    error: { label: "Needs attention", color: colors.error },
  }[state];
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`Connection status: ${config.label}`}
      style={[styles.badge, { backgroundColor: `${config.color}1A` }]}
    >
      <View style={[styles.dot, { backgroundColor: config.color }]} />
      <Text style={[styles.badgeText, { color: config.color }]}>
        {config.label}
      </Text>
    </View>
  );
});

export const IconAction = memo(function IconAction({
  icon,
  label,
  onPress,
  danger = false,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconAction,
        {
          backgroundColor: danger ? `${colors.error}14` : colors.surface,
          borderColor: danger ? `${colors.error}30` : colors.border,
        },
        pressed && styles.pressed,
      ]}
    >
      <MaterialIcons
        name={icon}
        size={20}
        color={danger ? colors.error : colors.foreground}
      />
    </Pressable>
  );
});

export const MetricCard = memo(function MetricCard({
  icon,
  label,
  value,
  accent,
  style,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  value: string;
  accent?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.metric,
        { backgroundColor: colors.surface, borderColor: colors.border },
        style,
      ]}
    >
      <View
        style={[
          styles.metricIcon,
          { backgroundColor: `${accent || colors.primary}16` },
        ]}
      >
        <MaterialIcons name={icon} size={18} color={accent || colors.primary} />
      </View>
      <Text style={[styles.metricLabel, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: colors.foreground }]}>
        {value}
      </Text>
    </View>
  );
});

export const SectionHeader = memo(function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
        {title}
      </Text>
      {action}
    </View>
  );
});

export const EmptyCard = memo(function EmptyCard({
  icon,
  title,
  body,
  action,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.empty,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View
        style={[styles.emptyIcon, { backgroundColor: `${colors.primary}14` }]}
      >
        <MaterialIcons name={icon} size={28} color={colors.primary} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
        {title}
      </Text>
      <Text style={[styles.emptyBody, { color: colors.muted }]}>{body}</Text>
      {action}
    </View>
  );
});

export function formatBytes(value: number) {
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const index = Math.min(
    Math.floor(Math.log(value) / Math.log(1024)),
    units.length - 1,
  );
  const scaled = value / Math.pow(1024, index);
  return `${index === 0 ? Math.round(scaled) : scaled < 10 ? scaled.toFixed(2) : scaled < 100 ? scaled.toFixed(1) : scaled.toFixed(0)} ${units[index]}`;
}

export function formatDuration(startedAt: number, now = Date.now()) {
  if (!startedAt) return "—";
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}

const styles = StyleSheet.create({
  badge: {
    alignItems: "center",
    borderRadius: 999,
    flexDirection: "row",
    flexShrink: 1,
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  badgeText: { flexShrink: 1, fontSize: 11, fontWeight: "700" },
  dot: { borderRadius: 5, height: 7, width: 7 },
  iconAction: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    height: 46,
    justifyContent: "center",
    width: 46,
  },
  pressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  metric: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 2,
    minHeight: 116,
    minWidth: 0,
    padding: 14,
    shadowColor: "#0B1220",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
  },
  metricIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 32,
    justifyContent: "center",
    marginBottom: 14,
    width: 32,
  },
  metricLabel: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 4,
  },
  metricValue: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: "800",
    lineHeight: 19,
  },
  sectionHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    marginBottom: 12,
    marginTop: 24,
  },
  sectionTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.25,
    minWidth: 0,
  },
  empty: {
    alignItems: "center",
    borderRadius: 24,
    borderStyle: "dashed",
    borderWidth: 1,
    padding: 28,
  },
  emptyIcon: {
    alignItems: "center",
    borderRadius: 18,
    height: 56,
    justifyContent: "center",
    marginBottom: 16,
    width: 56,
  },
  emptyTitle: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  emptyBody: {
    fontSize: 13,
    lineHeight: 20,
    marginTop: 8,
    maxWidth: 280,
    textAlign: "center",
  },
});
