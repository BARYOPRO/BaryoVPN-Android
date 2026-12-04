import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from "react-native";

import { FeedbackBanner } from "@/components/feedback-banner";
import { ScreenContainer } from "@/components/screen-container";
import { StatusBadge } from "@/components/baryo-ui";
import { useColors } from "@/hooks/use-colors";
import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";
import { useVpn, useVpnConnectionState } from "@/lib/vpn/VpnProvider";
import type { VpnMode } from "@/lib/vpn/types";

type IconName = keyof typeof MaterialIcons.glyphMap;
type EndpointKind = "SOCKS5" | "HTTP";

type Endpoint = {
  kind: EndpointKind;
  port: number;
  icon: IconName;
  description: string;
};

type Notice = { title: string; message: string };

const PROXY_ACCENT = "#0891B2";
const ENDPOINTS: Endpoint[] = [
  {
    kind: "SOCKS5",
    port: 10808,
    icon: "lan",
    description: "Best for Telegram, browsers and apps with SOCKS5 support.",
  },
  {
    kind: "HTTP",
    port: 8080,
    icon: "http",
    description: "For apps that ask for a manual HTTP or HTTPS proxy.",
  },
];

function SectionTitle({ title, caption }: { title: string; caption?: string }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeading}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
        {title}
      </Text>
      {caption ? (
        <Text style={[styles.sectionCaption, { color: colors.muted }]}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

function ModeOption({
  mode,
  selected,
  disabled,
  onPress,
}: {
  mode: VpnMode;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const isProxy = mode === "proxy";
  const accent = isProxy ? PROXY_ACCENT : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.modeOption,
        selected && { backgroundColor: accent },
        disabled && !selected && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <MaterialIcons
        name={isProxy ? "lan" : "phone-android"}
        size={20}
        color={selected ? "#FFFFFF" : accent}
      />
      <View style={styles.modeCopy}>
        <Text
          style={[
            styles.modeTitle,
            { color: selected ? "#FFFFFF" : colors.foreground },
          ]}
        >
          {isProxy ? "Local Proxy" : "Device VPN"}
        </Text>
        <Text
          style={[
            styles.modeDescription,
            { color: selected ? "#FFFFFFCC" : colors.muted },
          ]}
        >
          {isProxy
            ? "For apps that support a proxy."
            : "For device-wide traffic."}
        </Text>
      </View>
      {selected ? (
        <MaterialIcons name="check-circle" size={19} color="#FFFFFF" />
      ) : null}
    </Pressable>
  );
}

function EndpointCard({
  endpoint,
  address,
  enabled,
  onCopy,
  compact,
}: {
  endpoint: Endpoint;
  address: string;
  enabled: boolean;
  onCopy: (value: string) => void;
  compact: boolean;
}) {
  const colors = useColors();
  const accent = PROXY_ACCENT;
  return (
    <View
      style={[
        styles.endpointCard,
        compact ? styles.endpointCardCompact : styles.endpointCardWide,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={[styles.endpointIcon, { backgroundColor: `${accent}18` }]}>
        <MaterialIcons name={endpoint.icon} size={20} color={accent} />
      </View>
      <View style={styles.endpointBody}>
        <View style={styles.endpointTitleRow}>
          <Text style={[styles.endpointKind, { color: colors.foreground }]}>
            {endpoint.kind}
          </Text>
          <View
            style={[
              styles.endpointStatus,
              {
                backgroundColor: enabled
                  ? `${colors.success}18`
                  : `${colors.muted}16`,
              },
            ]}
          >
            <View
              style={[
                styles.endpointDot,
                { backgroundColor: enabled ? colors.success : colors.muted },
              ]}
            />
            <Text
              style={[
                styles.endpointStatusText,
                { color: enabled ? colors.success : colors.muted },
              ]}
            >
              {enabled ? "READY" : "OFF"}
            </Text>
          </View>
        </View>
        <Text style={[styles.endpointAddress, { color: colors.foreground }]}>
          {address}
        </Text>
        <Text style={[styles.endpointDescription, { color: colors.muted }]}>
          {endpoint.description}
        </Text>
      </View>
      <Pressable
        accessibilityLabel={`Copy ${endpoint.kind} endpoint`}
        accessibilityRole="button"
        onPress={() => onCopy(address)}
        style={({ pressed }) => [
          styles.copyButton,
          { backgroundColor: `${accent}14` },
          pressed && styles.pressed,
        ]}
      >
        <MaterialIcons name="content-copy" size={17} color={accent} />
        <Text style={[styles.copyText, { color: accent }]}>Copy</Text>
      </Pressable>
    </View>
  );
}

export default function ProxyScreen() {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const { settings, selectedProfile, updateSettings, connect, disconnect } =
    useVpn();
  const status = useVpnConnectionState();
  const [copied, setCopied] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [lanAddress, setLanAddress] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isRunning = status.state === "connected";
  const isBusy =
    status.state === "connecting" || status.state === "disconnecting";
  const runtimeActive = isRunning || isBusy;
  const proxyActive = settings.mode === "proxy" && isRunning;
  const compact = width < 390;
  const selectedName = selectedProfile?.name?.trim() || "No server selected";
  const endpointHost = settings.shareProxyOnLan
    ? (lanAddress ?? "PHONE-IP")
    : "127.0.0.1";
  const endpoints = useMemo(
    () =>
      ENDPOINTS.map((endpoint) => ({
        ...endpoint,
        address: `${endpointHost}:${endpoint.port}`,
      })),
    [endpointHost],
  );

  useEffect(() => {
    if (!settings.shareProxyOnLan) {
      setLanAddress(null);
      return;
    }
    let mounted = true;
    void BaryoVpnNative.getLocalNetworkAddressAsync()
      .then((address) => {
        if (mounted) setLanAddress(address);
      })
      .catch(() => {
        if (mounted) setLanAddress(null);
      });
    return () => {
      mounted = false;
    };
  }, [settings.shareProxyOnLan]);

  const copyEndpoint = async (address: string) => {
    await Clipboard.setStringAsync(address);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    setCopied(address);
    copyTimer.current = setTimeout(() => setCopied(null), 1800);
  };

  const changeMode = async (mode: VpnMode) => {
    if (runtimeActive) {
      setNotice({
        title: "Stop the proxy first",
        message:
          "Stop the current runtime before changing mode. This keeps the screen and the real Xray runtime in sync.",
      });
      return;
    }
    try {
      await updateSettings({ mode });
    } catch (error) {
      setNotice({
        title: "Mode not changed",
        message:
          error instanceof Error
            ? error.message
            : "The proxy mode could not be updated.",
      });
    }
  };

  const toggleRuntime = async () => {
    try {
      if (runtimeActive) {
        await disconnect();
        return;
      }
      if (!selectedProfile) {
        setNotice({
          title: "Select a server",
          message:
            "Choose a server in the Servers tab before starting Local Proxy.",
        });
        return;
      }
      if (settings.mode !== "proxy") await updateSettings({ mode: "proxy" });
      await connect("proxy");
    } catch (error) {
      setNotice({
        title: "Proxy unavailable",
        message:
          error instanceof Error
            ? error.message
            : "The local proxy could not be started.",
      });
    }
  };

  const toggleLanSharing = async (value: boolean) => {
    if (runtimeActive) {
      setNotice({
        title: "Stop the proxy first",
        message:
          "LAN sharing is applied when Local Proxy starts. Stop it, change this option, then start again.",
      });
      return;
    }
    try {
      await updateSettings({ shareProxyOnLan: value });
    } catch (error) {
      setNotice({
        title: "Setting not changed",
        message:
          error instanceof Error
            ? error.message
            : "LAN sharing could not be updated.",
      });
    }
  };

  return (
    <ScreenContainer className="flex-1">
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <View style={styles.kickerRow}>
              <View
                style={[styles.kickerDot, { backgroundColor: PROXY_ACCENT }]}
              />
              <Text style={[styles.eyebrow, { color: PROXY_ACCENT }]}>
                LOCAL CONNECTION
              </Text>
            </View>
            <Text style={[styles.title, { color: colors.foreground }]}>
              Proxy
            </Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>
              A simple bridge for proxy-aware apps.
            </Text>
          </View>
          <StatusBadge state={status.state} />
        </View>

        <View
          style={[
            styles.statusCard,
            {
              backgroundColor: `${PROXY_ACCENT}12`,
              borderColor: `${PROXY_ACCENT}32`,
            },
          ]}
        >
          <View style={[styles.statusIcon, { backgroundColor: PROXY_ACCENT }]}>
            <MaterialIcons
              name={proxyActive ? "wifi-tethering" : "lan"}
              size={24}
              color="#FFFFFF"
            />
          </View>
          <View style={styles.statusCopy}>
            <Text style={[styles.statusTitle, { color: colors.foreground }]}>
              Local Proxy
            </Text>
            <Text style={[styles.statusLine, { color: colors.muted }]}>
              {proxyActive
                ? `Running through ${selectedName}`
                : isBusy
                  ? "Starting or stopping the local runtime…"
                  : "Start it, then configure an app with one of the addresses below."}
            </Text>
          </View>
          <View
            style={[
              styles.statusChip,
              {
                backgroundColor: proxyActive
                  ? `${colors.success}20`
                  : `${colors.muted}16`,
              },
            ]}
          >
            <View
              style={[
                styles.statusChipDot,
                {
                  backgroundColor: proxyActive ? colors.success : colors.muted,
                },
              ]}
            />
            <Text
              style={[
                styles.statusChipText,
                { color: proxyActive ? colors.success : colors.muted },
              ]}
            >
              {proxyActive ? "ON" : isBusy ? "…" : "OFF"}
            </Text>
          </View>
        </View>

        <SectionTitle
          title="How should traffic leave this phone?"
          caption="Choose one mode before starting. You can change it any time the runtime is stopped."
        />
        <View
          style={[
            styles.modeSelector,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <ModeOption
            mode="proxy"
            selected={settings.mode === "proxy"}
            disabled={runtimeActive}
            onPress={() => void changeMode("proxy")}
          />
          <ModeOption
            mode="vpn"
            selected={settings.mode === "vpn"}
            disabled={runtimeActive}
            onPress={() => void changeMode("vpn")}
          />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: isBusy }}
          onPress={() => void toggleRuntime()}
          style={({ pressed }) => [
            styles.primaryButton,
            { backgroundColor: runtimeActive ? colors.error : PROXY_ACCENT },
            pressed && styles.pressed,
          ]}
        >
          <MaterialIcons
            name={runtimeActive ? "stop" : "play-arrow"}
            size={23}
            color="#FFFFFF"
          />
          <Text style={styles.primaryButtonText}>
            {isBusy
              ? "PLEASE WAIT"
              : runtimeActive
                ? "STOP LOCAL PROXY"
                : "START LOCAL PROXY"}
          </Text>
        </Pressable>
        {!selectedProfile ? (
          <Text style={[styles.actionHint, { color: colors.warning }]}>
            Select a server first; the start button will then be ready.
          </Text>
        ) : (
          <Text style={[styles.actionHint, { color: colors.muted }]}>
            {settings.mode === "proxy"
              ? "No Android VPN permission is needed. Only apps configured for this proxy use it."
              : "Starting here switches the next runtime to Local Proxy; Device VPN remains available in the selector."}
          </Text>
        )}

        <SectionTitle
          title="Use an endpoint"
          caption={
            settings.shareProxyOnLan
              ? lanAddress
                ? "This phone’s active LAN address is shown below. Share it only on a trusted network."
                : "The phone’s LAN address is unavailable right now. Connect to Wi‑Fi or hotspot and try again."
              : "Loopback is the safe default: the endpoints stay on this phone."
          }
        />
        <View
          style={[styles.endpointGrid, compact && styles.endpointGridCompact]}
        >
          {endpoints.map((endpoint) => (
            <EndpointCard
              key={endpoint.kind}
              endpoint={endpoint}
              address={endpoint.address}
              enabled={proxyActive}
              onCopy={copyEndpoint}
              compact={compact}
            />
          ))}
        </View>
        {copied ? (
          <View style={styles.copiedRow}>
            <MaterialIcons
              name="check-circle"
              size={16}
              color={colors.success}
            />
            <Text style={[styles.copiedText, { color: colors.success }]}>
              {copied} copied
            </Text>
          </View>
        ) : null}

        <SectionTitle
          title="Share with another device"
          caption="Keep this off unless another trusted device needs to use the proxy."
        />
        <View
          style={[
            styles.shareCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View
            style={[
              styles.shareIcon,
              { backgroundColor: `${colors.warning}18` },
            ]}
          >
            <MaterialIcons
              name="wifi-tethering"
              size={21}
              color={colors.warning}
            />
          </View>
          <View style={styles.shareCopy}>
            <Text style={[styles.shareTitle, { color: colors.foreground }]}>
              Allow trusted LAN clients
            </Text>
            <Text style={[styles.shareDescription, { color: colors.muted }]}>
              Opens the proxy beyond 127.0.0.1. There is no proxy password, so
              use a trusted network only.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Allow trusted LAN clients"
            disabled={runtimeActive}
            onValueChange={(value) => void toggleLanSharing(value)}
            thumbColor={settings.shareProxyOnLan ? PROXY_ACCENT : "#FFFFFF"}
            trackColor={{ false: colors.border, true: `${PROXY_ACCENT}80` }}
            value={Boolean(settings.shareProxyOnLan)}
          />
        </View>
        {settings.shareProxyOnLan ? (
          <FeedbackBanner
            severity="warning"
            title="Trusted network only"
            message="Stop Local Proxy and turn this off when sharing is finished. BaryoVPN does not add a password to these local listeners."
          />
        ) : null}

        <View
          style={[
            styles.guideCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.guideHeader}>
            <View
              style={[
                styles.guideIcon,
                { backgroundColor: `${PROXY_ACCENT}16` },
              ]}
            >
              <MaterialIcons
                name="tips-and-updates"
                size={20}
                color={PROXY_ACCENT}
              />
            </View>
            <View style={styles.guideCopy}>
              <Text style={[styles.guideTitle, { color: colors.foreground }]}>
                Quick setup
              </Text>
              <Text style={[styles.guideSubtitle, { color: colors.muted }]}>
                Three steps, no hidden settings.
              </Text>
            </View>
          </View>
          <View style={[styles.stepRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.stepNumber, { color: PROXY_ACCENT }]}>1</Text>
            <Text style={[styles.stepText, { color: colors.foreground }]}>
              Choose a server and start Local Proxy.
            </Text>
          </View>
          <View style={[styles.stepRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.stepNumber, { color: PROXY_ACCENT }]}>2</Text>
            <Text style={[styles.stepText, { color: colors.foreground }]}>
              Open the app’s own proxy settings.
            </Text>
          </View>
          <View style={[styles.stepRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.stepNumber, { color: PROXY_ACCENT }]}>3</Text>
            <Text style={[styles.stepText, { color: colors.foreground }]}>
              Use SOCKS5 port 10808, or HTTP port 8080.
            </Text>
          </View>
        </View>

        <View style={[styles.note, { backgroundColor: `${colors.primary}0D` }]}>
          <MaterialIcons name="info-outline" size={18} color={colors.primary} />
          <Text style={[styles.noteText, { color: colors.muted }]}>
            Local Proxy is not system-wide. Apps must support SOCKS5 or HTTP
            proxy settings; otherwise use Device VPN mode.
          </Text>
        </View>
      </ScrollView>

      <Modal
        visible={Boolean(notice)}
        transparent
        animationType="fade"
        onRequestClose={() => setNotice(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setNotice(null)}>
          <Pressable
            style={[
              styles.noticeCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            <View
              style={[
                styles.noticeIcon,
                { backgroundColor: `${PROXY_ACCENT}18` },
              ]}
            >
              <MaterialIcons
                name="info-outline"
                size={25}
                color={PROXY_ACCENT}
              />
            </View>
            <Text style={[styles.noticeTitle, { color: colors.foreground }]}>
              {notice?.title}
            </Text>
            <Text style={[styles.noticeBody, { color: colors.muted }]}>
              {notice?.message}
            </Text>
            <Pressable
              onPress={() => setNotice(null)}
              style={[styles.noticeButton, { backgroundColor: PROXY_ACCENT }]}
            >
              <Text style={styles.noticeButtonText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 34 },
  header: {
    alignItems: "flex-start",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  headerCopy: { flex: 1, paddingRight: 12 },
  kickerRow: { alignItems: "center", flexDirection: "row", gap: 6 },
  kickerDot: { borderRadius: 4, height: 7, width: 7 },
  eyebrow: { fontSize: 11, fontWeight: "900", letterSpacing: 1.1 },
  title: { fontSize: 24, fontWeight: "900", letterSpacing: -0.9, marginTop: 4 },
  subtitle: { fontSize: 12, fontWeight: "600", lineHeight: 18, marginTop: 3 },
  statusCard: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    marginTop: 18,
    padding: 14,
  },
  statusIcon: {
    alignItems: "center",
    borderRadius: 15,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  statusCopy: { flex: 1, minWidth: 0 },
  statusTitle: { fontSize: 13, fontWeight: "900" },
  statusLine: { fontSize: 12, fontWeight: "600", lineHeight: 18, marginTop: 3 },
  statusChip: {
    alignItems: "center",
    borderRadius: 9,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  statusChipDot: { borderRadius: 4, height: 7, width: 7 },
  statusChipText: { fontSize: 11, fontWeight: "900", letterSpacing: 0.4 },
  sectionHeading: { marginBottom: 9, marginTop: 24 },
  sectionTitle: { fontSize: 16, fontWeight: "900" },
  sectionCaption: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 3,
  },
  modeSelector: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 5,
    padding: 5,
  },
  modeOption: {
    alignItems: "center",
    borderRadius: 15,
    flexDirection: "row",
    gap: 10,
    minHeight: 62,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  modeCopy: { flex: 1, minWidth: 0 },
  modeTitle: { fontSize: 13, fontWeight: "900" },
  modeDescription: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 2,
  },
  primaryButton: {
    alignItems: "center",
    borderRadius: 16,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    marginTop: 12,
    minHeight: 53,
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  actionHint: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 16,
    marginHorizontal: 7,
    marginTop: 8,
    textAlign: "center",
  },
  endpointGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  endpointGridCompact: { flexDirection: "column" },
  endpointCard: {
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
    padding: 13,
  },
  endpointCardWide: { flex: 1, minWidth: 155 },
  endpointCardCompact: { width: "100%" },
  endpointIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  endpointBody: { flex: 1, minWidth: 0 },
  endpointTitleRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 6,
  },
  endpointKind: { fontSize: 11, fontWeight: "900", letterSpacing: 0.7 },
  endpointStatus: {
    alignItems: "center",
    borderRadius: 7,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  endpointDot: { borderRadius: 4, height: 6, width: 6 },
  endpointStatusText: { fontSize: 10, fontWeight: "900", letterSpacing: 0.4 },
  endpointAddress: {
    fontFamily: "monospace",
    fontSize: 13,
    fontWeight: "900",
    marginTop: 7,
  },
  endpointDescription: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 4,
  },
  copyButton: {
    alignItems: "center",
    alignSelf: "flex-start",
    borderRadius: 10,
    flexDirection: "row",
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  copyText: { fontSize: 12, fontWeight: "900" },
  copiedRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
    justifyContent: "center",
    marginTop: 7,
  },
  copiedText: { fontSize: 11, fontWeight: "800" },
  shareCard: {
    alignItems: "center",
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    padding: 13,
  },
  shareIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  shareCopy: { flex: 1, minWidth: 0 },
  shareTitle: { fontSize: 12, fontWeight: "900" },
  shareDescription: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 3,
  },
  guideCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 18,
    overflow: "hidden",
  },
  guideHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    padding: 13,
  },
  guideIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  guideCopy: { flex: 1 },
  guideTitle: { fontSize: 12, fontWeight: "900" },
  guideSubtitle: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 2,
  },
  stepRow: {
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  stepNumber: { fontSize: 12, fontWeight: "900", width: 16 },
  stepText: { flex: 1, fontSize: 12, fontWeight: "700", lineHeight: 18 },
  note: {
    alignItems: "flex-start",
    borderRadius: 16,
    flexDirection: "row",
    gap: 9,
    marginTop: 10,
    padding: 12,
  },
  noteText: { flex: 1, fontSize: 12, fontWeight: "600", lineHeight: 18 },
  modalBackdrop: {
    alignItems: "center",
    backgroundColor: "#00000088",
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  noticeCard: {
    alignItems: "center",
    borderRadius: 24,
    borderWidth: 1,
    maxWidth: 380,
    padding: 24,
    width: "100%",
  },
  noticeIcon: {
    alignItems: "center",
    borderRadius: 18,
    height: 56,
    justifyContent: "center",
    marginBottom: 14,
    width: 56,
  },
  noticeTitle: { fontSize: 17, fontWeight: "900", textAlign: "center" },
  noticeBody: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 8,
    textAlign: "center",
  },
  noticeButton: {
    alignItems: "center",
    borderRadius: 13,
    marginTop: 20,
    minWidth: 120,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  noticeButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.76, transform: [{ scale: 0.975 }] },
});
