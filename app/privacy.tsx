import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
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
import { buildXrayConfig } from "@/lib/vpn/config-builder";
import {
  auditXrayConfig,
  deviceTimeZone,
  evaluateProbe,
  ghostLevel,
  ghostPosture,
  runPrivacyProbe,
  summarizeFindings,
  type AuditCheck,
  type Finding,
  type FindingAction,
  type ProbeResult,
} from "@/lib/vpn/privacy";
import { getSecureOutbound } from "@/lib/vpn/store";
import { useGhostMode } from "@/lib/vpn/use-ghost";
import { useVpn, useVpnConnectionState } from "@/lib/vpn/VpnProvider";

/**
 * Public address seen while the VPN was off during this app session. Kept in
 * memory only, never written to storage, so the app leaves no record of it.
 */
let sessionBaselineIp: string | null = null;

const ANDROID_ACTIONS: Record<
  Exclude<FindingAction, "open-vpn-settings">,
  string
> = {
  "open-location-settings": "android.settings.LOCATION_SOURCE_SETTINGS",
  "open-date-settings": "android.settings.DATE_SETTINGS",
};

export default function PrivacyScreen() {
  const colors = useColors();
  const { settings, selectedProfile, openAndroidVpnSettings, updateSettings } =
    useVpn();
  const status = useVpnConnectionState();
  const ghost = useGhostMode();
  const connected = status.state === "connected";
  const [running, setRunning] = useState(false);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [audit, setAudit] = useState<AuditCheck[] | null>(null);
  const posture = ghostPosture(settings);
  const level = ghostLevel(settings);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!selectedProfile) return setAudit(null);
      try {
        const outbound = await getSecureOutbound(selectedProfile.id);
        if (!outbound || !active) return;
        setAudit(
          auditXrayConfig(buildXrayConfig(selectedProfile, outbound, settings)),
        );
      } catch {
        if (active) setAudit(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedProfile, settings]);

  const run = async () => {
    setRunning(true);
    try {
      const result = await runPrivacyProbe();
      if (!connected) {
        sessionBaselineIp = result.geo?.ip ?? result.ipv4 ?? sessionBaselineIp;
      }
      setProbe(result);
      setFindings(
        evaluateProbe({
          probe: result,
          vpnConnected: connected,
          baselineIp: sessionBaselineIp,
          deviceTimeZone: deviceTimeZone(),
          settings,
        }),
      );
    } finally {
      setRunning(false);
    }
  };

  const perform = (action?: FindingAction) => {
    if (!action || Platform.OS !== "android") return;
    if (action === "open-vpn-settings") void openAndroidVpnSettings();
    else
      void Linking.sendIntent(ANDROID_ACTIONS[action]).catch(() => undefined);
  };

  const toneOf = (severity: Finding["severity"]) =>
    severity === "ok"
      ? colors.success
      : severity === "warn"
        ? colors.warning
        : severity === "bad"
          ? colors.error
          : colors.primary;
  const iconOf = (severity: Finding["severity"]) =>
    severity === "ok"
      ? "check-circle"
      : severity === "warn"
        ? "warning"
        : severity === "bad"
          ? "error"
          : "info";
  const summary = findings.length ? summarizeFindings(findings) : null;
  const summaryTone = summary
    ? summary.tone === "ok"
      ? colors.success
      : summary.tone === "warn"
        ? colors.warning
        : colors.error
    : colors.primary;

  return (
    <ScreenContainer className="flex-1">
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          accessibilityRole="button"
        >
          <MaterialIcons
            name="arrow-back"
            size={22}
            color={colors.foreground}
          />
          <Text style={[styles.backText, { color: colors.foreground }]}>
            Back
          </Text>
        </Pressable>
        <Text style={[styles.eyebrow, { color: colors.primary }]}>PRIVACY</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>
          Ghost Mode
        </Text>
        <Text style={[styles.subtitle, { color: colors.muted }]}>
          Hide your real network address, location trail and DNS lookups. Every
          result below is measured, not assumed.
        </Text>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                {ghost.enabled ? "Ghost Mode is on" : "Ghost Mode is off"}
              </Text>
              <Text style={[styles.small, { color: colors.muted }]}>
                {level === "full"
                  ? "All critical protections are active."
                  : level === "partial"
                    ? "Some protections cannot apply in the current mode."
                    : "Turn it on to apply every protection below."}
              </Text>
            </View>
            <Switch
              value={ghost.enabled}
              disabled={ghost.busy}
              onValueChange={ghost.toggle}
              trackColor={{ false: colors.border, true: `${colors.primary}88` }}
              thumbColor={ghost.enabled ? colors.primary : colors.surface}
            />
          </View>
          {posture
            .filter((item) => item.id !== "stun")
            .map((item) => {
              const tone =
                item.state === "on"
                  ? colors.success
                  : item.state === "warn"
                    ? colors.warning
                    : colors.muted;
              return (
                <View
                  key={item.id}
                  style={[styles.posture, { borderTopColor: colors.border }]}
                >
                  <MaterialIcons name={item.icon} size={20} color={tone} />
                  <View style={styles.flex}>
                    <Text
                      style={[styles.itemTitle, { color: colors.foreground }]}
                    >
                      {item.label}
                    </Text>
                    <Text style={[styles.small, { color: colors.muted }]}>
                      {item.detail}
                    </Text>
                  </View>
                  <MaterialIcons
                    name={
                      item.state === "on"
                        ? "check-circle"
                        : item.state === "warn"
                          ? "warning"
                          : "radio-button-unchecked"
                    }
                    size={20}
                    color={tone}
                  />
                </View>
              );
            })}
          <View style={[styles.posture, { borderTopColor: colors.border }]}>
            <View style={styles.flex}>
              <Text style={[styles.itemTitle, { color: colors.foreground }]}>
                WebRTC Privacy Guard
              </Text>
              <Text style={[styles.small, { color: colors.muted }]}>
                Routes all apps through Device VPN and blocks common UDP
                STUN/TURN probes. It may affect voice and video calls.
              </Text>
            </View>
            <Switch
              value={
                settings.webrtcPrivacyGuard === true ||
                settings.ghostBlockStun === true
              }
              onValueChange={(value) => void updateStun(value)}
              trackColor={{ false: colors.border, true: `${colors.primary}88` }}
              thumbColor={
                settings.webrtcPrivacyGuard || settings.ghostBlockStun
                  ? colors.primary
                  : colors.surface
              }
            />
          </View>
        </View>

        <Text style={[styles.section, { color: colors.muted }]}>
          LIVE LEAK CHECK
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.small, { color: colors.muted }]}>
            Asks public services (ipify.org, ipwho.is) what they see from this
            device. Runs only when you tap the button and sends no identifiers.
            {connected ? "" : " Connect the VPN first for a meaningful result."}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={running}
            onPress={() => void run()}
            style={({ pressed }) => [
              styles.primary,
              { backgroundColor: colors.primary },
              (pressed || running) && styles.dim,
            ]}
          >
            {running ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <MaterialIcons name="radar" size={20} color="#fff" />
            )}
            <Text style={styles.primaryText}>
              {running ? "Checking…" : "Run privacy check"}
            </Text>
          </Pressable>

          {summary && (
            <View
              style={[
                styles.summary,
                {
                  backgroundColor: `${summaryTone}14`,
                  borderColor: `${summaryTone}44`,
                },
              ]}
            >
              <MaterialIcons
                name={iconOf(summary.tone)}
                size={22}
                color={summaryTone}
              />
              <Text style={[styles.summaryText, { color: colors.foreground }]}>
                {summary.title}
              </Text>
            </View>
          )}
          {findings.map((finding) => {
            const tone = toneOf(finding.severity);
            return (
              <View
                key={finding.id}
                style={[styles.finding, { borderTopColor: colors.border }]}
              >
                <MaterialIcons
                  name={iconOf(finding.severity)}
                  size={20}
                  color={tone}
                />
                <View style={styles.flex}>
                  <Text
                    style={[styles.itemTitle, { color: colors.foreground }]}
                  >
                    {finding.title}
                  </Text>
                  <Text style={[styles.small, { color: colors.muted }]}>
                    {finding.detail}
                  </Text>
                  {finding.action && Platform.OS === "android" && (
                    <Pressable
                      onPress={() => perform(finding.action)}
                      style={styles.action}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[styles.actionText, { color: colors.primary }]}
                      >
                        {finding.action === "open-vpn-settings"
                          ? "Open Android VPN settings"
                          : finding.action === "open-location-settings"
                            ? "Open Location settings"
                            : "Open Date & time settings"}
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
          {probe && probe.errors.length > 0 && findings.length > 0 && (
            <Text
              style={[styles.small, { color: colors.muted, marginTop: 10 }]}
            >
              Skipped: {probe.errors.join(" · ")}
            </Text>
          )}
        </View>

        <Text style={[styles.section, { color: colors.muted }]}>
          CONFIG PROOF
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.small, { color: colors.muted }]}>
            Checks the exact configuration that will be handed to Xray for your
            selected server.
          </Text>
          {audit === null ? (
            <Text
              style={[styles.small, { color: colors.muted, marginTop: 10 }]}
            >
              Select a saved server to verify its configuration.
            </Text>
          ) : (
            audit.map((check) => (
              <View
                key={check.id}
                style={[styles.posture, { borderTopColor: colors.border }]}
              >
                <MaterialIcons
                  name={check.ok ? "check-circle" : "error"}
                  size={19}
                  color={check.ok ? colors.success : colors.error}
                />
                <Text
                  style={[
                    styles.small,
                    styles.flex,
                    { color: colors.foreground },
                  ]}
                >
                  {check.label}
                </Text>
              </View>
            ))
          )}
        </View>

        <View style={[styles.note, { backgroundColor: `${colors.primary}10` }]}>
          <MaterialIcons name="info-outline" size={19} color={colors.primary} />
          <Text style={[styles.small, styles.flex, { color: colors.muted }]}>
            A VPN hides your network address. It cannot hide GPS, the device
            time zone, or accounts you sign in to. Those are listed in the check
            so you can handle them yourself.
          </Text>
        </View>
      </ScrollView>
    </ScreenContainer>
  );

  async function updateStun(value: boolean) {
    await updateSettingsSafe({
      ghostBlockStun: value,
      webrtcPrivacyGuard: value,
    });
  }
  async function updateSettingsSafe(patch: {
    ghostBlockStun: boolean;
    webrtcPrivacyGuard: boolean;
  }) {
    try {
      await updateSettings(patch);
    } catch {
      /* surfaced by the settings screen; nothing to roll back here */
    }
  }
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40 },
  flex: { flex: 1, minWidth: 0 },
  back: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginBottom: 14,
  },
  backText: { fontSize: 12, fontWeight: "700" },
  eyebrow: { fontSize: 11, fontWeight: "900", letterSpacing: 1.6 },
  title: { fontSize: 19, fontWeight: "900", letterSpacing: -0.6, marginTop: 2 },
  subtitle: { fontSize: 12, fontWeight: "500", lineHeight: 17, marginTop: 8 },
  section: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1.4,
    marginBottom: 10,
    marginTop: 26,
  },
  card: {
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 16,
    padding: 16,
  },
  row: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 4 },
  cardTitle: { fontSize: 15, fontWeight: "800" },
  small: { fontSize: 11, fontWeight: "500", lineHeight: 17, marginTop: 2 },
  itemTitle: { fontSize: 12, fontWeight: "800" },
  posture: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
    paddingTop: 12,
  },
  finding: {
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
    paddingTop: 12,
  },
  primary: {
    alignItems: "center",
    borderRadius: 14,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    marginTop: 14,
    paddingVertical: 13,
  },
  primaryText: { color: "#fff", fontSize: 12, fontWeight: "900" },
  dim: { opacity: 0.65 },
  summary: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
    padding: 12,
  },
  summaryText: { flex: 1, fontSize: 12, fontWeight: "900" },
  action: { marginTop: 8 },
  actionText: { fontSize: 11, fontWeight: "800" },
  note: {
    alignItems: "flex-start",
    borderRadius: 16,
    flexDirection: "row",
    gap: 10,
    marginTop: 22,
    padding: 14,
  },
});
