import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { StyleSheet, Text, View } from "react-native";

import { useColors } from "@/hooks/use-colors";

export type FeedbackSeverity = "info" | "success" | "warning" | "error";

const severityMeta = {
  info: { icon: "info-outline" as const, label: "Information" },
  success: { icon: "check-circle" as const, label: "Verified" },
  warning: { icon: "warning-amber" as const, label: "Warning" },
  error: { icon: "error-outline" as const, label: "Error" },
};

export function FeedbackBanner({
  severity,
  title,
  message,
}: {
  severity: FeedbackSeverity;
  title: string;
  message: string;
}) {
  const colors = useColors();
  const meta = severityMeta[severity];
  const tone =
    severity === "success"
      ? colors.success
      : severity === "warning"
        ? colors.warning
        : severity === "error"
          ? colors.error
          : colors.primary;

  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.container,
        { backgroundColor: `${tone}12`, borderColor: `${tone}38` },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: `${tone}1D` }]}>
        <MaterialIcons name={meta.icon} size={19} color={tone} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.label, { color: tone }]}>{meta.label}</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>
        <Text style={[styles.message, { color: colors.muted }]}>
          {message}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "flex-start",
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    padding: 13,
    width: "100%",
  },
  icon: {
    alignItems: "center",
    borderRadius: 11,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  copy: { flex: 1, minWidth: 0 },
  label: { fontSize: 10, fontWeight: "800", letterSpacing: 0.7 },
  title: { fontSize: 12, fontWeight: "800", marginTop: 2 },
  message: { fontSize: 11, lineHeight: 16, marginTop: 3 },
});
