import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { router } from "expo-router";
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenContainer } from "@/components/screen-container";
import { useTabContentPadding } from "@/components/tab-content-inset";
import { useColors } from "@/hooks/use-colors";
import { useVpn } from "@/lib/vpn/VpnProvider";
import { createSafeProfileShare, recommendProfile } from "@/lib/vpn/reliability";

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value < 0) return "Unknown";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(value === 0 ? 0 : Math.log(value) / Math.log(1024)),
  );
  return `${(value / 1024 ** index).toFixed(index < 2 ? 0 : 2)} ${units[index]}`;
}

type IconName = keyof typeof MaterialIcons.glyphMap;

type ActionCard = {
  icon: IconName;
  title: string;
  body: string;
  tone: "blue" | "green" | "orange" | "purple" | "red";
  action: () => void;
  disabled?: boolean;
  value?: string;
};

function ToneIcon({ icon, tone, size = 21 }: { icon: IconName; tone: ActionCard["tone"]; size?: number }) {
  const colors = useColors();
  const palette = {
    blue: colors.primary,
    green: colors.success,
    orange: colors.warning,
    purple: "#8B5CF6",
    red: colors.error,
  };
  const color = palette[tone];
  return (
    <View style={[styles.toneIcon, { backgroundColor: `${color}18` }]}>
      <MaterialIcons name={icon} size={size} color={color} />
    </View>
  );
}

function ActionTile({ card }: { card: ActionCard }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: card.disabled }}
      disabled={card.disabled}
      onPress={card.action}
      style={({ pressed }) => [
        styles.actionTile,
        { backgroundColor: colors.surface, borderColor: colors.border },
        card.disabled && styles.disabled,
        pressed && !card.disabled && styles.pressed,
      ]}
    >
      <View style={styles.tileTop}>
        <ToneIcon icon={card.icon} tone={card.tone} />
        <MaterialIcons name="arrow-outward" size={17} color={colors.muted} />
      </View>
      <Text style={[styles.tileTitle, { color: colors.foreground }]}>{card.title}</Text>
      <Text style={[styles.tileBody, { color: colors.muted }]} numberOfLines={3}>
        {card.body}
      </Text>
      {card.value ? (
        <View style={[styles.tileValue, { backgroundColor: `${colors.primary}0D` }]}>
          <Text style={[styles.tileValueText, { color: colors.primary }]}>{card.value}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function SwitchRow({
  icon,
  title,
  body,
  value,
  onChange,
  color,
}: {
  icon: IconName;
  title: string;
  body: string;
  value: boolean;
  onChange: (value: boolean) => void;
  color: string;
}) {
  const colors = useColors();
  return (
    <View style={[styles.switchRow, { borderTopColor: colors.border }]}>
      <View style={[styles.switchIcon, { backgroundColor: `${color}16` }]}>
        <MaterialIcons name={icon} size={19} color={color} />
      </View>
      <View style={styles.switchCopy}>
        <Text style={[styles.switchTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.switchBody, { color: colors.muted }]}>{body}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.border, true: `${color}80` }}
        thumbColor={value ? color : colors.surface}
      />
    </View>
  );
}

export default function ControlsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const tabContentPadding = useTabContentPadding();
  const {
    selectedProfile,
    settings,
    subscriptions,
    profiles,
    restoreSubscription,
    selectProfile,
    updateSettings,
  } = useVpn();
  const [quotaVisible, setQuotaVisible] = useState(false);
  const selectedSource = selectedProfile?.sourceId
    ? subscriptions.find((source) => source.id === selectedProfile.sourceId)
    : undefined;
  const quota = selectedSource?.quota;
  const used = quota ? quota.uploadBytes + quota.downloadBytes : 0;
  const remaining = quota ? Math.max(0, quota.totalBytes - used) : 0;
  const percent = quota && quota.totalBytes > 0
    ? Math.min(100, Math.max(0, (used / quota.totalBytes) * 100))
    : 0;
  const recommended = recommendProfile(profiles, subscriptions, "other");
  const autoRecovery =
    (settings.autoConnectionRecovery ?? true) &&
    (settings.autoDnsRecovery ?? true) &&
    (settings.autoNetworkSwitching ?? true);

  const diagnostics: ActionCard[] = [
    {
      icon: "timeline",
      title: "Connection timeline",
      body: "Starts, reconnects, fallbacks and classified runtime errors.",
      tone: "purple",
      action: () => router.push("/activity" as never),
      value: "Open activity",
    },
    {
      icon: "verified-user",
      title: "Compatibility inspector",
      body: selectedProfile
        ? "Review engine, transport, TLS/Reality, UDP and DNS compatibility."
        : "Select a profile to inspect its compatibility.",
      tone: "green",
      action: () =>
        selectedProfile &&
        router.push({ pathname: "/profile-inspector" as never, params: { id: selectedProfile.id } } as never),
      disabled: !selectedProfile,
      value: selectedProfile ? "Ready to inspect" : "Profile required",
    },
    {
      icon: "auto-awesome",
      title: "Smart recommendation",
      body: recommended
        ? `${recommended.name} has the lowest eligible measured latency.`
        : "Test servers to collect real latency data.",
      tone: "orange",
      action: () => recommended && void selectProfile(recommended.id),
      disabled: !recommended,
      value: recommended ? `${recommended.lastPing} ms measured` : "No result yet",
    },
    {
      icon: "restore",
      title: "Restore snapshot",
      body: selectedSource?.lastRestorePointAt
        ? `Restore the local snapshot from ${new Date(selectedSource.lastRestorePointAt).toLocaleDateString()}.`
        : "A snapshot is created before the next successful refresh.",
      tone: "blue",
      action: () => selectedSource && void restoreSubscription(selectedSource.id),
      disabled: !selectedSource?.lastRestorePointAt,
      value: selectedSource?.lastRestorePointAt ? "Available" : "Not available",
    },
  ];

  const sharing: ActionCard[] = [
    {
      icon: "ios-share",
      title: "Safe profile share",
      body: selectedProfile
        ? "Share technical metadata without UUIDs, keys, passwords or raw URLs."
        : "Select a profile to create a safe troubleshooting summary.",
      tone: "green",
      action: () => selectedProfile && void Share.share({ message: createSafeProfileShare(selectedProfile) }),
      disabled: !selectedProfile,
      value: selectedProfile ? "Privacy filtered" : "Profile required",
    },
    {
      icon: "data-usage",
      title: "Subscription usage",
      body: selectedSource
        ? quota
          ? `${formatBytes(remaining)} remaining from the provider quota.`
          : "This source did not provide usage metadata."
        : "Select a subscription profile to see its quota.",
      tone: "orange",
      action: () => selectedSource && setQuotaVisible(true),
      disabled: !selectedSource,
      value: quota ? `${percent.toFixed(0)}% used` : "Provider data",
    },
  ];

  return (
    <ScreenContainer className="flex-1">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: tabContentPadding }]}
      >
        <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.heroGlow, { backgroundColor: `${colors.primary}14` }]} />
          <View style={styles.heroTop}>
            <View>
              <Text style={[styles.kicker, { color: colors.primary }]}>CONTROL CENTER</Text>
              <Text style={[styles.title, { color: colors.foreground }]}>Tune your connection</Text>
            </View>
            <View style={[styles.heroBadge, { backgroundColor: `${colors.success}14` }]}>
              <View style={[styles.liveDot, { backgroundColor: colors.success }]} />
              <Text style={[styles.heroBadgeText, { color: colors.success }]}>LOCAL</Text>
            </View>
          </View>
          <Text style={[styles.subtitle, { color: colors.muted }]}>A focused workspace for reliability, routing and recovery. Changes are saved on this device.</Text>
          <View style={[styles.profileStrip, { backgroundColor: `${colors.primary}0D`, borderColor: `${colors.primary}22` }]}>
            <View style={[styles.profileStripIcon, { backgroundColor: `${colors.primary}18` }]}>
              <MaterialIcons name="dns" size={19} color={colors.primary} />
            </View>
            <View style={styles.profileStripCopy}>
              <Text style={[styles.profileStripLabel, { color: colors.muted }]}>ACTIVE PROFILE</Text>
              <Text style={[styles.profileStripName, { color: colors.foreground }]} numberOfLines={1}>{selectedProfile?.name ?? "No profile selected"}</Text>
            </View>
            <MaterialIcons name={selectedProfile ? "check-circle" : "info-outline"} size={20} color={selectedProfile ? colors.success : colors.warning} />
          </View>
        </View>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={[styles.sectionKicker, { color: colors.primary }]}>LIVE POLICY</Text>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Stability engine</Text>
          </View>
          <Text style={[styles.sectionHint, { color: colors.muted }]}>3 safeguards</Text>
        </View>
        <View style={[styles.engineCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.engineHeader}>
            <View style={[styles.engineOrb, { backgroundColor: `${colors.success}18`, borderColor: `${colors.success}44` }]}>
              <MaterialIcons name="shield" size={26} color={colors.success} />
            </View>
            <View style={styles.engineCopy}>
              <Text style={[styles.engineTitle, { color: colors.foreground }]}>Adaptive Access Engine</Text>
              <Text style={[styles.engineBody, { color: colors.muted }]}>Coordinates conservative recovery for restricted or unstable networks.</Text>
            </View>
            <View style={[styles.onPill, { backgroundColor: `${colors.success}16` }]}>
              <Text style={[styles.onPillText, { color: colors.success }]}>{(settings.accessStrategy ?? "adaptive") === "adaptive" ? "ON" : "MANUAL"}</Text>
            </View>
          </View>
          <SwitchRow icon="tune" title="Adaptive access" body="TCP-first video, IPv4-first DNS and secure resolver fallback." value={(settings.accessStrategy ?? "adaptive") === "adaptive"} onChange={(value) => void updateSettings({ accessStrategy: value ? "adaptive" : "manual" })} color={colors.success} />
          <SwitchRow icon="bolt" title="Anti-lag traffic" body="Protect active transfers from disruptive restarts." value={settings.antiLagMode ?? true} onChange={(value) => void updateSettings({ antiLagMode: value })} color={colors.warning} />
          <SwitchRow icon="autorenew" title="Automatic recovery" body="Reconnect and repair DNS or network failures automatically." value={autoRecovery} onChange={(value) => void updateSettings({ autoConnectionRecovery: value, autoDnsRecovery: value, autoNetworkSwitching: value })} color={colors.primary} />
        </View>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={[styles.sectionKicker, { color: colors.primary }]}>TRAFFIC DESIGN</Text>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Shape your network</Text>
          </View>
          <Text style={[styles.sectionHint, { color: colors.muted }]}>Core tools</Text>
        </View>
        <View style={styles.grid}>
          <ActionTile card={{ icon: "apps", title: "Per-app routing", body: "Choose All apps, Allowlist or Denylist with Android TUN enforcement.", tone: "red", action: () => router.push("/app-routing" as never), value: "Configure apps" }} />
          <ActionTile card={{ icon: "wifi", title: "Network profiles", body: "Set Wi‑Fi and Mobile overrides for DNS, MTU, QUIC and a default server.", tone: "blue", action: () => router.push("/network-profiles" as never), value: "Wi‑Fi · Mobile" }} />
          <ActionTile card={{ icon: "account-tree", title: "Fallback chain", body: selectedProfile ? `Order fallback servers for ${selectedProfile.name}.` : "Select a server before setting its fallback order.", tone: "purple", action: () => selectedProfile && router.push({ pathname: "/fallback-editor" as never, params: { id: selectedProfile.id } } as never), disabled: !selectedProfile, value: selectedProfile ? "Edit order" : "Profile required" }} />
          <ActionTile card={{ icon: "policy", title: "Subscription policy", body: selectedSource ? "Control refresh, fallback eligibility and recommendation rules for this source." : "Select a subscription profile to manage its policy.", tone: "orange", action: () => selectedSource && router.push({ pathname: "/subscription-policy" as never, params: { id: selectedSource.id } } as never), disabled: !selectedSource, value: selectedSource ? "Manage source" : "Source required" }} />
        </View>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={[styles.sectionKicker, { color: colors.primary }]}>INSIGHT & RECOVERY</Text>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>See what is happening</Text>
          </View>
        </View>
        <View style={styles.grid}>{diagnostics.map((card) => <ActionTile key={card.title} card={card} />)}</View>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={[styles.sectionKicker, { color: colors.primary }]}>DATA & SUPPORT</Text>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Useful handoffs</Text>
          </View>
        </View>
        <View style={styles.grid}>{sharing.map((card) => <ActionTile key={card.title} card={card} />)}</View>

        <View style={[styles.footerNote, { backgroundColor: `${colors.primary}0B`, borderColor: `${colors.primary}1C` }]}>
          <MaterialIcons name="lock-outline" size={18} color={colors.primary} />
          <Text style={[styles.footerText, { color: colors.muted }]}>Overrides stay local. Network profile changes apply on the next connection, while recovery rules remain bounded to avoid overlapping jobs.</Text>
        </View>
      </ScrollView>

      <Modal transparent visible={quotaVisible} animationType="slide" onRequestClose={() => setQuotaVisible(false)}>
        <Pressable style={styles.backdrop} onPress={() => setQuotaVisible(false)}>
          <Pressable style={[styles.modal, { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: Math.max(insets.bottom + 18, 30) }]} onPress={(event) => event.stopPropagation()}>
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
            <View style={styles.modalTop}><ToneIcon icon="data-usage" tone="orange" size={22} /><View style={styles.modalCopy}><Text style={[styles.modalTitle, { color: colors.foreground }]}>Subscription usage</Text><Text style={[styles.sourceName, { color: colors.muted }]}>{selectedSource?.name}</Text></View></View>
            {quota ? <><View style={styles.quotaTop}><View><Text style={[styles.remaining, { color: colors.foreground }]}>{formatBytes(remaining)}</Text><Text style={[styles.remainingLabel, { color: colors.muted }]}>remaining</Text></View><Text style={[styles.percent, { color: percent >= 90 ? colors.error : percent >= 70 ? colors.warning : colors.primary }]}>{percent.toFixed(1)}%</Text></View><View style={[styles.track, { backgroundColor: colors.border }]}><View style={[styles.fill, { backgroundColor: percent >= 90 ? colors.error : percent >= 70 ? colors.warning : colors.success, width: `${percent}%` }]} /></View><View style={styles.stats}><View style={[styles.stat, { backgroundColor: `${colors.primary}0F` }]}><Text style={[styles.statValue, { color: colors.foreground }]}>{formatBytes(used)}</Text><Text style={[styles.statLabel, { color: colors.muted }]}>Used</Text></View><View style={[styles.stat, { backgroundColor: `${colors.primary}0F` }]}><Text style={[styles.statValue, { color: colors.foreground }]}>{formatBytes(quota.totalBytes)}</Text><Text style={[styles.statLabel, { color: colors.muted }]}>Total</Text></View></View><View style={styles.details}><Text style={[styles.detail, { color: colors.muted }]}>Upload used: {formatBytes(quota.uploadBytes)}</Text><Text style={[styles.detail, { color: colors.muted }]}>Download used: {formatBytes(quota.downloadBytes)}</Text><Text style={[styles.detail, { color: colors.muted }]}>Last received: {new Date(quota.refreshedAt).toLocaleString()}</Text>{quota.expireAt && <Text style={[styles.detail, { color: quota.expireAt < Date.now() ? colors.error : colors.muted }]}>Expiry: {new Date(quota.expireAt).toLocaleString()}</Text>}</View><Text style={[styles.disclaimer, { color: colors.muted }]}>These values are reported by the subscription server. Baryo VPN does not estimate or invent plan usage.</Text></> : <View style={[styles.emptyQuota, { backgroundColor: `${colors.warning}12` }]}><MaterialIcons name="info-outline" size={21} color={colors.warning} /><Text style={[styles.emptyText, { color: colors.foreground }]}>This subscription did not provide a valid usage header. Refresh it again when your provider supports Subscription-Userinfo.</Text></View>}
            <Pressable onPress={() => setQuotaVisible(false)} style={({ pressed }) => [styles.close, { backgroundColor: `${colors.primary}12`, borderColor: `${colors.primary}35` }, pressed && styles.pressed]}><Text style={[styles.closeText, { color: colors.primary }]}>Done</Text></Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingTop: 14 },
  hero: { borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden", padding: 18 },
  heroGlow: { borderRadius: 120, height: 190, position: "absolute", right: -76, top: -110, width: 190 },
  heroTop: { alignItems: "flex-start", flexDirection: "row", justifyContent: "space-between" },
  kicker: { fontSize: 10, fontWeight: "900", letterSpacing: 1.7 },
  title: { fontSize: 25, fontWeight: "900", letterSpacing: -0.7, marginTop: 5 },
  subtitle: { fontSize: 12, fontWeight: "600", lineHeight: 18, marginTop: 10, maxWidth: 320 },
  heroBadge: { alignItems: "center", borderRadius: 999, flexDirection: "row", gap: 6, paddingHorizontal: 10, paddingVertical: 7 },
  liveDot: { borderRadius: 4, height: 7, width: 7 },
  heroBadgeText: { fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  profileStrip: { alignItems: "center", borderRadius: 17, borderWidth: 1, flexDirection: "row", gap: 10, marginTop: 18, padding: 10 },
  profileStripIcon: { alignItems: "center", borderRadius: 11, height: 34, justifyContent: "center", width: 34 },
  profileStripCopy: { flex: 1, minWidth: 0 },
  profileStripLabel: { fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  profileStripName: { fontSize: 13, fontWeight: "800", marginTop: 2 },
  sectionHeading: { alignItems: "flex-end", flexDirection: "row", justifyContent: "space-between", marginBottom: 10, marginTop: 24 },
  sectionKicker: { fontSize: 9, fontWeight: "900", letterSpacing: 1.4 },
  sectionTitle: { fontSize: 18, fontWeight: "900", letterSpacing: -0.25, marginTop: 3 },
  sectionHint: { fontSize: 10, fontWeight: "700", marginBottom: 2 },
  engineCard: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  engineHeader: { alignItems: "center", flexDirection: "row", gap: 12, padding: 16 },
  engineOrb: { alignItems: "center", borderRadius: 19, borderWidth: 1, height: 52, justifyContent: "center", width: 52 },
  engineCopy: { flex: 1, minWidth: 0 },
  engineTitle: { fontSize: 14, fontWeight: "900" },
  engineBody: { fontSize: 11, fontWeight: "600", lineHeight: 16, marginTop: 4 },
  onPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5 },
  onPillText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.8 },
  switchRow: { alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 13 },
  switchIcon: { alignItems: "center", borderRadius: 11, height: 34, justifyContent: "center", width: 34 },
  switchCopy: { flex: 1, minWidth: 0 },
  switchTitle: { fontSize: 12, fontWeight: "900" },
  switchBody: { fontSize: 10, fontWeight: "600", lineHeight: 14, marginTop: 3 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  actionTile: { borderRadius: 21, borderWidth: StyleSheet.hairlineWidth, minHeight: 169, padding: 13, width: "48.5%" },
  tileTop: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 13 },
  toneIcon: { alignItems: "center", borderRadius: 13, height: 38, justifyContent: "center", width: 38 },
  tileTitle: { fontSize: 13, fontWeight: "900", lineHeight: 17 },
  tileBody: { flex: 1, fontSize: 10, fontWeight: "600", lineHeight: 15, marginTop: 5 },
  tileValue: { alignSelf: "flex-start", borderRadius: 8, marginTop: 10, paddingHorizontal: 7, paddingVertical: 5 },
  tileValueText: { fontSize: 9, fontWeight: "900" },
  disabled: { opacity: 0.48 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  footerNote: { alignItems: "flex-start", borderRadius: 18, borderWidth: 1, flexDirection: "row", gap: 9, marginTop: 20, padding: 13 },
  footerText: { flex: 1, fontSize: 10, fontWeight: "600", lineHeight: 15 },
  backdrop: { backgroundColor: "#00000066", flex: 1, justifyContent: "flex-end" },
  modal: { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: StyleSheet.hairlineWidth, padding: 20 },
  handle: { alignSelf: "center", borderRadius: 4, height: 4, marginBottom: 16, width: 42 },
  modalTop: { alignItems: "center", flexDirection: "row", gap: 11 },
  modalCopy: { flex: 1 },
  modalTitle: { fontSize: 16, fontWeight: "900" },
  sourceName: { fontSize: 11, fontWeight: "700", marginTop: 3 },
  quotaTop: { alignItems: "flex-end", flexDirection: "row", justifyContent: "space-between", marginTop: 22 },
  remaining: { fontSize: 21, fontWeight: "900" },
  remainingLabel: { fontSize: 11, fontWeight: "700", marginTop: 1 },
  percent: { fontSize: 17, fontWeight: "900" },
  track: { borderRadius: 8, height: 10, marginTop: 12, overflow: "hidden" },
  fill: { borderRadius: 8, height: 10 },
  stats: { flexDirection: "row", gap: 10, marginTop: 14 },
  stat: { borderRadius: 15, flex: 1, padding: 12 },
  statValue: { fontSize: 14, fontWeight: "900" },
  statLabel: { fontSize: 11, fontWeight: "700", marginTop: 3 },
  details: { gap: 6, marginTop: 15 },
  detail: { fontSize: 11, fontWeight: "600" },
  disclaimer: { fontSize: 10, fontWeight: "600", lineHeight: 15, marginTop: 15 },
  emptyQuota: { alignItems: "flex-start", borderRadius: 16, flexDirection: "row", gap: 10, marginTop: 18, padding: 14 },
  emptyText: { flex: 1, fontSize: 11, fontWeight: "700", lineHeight: 17 },
  close: { alignItems: "center", borderRadius: 14, borderWidth: 1, marginTop: 18, padding: 13 },
  closeText: { fontSize: 12, fontWeight: "900" },
});
