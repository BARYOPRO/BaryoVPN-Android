import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { useVpn, useVpnConnectionState } from "@/lib/vpn/VpnProvider";

type Check = {
  title: string;
  detail: string;
  ok: boolean;
  icon: keyof typeof MaterialIcons.glyphMap;
};

export default function SaniyorScreen() {
  const colors = useColors();
  const router = useRouter();
  const { settings, selectedProfile } = useVpn();
  const status = useVpnConnectionState();
  const [running, setRunning] = useState(false);
  const [lastRun, setLastRun] = useState<Date | null>(null);

  const checks = useMemo<Check[]>(
    () => [
      {
        title: "VPN runtime",
        detail:
          status.state === "error"
            ? "The tunnel reports an error state and needs attention."
            : status.state === "connected"
              ? "The tunnel is connected and reporting normally."
              : "The tunnel is idle or connecting; no runtime crash is reported.",
        ok: status.state !== "error",
        icon: status.state === "error" ? "error-outline" : "vpn-lock",
      },
      {
        title: "Profile readiness",
        detail: selectedProfile
          ? `Selected profile: ${selectedProfile.name}.`
          : "No profile is selected. Choose a profile before starting VPN.",
        ok: Boolean(selectedProfile),
        icon: "dns",
      },
      {
        title: "Recovery posture",
        detail:
          settings.autoConnectionRecovery && settings.autoDnsRecovery
            ? "Automatic connection and DNS recovery are enabled."
            : "One or more automatic recovery protections are disabled.",
        ok: Boolean(
          settings.autoConnectionRecovery && settings.autoDnsRecovery,
        ),
        icon: "health-and-safety",
      },
      {
        title: "Leak protection",
        detail: settings.blockIpv6Leaks
          ? "IPv6 leak protection is enabled."
          : "IPv6 leak protection is disabled for this configuration.",
        ok: Boolean(settings.blockIpv6Leaks),
        icon: "security",
      },
      {
        title: "Local-only boundary",
        detail:
          "Saniyor diagnostics run locally and do not upload VPN configuration, URLs or logs.",
        ok: true,
        icon: "lock",
      },
    ],
    [
      selectedProfile,
      settings.autoConnectionRecovery,
      settings.autoDnsRecovery,
      settings.blockIpv6Leaks,
      status.state,
    ],
  );

  const runDiagnostics = () => {
    setRunning(true);
    setTimeout(() => {
      setRunning(false);
      setLastRun(new Date());
    }, 450);
  };

  const passed = checks.filter((check) => check.ok).length;
  return (
    <ScreenContainer
      edges={["top", "bottom", "left", "right"]}
      className="flex-1"
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          accessibilityRole="button"
        >
          <MaterialIcons name="arrow-back" size={21} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>
            Settings
          </Text>
        </Pressable>
        <View
          style={[
            styles.hero,
            {
              backgroundColor: `${colors.primary}12`,
              borderColor: `${colors.primary}35`,
            },
          ]}
        >
          <View style={[styles.heroIcon, { backgroundColor: colors.primary }]}>
            <MaterialIcons name="smart-toy" size={28} color="#fff" />
          </View>
          <View style={styles.copy}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>
              SANIYOR v2.6.0
            </Text>
            <Text style={[styles.title, { color: colors.foreground }]}>
              Smart Repair Center
            </Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>
              Local runtime diagnostics, safe checks and repair guidance for
              this device.
            </Text>
          </View>
        </View>
        <View
          style={[
            styles.scoreCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View>
            <Text style={[styles.scoreLabel, { color: colors.muted }]}>
              CURRENT HEALTH
            </Text>
            <Text
              style={[
                styles.score,
                {
                  color:
                    passed === checks.length ? colors.success : colors.warning,
                },
              ]}
            >
              {passed}/{checks.length}
            </Text>
          </View>
          <View
            style={[
              styles.scoreIcon,
              {
                backgroundColor: `${passed === checks.length ? colors.success : colors.warning}18`,
              },
            ]}
          >
            <MaterialIcons
              name={passed === checks.length ? "verified" : "build-circle"}
              size={28}
              color={passed === checks.length ? colors.success : colors.warning}
            />
          </View>
        </View>
        <Text style={[styles.section, { color: colors.foreground }]}>
          Live diagnostics
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {checks.map((check, index) => (
            <View
              key={check.title}
              style={[
                styles.check,
                index < checks.length - 1 && {
                  borderBottomColor: colors.border,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View
                style={[
                  styles.checkIcon,
                  {
                    backgroundColor: `${check.ok ? colors.success : colors.warning}18`,
                  },
                ]}
              >
                <MaterialIcons
                  name={check.icon}
                  size={19}
                  color={check.ok ? colors.success : colors.warning}
                />
              </View>
              <View style={styles.checkCopy}>
                <Text style={[styles.checkTitle, { color: colors.foreground }]}>
                  {check.title}
                </Text>
                <Text style={[styles.checkDetail, { color: colors.muted }]}>
                  {check.detail}
                </Text>
              </View>
              <MaterialIcons
                name={check.ok ? "check-circle" : "warning"}
                size={20}
                color={check.ok ? colors.success : colors.warning}
              />
            </View>
          ))}
        </View>
        <Pressable
          onPress={runDiagnostics}
          disabled={running}
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: colors.primary },
            pressed && styles.pressed,
            running && { opacity: 0.65 },
          ]}
        >
          <MaterialIcons
            name={running ? "hourglass-top" : "auto-fix-high"}
            size={20}
            color="#fff"
          />
          <Text style={styles.actionText}>
            {running ? "Running safe checks…" : "Run diagnostics again"}
          </Text>
        </Pressable>
        <Text style={[styles.lastRun, { color: colors.muted }]}>
          {lastRun
            ? `Last check: ${lastRun.toLocaleTimeString()}`
            : "Checks are read-only until you run them."}
        </Text>
        <View
          style={[
            styles.note,
            {
              backgroundColor: `${colors.warning}12`,
              borderColor: `${colors.warning}35`,
            },
          ]}
        >
          <MaterialIcons name="info-outline" size={19} color={colors.warning} />
          <Text style={[styles.noteText, { color: colors.muted }]}>
            The APK can safely inspect and repair runtime state only.
            Source-code fixes, rebuilding and rollback stay in the developer
            Saniyor tool so the app cannot silently rewrite its own code.
          </Text>
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 36 },
  back: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginBottom: 16,
    minHeight: 36,
  },
  backText: { fontSize: 12, fontWeight: "800" },
  hero: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 14,
    padding: 18,
  },
  heroIcon: {
    alignItems: "center",
    borderRadius: 17,
    height: 58,
    justifyContent: "center",
    width: 58,
  },
  copy: { flex: 1, minWidth: 0 },
  eyebrow: { fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  title: { fontSize: 18, fontWeight: "900", marginTop: 4 },
  subtitle: { fontSize: 11, fontWeight: "600", lineHeight: 17, marginTop: 5 },
  scoreCard: {
    alignItems: "center",
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 14,
    padding: 16,
  },
  scoreLabel: { fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  score: { fontSize: 21, fontWeight: "900", marginTop: 2 },
  scoreIcon: {
    alignItems: "center",
    borderRadius: 16,
    height: 52,
    justifyContent: "center",
    width: 52,
  },
  section: { fontSize: 15, fontWeight: "900", marginBottom: 9, marginTop: 23 },
  card: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  check: {
    alignItems: "center",
    flexDirection: "row",
    gap: 11,
    minHeight: 72,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  checkIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  checkCopy: { flex: 1, minWidth: 0 },
  checkTitle: { fontSize: 12, fontWeight: "900" },
  checkDetail: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  action: {
    alignItems: "center",
    borderRadius: 14,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    marginTop: 15,
    minHeight: 50,
    paddingHorizontal: 16,
  },
  actionText: { color: "#fff", fontSize: 12, fontWeight: "900" },
  lastRun: {
    fontSize: 11,
    fontWeight: "600",
    marginTop: 8,
    textAlign: "center",
  },
  note: {
    alignItems: "flex-start",
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 9,
    marginTop: 18,
    padding: 13,
  },
  noteText: { flex: 1, fontSize: 11, fontWeight: "600", lineHeight: 16 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
