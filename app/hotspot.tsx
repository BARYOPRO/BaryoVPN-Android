import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  Animated,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { StatusBadge } from "@/components/baryo-ui";
import { useColors } from "@/hooks/use-colors";
import { useVpn, useVpnConnectionState } from "@/lib/vpn/VpnProvider";
import {
  formatDiagnosticTimestamp,
  sanitizeDiagnosticMessage,
} from "@/lib/vpn/diagnostic-logs";
import {
  getHotspotGatewayPassword,
  saveHotspotGatewayPassword,
  deleteHotspotGatewayPassword,
} from "@/lib/vpn/store";
import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";
import {
  formatHostPort,
  formatGatewayObservationCount,
  getConnectivityLabel,
  getNetworkSummaryLabel,
} from "@/lib/hotspot/presentation";

type Notice = { title: string; message: string };
type IconName = keyof typeof MaterialIcons.glyphMap;
type NetworkState = Awaited<
  ReturnType<typeof BaryoVpnNative.getNetworkStateAsync>
>;
type HotspotTab = "overview" | "access" | "statistics" | "guide";
type Endpoint = {
  key: "socks5" | "http-connect";
  protocol: string;
  port: number;
  icon: IconName;
  description: string;
  color: string;
};

const ACCENT = "#7057F5";
const DEEP_ACCENT = "#24145F";
const AQUA = "#40E0BE";
const ENDPOINTS: Endpoint[] = [
  {
    key: "socks5",
    protocol: "SOCKS5",
    port: 10808,
    icon: "lan",
    description: "For apps that explicitly support a SOCKS proxy.",
    color: ACCENT,
  },
  {
    key: "http-connect",
    protocol: "HTTP + HTTPS",
    port: 8080,
    icon: "http",
    description: "Web traffic and secure HTTPS sites through the same proxy.",
    color: "#0D9C92",
  },
];
const TABS: { key: HotspotTab; label: string; icon: IconName }[] = [
  { key: "overview", label: "Overview", icon: "dashboard" },
  { key: "access", label: "Access", icon: "lan" },
  { key: "statistics", label: "Stats", icon: "monitor-heart" },
  { key: "guide", label: "Guide", icon: "menu-book" },
];

function formatTrafficBytes(bytes: number | undefined) {
  if (bytes === undefined || !Number.isSafeInteger(bytes) || bytes < 0)
    return "Unavailable";
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes;
  let unit = "B";
  for (const nextUnit of units) {
    value /= 1024;
    unit = nextUnit;
    if (value < 1024) break;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${unit}`;
}

function MetricCard({
  icon,
  label,
  value,
  tone,
}: {
  icon: IconName;
  label: string;
  value: string;
  tone: string;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.metricCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={[styles.metricIcon, { backgroundColor: `${tone}18` }]}>
        <MaterialIcons name={icon} size={18} color={tone} />
      </View>
      <View style={styles.metricCopy}>
        <Text style={[styles.metricLabel, { color: colors.muted }]}>
          {label}
        </Text>
        <Text
          style={[styles.metricValue, { color: colors.foreground }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {value}
        </Text>
      </View>
    </View>
  );
}

function SectionIntro({
  eyebrow,
  title,
  body,
}: {
  eyebrow: string;
  title: string;
  body: string;
}) {
  const colors = useColors();
  return (
    <View style={styles.sectionIntro}>
      <Text style={[styles.sectionEyebrow, { color: ACCENT }]}>{eyebrow}</Text>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
        {title}
      </Text>
      <Text style={[styles.sectionBody, { color: colors.muted }]}>{body}</Text>
    </View>
  );
}

function StepRow({
  number,
  title,
  body,
  last = false,
}: {
  number: string;
  title: string;
  body: string;
  last?: boolean;
}) {
  const colors = useColors();
  return (
    <View
      style={[styles.stepRow, !last && { borderBottomColor: colors.border }]}
    >
      <View style={styles.stepRail}>
        <View style={styles.stepNumber}>
          <Text style={styles.stepNumberText}>{number}</Text>
        </View>
        {!last ? <View style={styles.stepLine} /> : null}
      </View>
      <View style={styles.stepCopy}>
        <Text style={[styles.stepTitle, { color: colors.foreground }]}>
          {title}
        </Text>
        <Text style={[styles.stepBody, { color: colors.muted }]}>{body}</Text>
      </View>
    </View>
  );
}

function EndpointCard({
  endpoint,
  address,
  port,
  portDraft,
  saving,
  onPortDraftChange,
  onSavePort,
  onCopy,
}: {
  endpoint: Endpoint;
  address: string | null;
  port: number;
  portDraft: string;
  saving: boolean;
  onPortDraftChange: (value: string) => void;
  onSavePort: () => void;
  onCopy: (value: string, label: string) => void;
}) {
  const colors = useColors();
  const copyValue = address ? formatHostPort(address, port) : null;
  const dirty = portDraft.trim() !== String(port);
  return (
    <View
      style={[
        styles.endpointCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.endpointCardHeader}>
        <View
          style={[
            styles.endpointIcon,
            { backgroundColor: `${endpoint.color}16` },
          ]}
        >
          <MaterialIcons
            name={endpoint.icon}
            size={20}
            color={endpoint.color}
          />
        </View>
        <View style={styles.endpointCopy}>
          <Text
            style={[styles.endpointTitle, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {endpoint.protocol}
          </Text>
          <Text
            style={[styles.endpointCardSub, { color: colors.muted }]}
            numberOfLines={2}
          >
            {endpoint.description}
          </Text>
        </View>
      </View>
      <View
        style={[
          styles.endpointAddressBlock,
          { backgroundColor: colors.background, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.portLabel, { color: colors.muted }]}>
          LOCAL IP
        </Text>
        <Text
          selectable
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.72}
          style={[styles.endpointAddressValue, { color: colors.foreground }]}
        >
          {address ?? "Not detected"}
        </Text>
      </View>
      <View style={styles.portEditorHeader}>
        <Text style={[styles.portLabel, { color: colors.muted }]}>PORT</Text>
        <Text style={[styles.portHint, { color: colors.muted }]}>
          1024–65535
        </Text>
      </View>
      <View style={styles.portEditorRow}>
        <TextInput
          accessibilityLabel={`${endpoint.protocol} port`}
          value={portDraft}
          onChangeText={onPortDraftChange}
          keyboardType="number-pad"
          maxLength={5}
          selectTextOnFocus
          placeholder={String(port)}
          placeholderTextColor={colors.muted}
          style={[
            styles.portInput,
            {
              color: endpoint.color,
              backgroundColor: `${endpoint.color}0D`,
              borderColor: `${endpoint.color}32`,
            },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Apply ${endpoint.protocol} port`}
          disabled={saving || !dirty}
          onPress={onSavePort}
          style={({ pressed }) => [
            styles.portApplyButton,
            {
              backgroundColor: endpoint.color,
              opacity: saving || !dirty ? 0.45 : 1,
            },
            pressed && dirty && styles.pressed,
          ]}
        >
          <MaterialIcons name="check" size={17} color="#FFFFFF" />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Copy ${endpoint.protocol} address and port`}
        disabled={!copyValue}
        onPress={() =>
          copyValue && onCopy(copyValue, `${endpoint.protocol} address copied`)
        }
        style={({ pressed }) => [
          styles.endpointCopyButton,
          {
            borderColor: `${endpoint.color}30`,
            backgroundColor: `${endpoint.color}0C`,
            opacity: copyValue ? 1 : 0.45,
          },
          pressed && copyValue && styles.pressed,
        ]}
      >
        <MaterialIcons name="content-copy" size={15} color={endpoint.color} />
        <Text
          style={[styles.endpointCopyButtonText, { color: endpoint.color }]}
        >
          Copy address
        </Text>
      </Pressable>
    </View>
  );
}

function GatewayOrb({
  enabled,
  busy,
  disabled,
  onPress,
}: {
  enabled: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1800, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  const tone = enabled ? AQUA : ACCENT;
  const haloScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] });
  const haloOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.02] });

  return (
    <View style={styles.orbStage}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orbHalo,
          { backgroundColor: tone, opacity: haloOpacity, transform: [{ scale: haloScale }] },
        ]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={enabled ? "Stop Hotspot Gateway" : "Start Hotspot Gateway"}
        accessibilityState={{ busy, disabled, checked: enabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.gatewayOrb,
          { backgroundColor: tone, opacity: disabled ? 0.56 : 1 },
          pressed && styles.orbPressed,
        ]}
      >
        <View style={styles.orbInner}>
          <MaterialIcons
            name={busy ? "autorenew" : enabled ? "stop" : "power-settings-new"}
            size={35}
            color="#FFFFFF"
          />
          <Text style={styles.orbLabel}>{busy ? "WAIT" : enabled ? "STOP" : "START"}</Text>
        </View>
      </Pressable>
    </View>
  );
}

export default function HotspotScreen() {
  const colors = useColors();
  const router = useRouter();
  const { settings, selectedProfile, updateSettings, connect, disconnect } =
    useVpn();
  const status = useVpnConnectionState();
  const [activeTab, setActiveTab] = useState<HotspotTab>("overview");
  const [gatewaySnapshot, setGatewaySnapshot] = useState(() => {
    try {
      return BaryoVpnNative.getStatus();
    } catch {
      return null;
    }
  });
  const [gatewayLogs, setGatewayLogs] = useState<
    ReturnType<typeof BaryoVpnNative.getLogs>
  >([]);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [networkState, setNetworkState] = useState<NetworkState | null>(null);
  const [networkLoading, setNetworkLoading] = useState(true);
  const [gatewayBusy, setGatewayBusy] = useState(false);
  const [udpSaving, setUdpSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [gatewayUsername, setGatewayUsername] = useState(
    settings.hotspotGatewayUsername ?? "",
  );
  const [gatewayPassword, setGatewayPassword] = useState("");
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [showGatewayPassword, setShowGatewayPassword] = useState(false);
  const [socksPortDraft, setSocksPortDraft] = useState(
    String(settings.hotspotGatewaySocksPort ?? 10808),
  );
  const [httpPortDraft, setHttpPortDraft] = useState(
    String(settings.hotspotGatewayHttpPort ?? 8080),
  );
  const [portSaving, setPortSaving] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const networkRevision = useRef(0);
  const screenActive = useRef(false);
  const gatewayOperationInFlight = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (activeTab !== "statistics") return;
    let active = true;
    const refresh = () => {
      if (!active || AppState.currentState !== "active") return;
      try {
        setGatewaySnapshot(BaryoVpnNative.getStatus());
      } catch {
        if (active) setGatewaySnapshot(null);
      }
      try {
        setGatewayLogs(
          BaryoVpnNative.getLogs()
            .filter((entry) => entry.message.startsWith("[GATEWAY]"))
            .slice(0, 30),
        );
      } catch {
        if (active) setGatewayLogs([]);
      }
    };
    refresh();
    // Gateway counters are native snapshots; refreshing once per second keeps
    // the JS bridge and screen awake for no useful reason. Keep the view live
    // while reducing wakeups, with the existing immediate refresh on entry.
    const timer = setInterval(
      refresh,
      (settings.batterySaverMode ?? true) ? 3000 : 1500,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [activeTab, settings.batterySaverMode]);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () =>
      setKeyboardVisible(true),
    );
    const hide = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboardVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    setGatewayUsername(settings.hotspotGatewayUsername ?? "");
  }, [settings.hotspotGatewayUsername]);
  useEffect(() => {
    let active = true;
    void getHotspotGatewayPassword()
      .then((value) => {
        if (!active) return;
        setPasswordSaved(Boolean(value));
        // Keep the saved secret in the input so the user can reveal and verify it.
        if (value) setGatewayPassword(value);
      })
      .catch(() => {
        if (active) setPasswordSaved(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const applyGatewayAuth = async (
    enabled: boolean,
    saveNewPassword = false,
  ) => {
    if (authBusy) return;
    const username = gatewayUsername.trim();
    if (enabled && !/^[^:\s\x00-\x1f]{1,64}$/.test(username)) {
      setNotice({
        title: "Check the username",
        message:
          "Use 1–64 characters with no spaces, colon, or control characters.",
      });
      return;
    }
    if (
      saveNewPassword &&
      (gatewayPassword.length < 12 || gatewayPassword.length > 128)
    ) {
      setNotice({
        title: "Use a stronger password",
        message:
          "Choose 12–128 characters. A unique password is recommended because proxy authentication does not encrypt the LAN connection.",
      });
      return;
    }
    if (enabled && !saveNewPassword && !passwordSaved) {
      setNotice({
        title: "Save a password first",
        message:
          "Enter a password and choose Save credentials before enabling authentication.",
      });
      return;
    }
    setAuthBusy(true);
    const wasActive = runtimeActive;
    let settingsSaved = false;
    let credentialsChanged = false;
    let reconnectAttempted = false;
    try {
      if (wasActive) await disconnect();
      if (saveNewPassword) {
        await saveHotspotGatewayPassword(gatewayPassword);
        credentialsChanged = true;
        setPasswordSaved(true);
      }
      if (!enabled) {
        await deleteHotspotGatewayPassword();
        credentialsChanged = true;
        setPasswordSaved(false);
      }
      await updateSettings({
        hotspotGatewayAuthEnabled: enabled,
        hotspotGatewayUsername: enabled
          ? username
          : settings.hotspotGatewayUsername,
      });
      settingsSaved = true;
      if (wasActive) {
        reconnectAttempted = true;
        await connect(settings.mode, {
          settingsOverride: {
            hotspotGatewayAuthEnabled: enabled,
            hotspotGatewayUsername: enabled
              ? username
              : settings.hotspotGatewayUsername,
          },
        });
      }
      setNotice({
        title: enabled ? "Authentication enabled" : "Authentication disabled",
        message: wasActive
          ? "The VPN restarted and both proxy ports now use the updated access setting."
          : "The setting will apply the next time the VPN connects.",
      });
    } catch (error) {
      setNotice({
        title:
          settingsSaved && reconnectAttempted
            ? "Access settings saved, but Gateway did not reconnect"
            : "Could not update Gateway access",
        message:
          settingsSaved && reconnectAttempted
            ? "The access setting is saved, but Gateway did not reconnect. Reconnect BaryoVPN to apply it."
            : credentialsChanged && !settingsSaved
              ? "The credential may have changed, but the Gateway setting was not confirmed. Review the access settings before reconnecting."
              : error instanceof Error
                ? error.message
                : "Try again.",
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const runtimeActive =
    status.state === "connected" ||
    status.state === "connecting" ||
    status.state === "disconnecting";
  const vpnConnected = settings.mode === "vpn" && status.state === "connected";
  const gatewayEnabled = settings.hotspotGatewayEnabled === true;
  const gatewayUdpEnabled =
    settings.hotspotGatewayUdpEnabled ?? settings.enableUdp;
  const localAddress = networkState?.localAddress?.trim() || null;

  useEffect(() => {
    setSocksPortDraft(String(settings.hotspotGatewaySocksPort ?? 10808));
    setHttpPortDraft(String(settings.hotspotGatewayHttpPort ?? 8080));
  }, [settings.hotspotGatewaySocksPort, settings.hotspotGatewayHttpPort]);

  const saveGatewayPort = async (key: "socks5" | "http-connect") => {
    if (portSaving) return;
    const raw = key === "socks5" ? socksPortDraft.trim() : httpPortDraft.trim();
    const port = Number(raw);
    const currentOther =
      key === "socks5"
        ? (settings.hotspotGatewayHttpPort ?? 8080)
        : (settings.hotspotGatewaySocksPort ?? 10808);
    const otherDraft = Number(
      (key === "socks5" ? httpPortDraft : socksPortDraft).trim(),
    );
    if (
      !/^\d{1,5}$/.test(raw) ||
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535
    ) {
      setNotice({
        title: "Invalid port",
        message: "Enter a whole-number port from 1024 to 65535.",
      });
      return;
    }
    if (
      port === currentOther ||
      (Number.isInteger(otherDraft) &&
        otherDraft >= 1024 &&
        otherDraft <= 65535 &&
        port === otherDraft)
    ) {
      setNotice({
        title: "Ports must be different",
        message: "Choose a different port for SOCKS5 and HTTP + HTTPS.",
      });
      return;
    }
    const oldPort =
      key === "socks5"
        ? (settings.hotspotGatewaySocksPort ?? 10808)
        : (settings.hotspotGatewayHttpPort ?? 8080);
    if (port === oldPort) return;
    const patch =
      key === "socks5"
        ? { hotspotGatewaySocksPort: port }
        : { hotspotGatewayHttpPort: port };
    const shouldRestart = gatewayEnabled && runtimeActive;
    let saved = false;
    let reconnectAttempted = false;
    setPortSaving(key);
    try {
      if (shouldRestart) await disconnect();
      await updateSettings(patch);
      saved = true;
      if (shouldRestart) reconnectAttempted = true;
      if (shouldRestart)
        await connect("vpn", {
          settingsOverride: {
            ...patch,
            mode: "vpn",
            hotspotGatewayEnabled: true,
          },
        });
      setNotice({
        title: "Port updated",
        message: shouldRestart
          ? "The Gateway restarted with the new port."
          : "The new port will be used the next time Hotspot Gateway connects.",
      });
    } catch (error) {
      setNotice({
        title:
          saved && reconnectAttempted
            ? "Port saved, but Gateway did not reconnect"
            : "Could not update port",
        message:
          saved && reconnectAttempted
            ? "The new port is saved, but the Gateway did not reconnect. Reconnect BaryoVPN to apply it."
            : error instanceof Error
              ? error.message
              : "Check the port and try again.",
      });
    } finally {
      setPortSaving(null);
    }
  };

  const saveGatewayUdpSetting = async (value: boolean) => {
    if (udpSaving || value === gatewayUdpEnabled) return;
    const patch = { hotspotGatewayUdpEnabled: value };
    const shouldRestart = gatewayEnabled && status.state === "connected";
    let saved = false;
    setUdpSaving(true);
    try {
      await updateSettings(patch);
      saved = true;
      if (shouldRestart) {
        await disconnect();
        await connect("vpn", {
          settingsOverride: {
            ...patch,
            mode: "vpn",
            hotspotGatewayEnabled: true,
          },
        });
      }
      setNotice({
        title: value ? "SOCKS5 UDP enabled" : "SOCKS5 UDP disabled",
        message: shouldRestart
          ? "Hotspot Gateway restarted with the new UDP policy. HTTP + HTTPS remains TCP-only."
          : "The saved policy applies the next time Hotspot Gateway connects. HTTP + HTTPS remains TCP-only.",
      });
    } catch (error) {
      setNotice({
        title: "Could not apply the UDP setting",
        message: saved
          ? "The preference was saved, but the Gateway did not reconnect. Reconnect BaryoVPN to apply it."
          : error instanceof Error
            ? error.message
            : "Try again.",
      });
    } finally {
      setUdpSaving(false);
    }
  };
  const routeName = useMemo(
    () => getNetworkSummaryLabel(networkState, networkLoading),
    [networkLoading, networkState],
  );
  const wifiValue = getConnectivityLabel(
    networkState,
    networkLoading,
    networkState?.wifiConnected,
  );
  const mobileValue = getConnectivityLabel(
    networkState,
    networkLoading,
    networkState?.mobileConnected,
  );
  const gatewayTone = gatewayBusy
    ? colors.warning
    : gatewayEnabled
      ? colors.success
      : colors.muted;

  const refreshNetwork = useCallback(() => {
    if (!screenActive.current) return;
    const requestId = ++networkRevision.current;
    setNetworkLoading(true);
    void Promise.resolve()
      .then(() => BaryoVpnNative.getNetworkStateAsync())
      .then((snapshot) => {
        if (!screenActive.current || networkRevision.current !== requestId)
          return;
        setNetworkState(snapshot);
        setNetworkLoading(false);
      })
      .catch(() => {
        if (!screenActive.current || networkRevision.current !== requestId)
          return;
        setNetworkState(null);
        setNetworkLoading(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    screenActive.current = true;
    let networkSubscription: { remove: () => void } | null = null;
    try {
      networkSubscription = BaryoVpnNative.addListener(
        "networkStateChanged",
        (snapshot) => {
          if (!active) return;
          networkRevision.current += 1;
          setNetworkState(snapshot);
          setNetworkLoading(false);
        },
      );
    } catch {
      // A web preview or older native runtime can still use the snapshot refresh.
    }
    refreshNetwork();
    const appStateSubscription = AppState.addEventListener(
      "change",
      (state) => {
        if (active && state === "active") refreshNetwork();
      },
    );
    return () => {
      active = false;
      screenActive.current = false;
      networkRevision.current += 1;
      try {
        networkSubscription?.remove();
      } catch {
        // A late native teardown must not block the remaining cleanup.
      }
      appStateSubscription.remove();
    };
  }, [refreshNetwork]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const copyValue = async (value: string, label: string) => {
    try {
      await Clipboard.setStringAsync(value);
      if (!screenActive.current) return;
      setCopyToast(label);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => {
        if (screenActive.current) setCopyToast(null);
      }, 1800);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined,
      );
    } catch {
      if (screenActive.current) {
        setNotice({
          title: "Could not copy",
          message: "Please select and copy the connection detail manually.",
        });
      }
    }
  };

  const selectTab = (tab: HotspotTab) => {
    setActiveTab(tab);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const toggleGateway = async (value: boolean) => {
    if (gatewayOperationInFlight.current) return;
    if (value && !selectedProfile) {
      setNotice({
        title: "Choose a server first",
        message:
          "Select a server, then turn on this switch. BaryoVPN will connect automatically.",
      });
      return;
    }

    const previousMode = settings.mode;
    const previousSettings = {
      hotspotGatewayEnabled: settings.hotspotGatewayEnabled === true,
      mode: previousMode,
    };
    const targetMode = value ? "vpn" : previousMode;
    const wasActive = runtimeActive;
    let disconnectAttempted = false;
    let disconnectedForChange = false;
    gatewayOperationInFlight.current = true;
    setGatewayBusy(true);
    setNotice(null);
    try {
      await updateSettings(
        value
          ? { hotspotGatewayEnabled: true, mode: "vpn" }
          : { hotspotGatewayEnabled: false },
      );
      if (wasActive) {
        disconnectAttempted = true;
        await disconnect();
        disconnectedForChange = true;
      }
      if (value || wasActive) {
        await connect(targetMode, {
          settingsOverride: {
            hotspotGatewayEnabled: value,
            mode: targetMode,
          },
        });
      }
    } catch (error) {
      const rollbackWarnings: string[] = [];
      try {
        await updateSettings(previousSettings);
      } catch (rollbackError) {
        rollbackWarnings.push(
          rollbackError instanceof Error
            ? `Saved settings could not be restored: ${rollbackError.message}`
            : "Saved settings could not be restored.",
        );
      }
      let nativeStopConfirmed = disconnectedForChange;
      if (wasActive && disconnectAttempted && !nativeStopConfirmed) {
        const stopCheckDeadline = Date.now() + 900;
        while (!nativeStopConfirmed && Date.now() < stopCheckDeadline) {
          try {
            const nativeStatus = BaryoVpnNative.getStatus();
            nativeStopConfirmed =
              !nativeStatus.stopPending &&
              (nativeStatus.state === "disconnected" ||
                nativeStatus.state === "error");
          } catch {
            // Without native confirmation, do not start a second VPN runtime.
          }
          if (!nativeStopConfirmed && Date.now() < stopCheckDeadline) {
            await new Promise<void>((resolve) => setTimeout(resolve, 150));
          }
        }
        if (!nativeStopConfirmed) {
          rollbackWarnings.push(
            "Android did not confirm that the previous tunnel stopped. It was not restarted to avoid overlapping VPN services; check VPN status and retry once it settles.",
          );
        }
      }
      if (wasActive && nativeStopConfirmed) {
        try {
          await connect(previousMode, {
            settingsOverride: previousSettings,
          });
        } catch (rollbackError) {
          rollbackWarnings.push(
            rollbackError instanceof Error
              ? `The previous VPN/proxy connection could not be restored: ${rollbackError.message}`
              : "The previous VPN/proxy connection could not be restored.",
          );
        }
      }
      if (screenActive.current) {
        const originalMessage =
          error instanceof Error
            ? error.message
            : "BaryoVPN could not apply the Hotspot Gateway change.";
        setNotice({
          title: value
            ? "Could not start Hotspot Gateway"
            : "Could not apply Gateway change",
          message: [originalMessage, ...rollbackWarnings].join(" "),
        });
      }
    } finally {
      gatewayOperationInFlight.current = false;
      if (screenActive.current) setGatewayBusy(false);
      refreshNetwork();
    }
  };

  const openAndroidSettings = async () => {
    try {
      await BaryoVpnNative.openTetheringSettingsAsync();
    } catch {
      if (screenActive.current) {
        setNotice({
          title: "Settings could not open",
          message:
            "Open your Android Wi-Fi or hotspot settings from the device Settings app.",
        });
      }
    }
  };

  const copiedAddress = localAddress
    ? () => void copyValue(localAddress, "Local address copied")
    : undefined;

  return (
    <ScreenContainer
      edges={["top", "left", "right", "bottom"]}
      className="flex-1"
    >
      <View style={styles.screen}>
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
            onPress={() => router.back()}
            style={({ pressed }) => [
              styles.backButton,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <MaterialIcons
              name="arrow-back"
              size={21}
              color={colors.foreground}
            />
          </Pressable>
          <View style={styles.brandMark}>
            <MaterialIcons name="wifi-tethering" size={22} color="#FFFFFF" />
          </View>
          <View style={styles.topCopy}>
            <Text style={[styles.topEyebrow, { color: colors.muted }]}>
              BARYO VPN · LOCAL PROXY
            </Text>
            <Text style={[styles.pageTitle, { color: colors.foreground }]}>
              Hotspot Gateway
            </Text>
          </View>
          <StatusBadge state={status.state} />
        </View>

        <View
          style={[
            styles.tabBar,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {TABS.map((tab) => {
            const selected = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                accessibilityLabel={`Open ${tab.label} tab`}
                accessibilityState={{ selected }}
                onPress={() => selectTab(tab.key)}
                style={({ pressed }) => [
                  styles.tabButton,
                  selected && { backgroundColor: DEEP_ACCENT },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name={tab.icon}
                  size={17}
                  color={selected ? "#FFFFFF" : colors.muted}
                />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[
                    styles.tabLabel,
                    { color: selected ? "#FFFFFF" : colors.muted },
                    selected && styles.tabLabelSelected,
                  ]}
                >
                  {tab.label}
                </Text>
                {selected ? <View style={styles.tabIndicator} /> : null}
              </Pressable>
            );
          })}
        </View>

        <View
          style={[
            styles.globalStatusRibbon,
            {
              backgroundColor: gatewayEnabled ? `${AQUA}0D` : colors.surface,
              borderColor: gatewayEnabled ? `${AQUA}40` : colors.border,
            },
          ]}
        >
          <View style={[styles.globalStatusIcon, { backgroundColor: `${gatewayTone}18` }]}>
            <MaterialIcons
              name={gatewayBusy ? "autorenew" : gatewayEnabled ? "wifi-tethering" : "power"}
              size={18}
              color={gatewayTone}
            />
          </View>
          <View style={styles.globalStatusCopy}>
            <Text style={[styles.globalStatusTitle, { color: colors.foreground }]}> 
              {gatewayBusy ? "Starting Hotspot Gateway" : gatewayEnabled ? "Hotspot Gateway is active" : "Hotspot Gateway is ready"}
            </Text>
            <Text style={[styles.globalStatusBody, { color: colors.muted }]} numberOfLines={1}>
              {selectedProfile ? `${selectedProfile.name} · ${routeName}` : "Choose a server before starting"}
            </Text>
          </View>
          <View style={[styles.globalStatusBadge, { backgroundColor: `${gatewayTone}18` }]}> 
            <Text style={[styles.globalStatusBadgeText, { color: gatewayTone }]}> 
              {gatewayBusy ? "WAIT" : gatewayEnabled ? "ON" : "OFF"}
            </Text>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator
          alwaysBounceVertical
          nestedScrollEnabled
          removeClippedSubviews={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentInsetAdjustmentBehavior="never"
        >
          {copyToast ? (
            <View style={styles.toast}>
              <MaterialIcons name="check-circle" size={16} color={AQUA} />
              <Text style={styles.toastText}>{copyToast}</Text>
            </View>
          ) : null}

          {activeTab === "overview" ? (
            <>
              <View style={styles.hero}>
                <View style={styles.heroGlowLarge} />
                <View style={styles.heroGlowSmall} />
                <View style={styles.heroTop}>
                  <View style={styles.heroIcon}>
                    <MaterialIcons
                      name="router"
                      size={24}
                      color={DEEP_ACCENT}
                    />
                  </View>
                  <View style={styles.heroCopy}>
                    <Text style={styles.heroEyebrow}>BARYO · HOTSPOT</Text>
                    <Text style={styles.heroTitle}>Your proxy gateway</Text>
                  </View>
                  <View
                    style={[
                      styles.heroState,
                      {
                        backgroundColor: gatewayEnabled
                          ? `${AQUA}2B`
                          : "#FFFFFF1C",
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.stateDot,
                        { backgroundColor: gatewayEnabled ? AQUA : "#D8D2F3" },
                      ]}
                    />
                    <Text style={styles.heroStateText}>
                      {gatewayEnabled ? "ON" : "OFF"}
                    </Text>
                  </View>
                </View>
                <Text style={styles.heroBody}>
                  Share proxy access to this phone’s VPN route. Each connected
                  device must manually set the local address and SOCKS5 or HTTP
                  port; this is not transparent tethering.
                </Text>
                <View style={styles.heroFoot}>
                  <MaterialIcons name="bolt" size={15} color="#D4CDFF" />
                  <Text style={styles.heroFootText}>
                    One switch starts BaryoVPN automatically
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.routeCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.routeIcon}>
                  <MaterialIcons name="swap-horiz" size={20} color={ACCENT} />
                </View>
                <View style={styles.routeCopy}>
                  <Text style={[styles.routeLabel, { color: colors.muted }]}>
                    DETECTED NETWORKS
                  </Text>
                  <Text
                    style={[styles.routeValue, { color: colors.foreground }]}
                  >
                    {routeName}
                  </Text>
                  <Text style={[styles.routeHint, { color: colors.muted }]}>
                    Android selects the route used by the VPN.
                  </Text>
                </View>
                <View style={styles.liveTag}>
                  <View
                    style={[
                      styles.liveDot,
                      {
                        backgroundColor: networkState
                          ? AQUA
                          : networkLoading
                            ? colors.warning
                            : colors.muted,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.liveTagText,
                      {
                        color: networkState
                          ? "#168D7A"
                          : networkLoading
                            ? colors.warning
                            : colors.muted,
                      },
                    ]}
                  >
                    {networkState
                      ? "LIVE"
                      : networkLoading
                        ? "CHECKING"
                        : "UNAVAILABLE"}
                  </Text>
                </View>
              </View>

              <View style={styles.metricRow}>
                <MetricCard
                  icon="wifi"
                  label="WI-FI NETWORK"
                  value={wifiValue}
                  tone={
                    networkState?.wifiConnected ? colors.success : colors.muted
                  }
                />
                <MetricCard
                  icon="signal-cellular-alt"
                  label="MOBILE DATA"
                  value={mobileValue}
                  tone={
                    networkState?.mobileConnected
                      ? colors.success
                      : colors.muted
                  }
                />
              </View>

              <View
                style={[
                  styles.controlCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.orbControlHeader}>
                  <View style={styles.orbControlCopy}>
                    <Text style={[styles.controlTitle, { color: colors.foreground }]}> 
                      Hotspot Gateway
                    </Text>
                    <Text style={[styles.controlBody, { color: colors.muted }]}> 
                      {gatewayBusy
                        ? "Applying your settings…"
                        : gatewayEnabled
                          ? "Your gateway and Device VPN are managed together."
                          : "Tap the orb to start a protected local gateway."}
                    </Text>
                  </View>
                  <View style={[styles.orbStatusPill, { backgroundColor: `${gatewayTone}18` }]}> 
                    <View style={[styles.orbStatusDot, { backgroundColor: gatewayTone }]} />
                    <Text style={[styles.orbStatusText, { color: gatewayTone }]}> 
                      {gatewayBusy ? "STARTING" : gatewayEnabled ? "ACTIVE" : "READY"}
                    </Text>
                  </View>
                </View>
                <GatewayOrb
                  enabled={gatewayEnabled}
                  busy={gatewayBusy}
                  disabled={gatewayBusy}
                  onPress={() => void toggleGateway(!gatewayEnabled)}
                />
                <View
                  style={[
                    styles.controlFoot,
                    { borderTopColor: colors.border },
                  ]}
                >
                  <MaterialIcons
                    name={gatewayEnabled ? "verified-user" : "info-outline"}
                    size={15}
                    color={gatewayTone}
                  />
                  <Text
                    style={[styles.controlFootText, { color: colors.muted }]}
                  >
                    {gatewayBusy
                      ? "Starting or reconnecting BaryoVPN automatically."
                      : gatewayEnabled
                        ? "No proxy password is set; share access only on a network you trust."
                        : "Choose a server first; no separate Connect button is needed."}
                  </Text>
                </View>
              </View>

              {gatewayEnabled && !vpnConnected ? (
                <View
                  style={[
                    styles.statusCard,
                    {
                      backgroundColor: `${colors.warning}10`,
                      borderColor: `${colors.warning}38`,
                    },
                  ]}
                >
                  <MaterialIcons
                    name={
                      gatewayBusy || status.state === "connecting"
                        ? "autorenew"
                        : "shield-moon"
                    }
                    size={19}
                    color={colors.warning}
                  />
                  <View style={styles.statusCopy}>
                    <Text
                      style={[styles.statusTitle, { color: colors.foreground }]}
                    >
                      {gatewayBusy || status.state === "connecting"
                        ? "Connecting automatically"
                        : status.state === "error"
                          ? "Connection needs attention"
                          : "Waiting for VPN protection"}
                    </Text>
                    <Text style={[styles.statusBody, { color: colors.muted }]}>
                      {status.state === "error" && status.error
                        ? status.error
                        : "The gateway becomes ready when BaryoVPN finishes connecting."}
                    </Text>
                  </View>
                </View>
              ) : null}

              <View
                style={[
                  styles.quickAddress,
                  {
                    backgroundColor: `${ACCENT}0C`,
                    borderColor: `${ACCENT}28`,
                  },
                ]}
              >
                <View style={styles.quickAddressIcon}>
                  <MaterialIcons name="devices" size={19} color={ACCENT} />
                </View>
                <View style={styles.quickAddressCopy}>
                  <Text
                    style={[styles.quickAddressLabel, { color: colors.muted }]}
                  >
                    LOCAL NETWORK ADDRESS
                  </Text>
                  <Text
                    style={[
                      styles.quickAddressValue,
                      { color: colors.foreground },
                    ]}
                  >
                    {localAddress ??
                      (networkLoading
                        ? "Checking local address"
                        : "Local address unavailable")}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Copy local network address"
                  accessibilityState={{ disabled: !localAddress }}
                  disabled={!localAddress}
                  onPress={copiedAddress}
                  style={({ pressed }) => [
                    styles.quickCopyButton,
                    !localAddress && styles.disabled,
                    pressed && localAddress && styles.pressed,
                  ]}
                >
                  <MaterialIcons
                    name="content-copy"
                    size={17}
                    color={localAddress ? ACCENT : colors.muted}
                  />
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => selectTab("access")}
                style={({ pressed }) => [
                  styles.nextTabCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.nextTabIcon}>
                  <MaterialIcons name="lan" size={19} color="#0D9C92" />
                </View>
                <View style={styles.nextTabCopy}>
                  <Text
                    style={[styles.nextTabTitle, { color: colors.foreground }]}
                  >
                    Access details
                  </Text>
                  <Text style={[styles.nextTabBody, { color: colors.muted }]}>
                    View ports and copy a ready-to-enter address.
                  </Text>
                </View>
                <MaterialIcons
                  name="chevron-right"
                  size={22}
                  color={colors.muted}
                />
              </Pressable>
            </>
          ) : null}

          {activeTab === "access" ? (
            <>
              <SectionIntro
                eyebrow="ACCESS · LOCAL NETWORK"
                title="Connection details"
                body="Use these details on a device connected to the same Wi-Fi or hotspot. Copy gives host:port; choose the matching proxy type in the other app."
              />
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  padding: 14,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: vpnConnected
                    ? `${colors.success}45`
                    : colors.border,
                  backgroundColor: vpnConnected
                    ? `${colors.success}10`
                    : colors.surface,
                }}
              >
                <MaterialIcons
                  name={vpnConnected ? "verified" : "vpn-key"}
                  size={22}
                  color={vpnConnected ? colors.success : colors.muted}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 10,
                      fontWeight: "800",
                      letterSpacing: 0.8,
                    }}
                  >
                    {vpnConnected
                      ? "ACTIVE SERVER PROTOCOL"
                      : "SERVER PROTOCOL"}
                  </Text>
                  <Text
                    style={{
                      color: colors.foreground,
                      fontSize: 14,
                      fontWeight: "800",
                      marginTop: 3,
                    }}
                  >
                    {vpnConnected && selectedProfile
                      ? `${selectedProfile.protocol.toUpperCase()} · ${selectedProfile.name}`
                      : vpnConnected
                        ? "Connected · protocol details unavailable"
                        : "Not connected"}
                  </Text>
                </View>
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 999,
                    backgroundColor: vpnConnected
                      ? `${colors.success}18`
                      : `${colors.muted}18`,
                  }}
                >
                  <Text
                    style={{
                      color: vpnConnected ? colors.success : colors.muted,
                      fontSize: 10,
                      fontWeight: "900",
                    }}
                  >
                    {vpnConnected ? "ACTIVE" : "OFF"}
                  </Text>
                </View>
              </View>
              <View style={styles.localAddressBar}>
                <View style={styles.localAddressBarCopy}>
                  <Text style={[styles.addressLabel, { color: colors.muted }]}>
                    THIS DEVICE · LOCAL IP
                  </Text>
                  <Text
                    selectable
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    style={[
                      styles.localAddressBarValue,
                      { color: colors.foreground },
                    ]}
                  >
                    {localAddress ??
                      (networkLoading ? "Checking…" : "Not detected")}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Refresh network address"
                  onPress={refreshNetwork}
                  style={({ pressed }) => [
                    styles.iconButton,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialIcons name="refresh" size={18} color={ACCENT} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Copy local IP address"
                  disabled={!localAddress}
                  onPress={copiedAddress}
                  style={({ pressed }) => [
                    styles.iconButton,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                    !localAddress && styles.disabled,
                    pressed && localAddress && styles.pressed,
                  ]}
                >
                  <MaterialIcons
                    name="content-copy"
                    size={16}
                    color={localAddress ? ACCENT : colors.muted}
                  />
                </Pressable>
              </View>
              <View style={styles.protocolHeading}>
                <View>
                  <Text style={[styles.sectionEyebrow, { color: ACCENT }]}>
                    PROXY ACCESS
                  </Text>
                  <Text
                    style={[
                      styles.protocolSectionTitle,
                      { color: colors.foreground },
                    ]}
                  >
                    Choose a connection type
                  </Text>
                </View>
                <View style={styles.protocolCount}>
                  <Text style={styles.protocolCountText}>2 CARDS</Text>
                </View>
              </View>
              <View style={styles.endpointList}>
                {ENDPOINTS.map((endpoint) => {
                  const port =
                    endpoint.key === "socks5"
                      ? (settings.hotspotGatewaySocksPort ?? endpoint.port)
                      : (settings.hotspotGatewayHttpPort ?? endpoint.port);
                  const draft =
                    endpoint.key === "socks5" ? socksPortDraft : httpPortDraft;
                  return (
                    <EndpointCard
                      key={endpoint.key}
                      endpoint={endpoint}
                      address={localAddress}
                      port={port}
                      portDraft={draft}
                      saving={portSaving === endpoint.key}
                      onPortDraftChange={
                        endpoint.key === "socks5"
                          ? setSocksPortDraft
                          : setHttpPortDraft
                      }
                      onSavePort={() => void saveGatewayPort(endpoint.key)}
                      onCopy={copyValue}
                    />
                  );
                })}
              </View>
              <View
                style={{
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: 20,
                  padding: 15,
                  gap: 12,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 12,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: `${ACCENT}15`,
                    }}
                  >
                    <MaterialIcons name="swap-horiz" size={21} color={ACCENT} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: colors.foreground,
                        fontSize: 15,
                        fontWeight: "900",
                      }}
                    >
                      Transport compatibility
                    </Text>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: 11,
                        lineHeight: 16,
                        marginTop: 3,
                      }}
                    >
                      TCP is always available. UDP is optional for SOCKS5.
                    </Text>
                  </View>
                </View>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingVertical: 10,
                    paddingHorizontal: 11,
                    borderRadius: 14,
                    backgroundColor: colors.background,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: colors.foreground,
                        fontSize: 13,
                        fontWeight: "800",
                      }}
                    >
                      Allow UDP on SOCKS5
                    </Text>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: 10,
                        lineHeight: 15,
                        marginTop: 3,
                      }}
                    >
                      {gatewayUdpEnabled
                        ? "Enabled · SOCKS5 TCP and UDP share the VPN route."
                        : "Disabled · SOCKS5 remains available for TCP."}
                    </Text>
                  </View>
                  <Switch
                    accessibilityRole="switch"
                    accessibilityLabel="Allow UDP on SOCKS5 Gateway"
                    value={gatewayUdpEnabled}
                    disabled={
                      udpSaving ||
                      gatewayBusy ||
                      authBusy ||
                      portSaving !== null
                    }
                    onValueChange={(value) => void saveGatewayUdpSetting(value)}
                  />
                </View>
                <Text
                  style={{ color: colors.muted, fontSize: 11, lineHeight: 17 }}
                >
                  TCP and UDP use the same BaryoVPN profile and outbound route.
                  There is no separate speed cap, and their real throughput is
                  not guaranteed to be equal. HTTP + HTTPS uses HTTP CONNECT
                  (TCP only), so this switch affects SOCKS5 UDP only.
                </Text>
                {udpSaving ? (
                  <Text
                    style={{ color: ACCENT, fontSize: 10, fontWeight: "800" }}
                  >
                    Applying transport setting…
                  </Text>
                ) : null}
              </View>
              <View
                style={[
                  styles.httpsCard,
                  {
                    backgroundColor: `${colors.success}0E`,
                    borderColor: `${colors.success}30`,
                  },
                ]}
              >
                <View style={styles.httpsIcon}>
                  <MaterialIcons
                    name="lock-outline"
                    size={19}
                    color={colors.success}
                  />
                </View>
                <View style={styles.httpsCopy}>
                  <Text
                    style={[styles.httpsTitle, { color: colors.foreground }]}
                  >
                    One HTTP port also handles HTTPS
                  </Text>
                  <Text style={[styles.httpsBody, { color: colors.muted }]}>
                    Secure sites use HTTP CONNECT through the same port shown in
                    the HTTP + HTTPS card. There is no separate HTTPS port.
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.availabilityNote,
                  {
                    backgroundColor: `${colors.warning}10`,
                    borderColor: `${colors.warning}30`,
                  },
                ]}
              >
                <MaterialIcons
                  name="info-outline"
                  size={17}
                  color={colors.warning}
                />
                <Text
                  style={[styles.availabilityText, { color: colors.muted }]}
                >
                  {gatewayEnabled && vpnConnected
                    ? settings.hotspotGatewayAuthEnabled
                      ? "Both proxy ports require your username and password. The local connection still has no TLS; use only a trusted network and turn Gateway off when finished."
                      : "No proxy password or TLS is set. Any reachable device may connect; HTTPS sites still use their own TLS through CONNECT. Use a trusted network and turn Gateway off when finished."
                    : settings.hotspotGatewayAuthEnabled
                      ? "Turn on Hotspot Gateway and wait for BaryoVPN to connect. Both ports will require the saved credentials; the local connection itself has no TLS."
                      : "Turn on Hotspot Gateway and wait for BaryoVPN to connect before using these ports. No proxy password or TLS is set, so use a trusted network."}
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: 20,
                  padding: 16,
                  gap: 12,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text
                      style={{
                        color: colors.foreground,
                        fontSize: 16,
                        fontWeight: "800",
                      }}
                    >
                      Security & identity
                    </Text>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: 12,
                        lineHeight: 18,
                        marginTop: 3,
                      }}
                    >
                      Optional credentials shared by both proxy ports.
                    </Text>
                  </View>
                  <Switch
                    value={settings.hotspotGatewayAuthEnabled === true}
                    disabled={authBusy}
                    onValueChange={(value) => {
                      if (value) void applyGatewayAuth(true);
                      else void applyGatewayAuth(false);
                    }}
                  />
                </View>
                <View
                  style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}
                >
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: passwordSaved
                        ? `${colors.success}18`
                        : `${colors.muted}18`,
                    }}
                  >
                    <Text
                      style={{
                        color: passwordSaved ? colors.success : colors.muted,
                        fontSize: 11,
                        fontWeight: "800",
                      }}
                    >
                      {passwordSaved ? "PASSWORD SAVED" : "NOT SAVED"}
                    </Text>
                  </View>
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: settings.hotspotGatewayAuthEnabled
                        ? `${colors.success}18`
                        : `${colors.muted}18`,
                    }}
                  >
                    <Text
                      style={{
                        color: settings.hotspotGatewayAuthEnabled
                          ? colors.success
                          : colors.muted,
                        fontSize: 11,
                        fontWeight: "800",
                      }}
                    >
                      {settings.hotspotGatewayAuthEnabled
                        ? "AUTHENTICATION ON"
                        : "AUTHENTICATION OFF"}
                    </Text>
                  </View>
                </View>
                <TextInput
                  value={gatewayUsername}
                  onChangeText={setGatewayUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="Username"
                  placeholderTextColor={colors.muted}
                  style={{
                    color: colors.foreground,
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 12,
                    paddingHorizontal: 13,
                    paddingVertical: 11,
                  }}
                />
                <TextInput
                  value={gatewayPassword}
                  onChangeText={setGatewayPassword}
                  onFocus={() => {
                    setTimeout(
                      () => scrollRef.current?.scrollToEnd({ animated: true }),
                      300,
                    );
                  }}
                  secureTextEntry={!showGatewayPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={
                    passwordSaved
                      ? "Saved password (edit to replace)"
                      : "Password (12–128 characters)"
                  }
                  placeholderTextColor={colors.muted}
                  style={{
                    color: colors.foreground,
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 12,
                    paddingHorizontal: 13,
                    paddingVertical: 11,
                  }}
                />
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Pressable
                    onPress={() => setShowGatewayPassword((value) => !value)}
                  >
                    <Text style={{ color: ACCENT, fontWeight: "700" }}>
                      {showGatewayPassword ? "Hide password" : "Show password"}
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={authBusy || !gatewayPassword}
                    onPress={() => void applyGatewayAuth(true, true)}
                    style={{
                      paddingHorizontal: 15,
                      paddingVertical: 10,
                      borderRadius: 12,
                      backgroundColor: ACCENT,
                      opacity: authBusy || !gatewayPassword ? 0.5 : 1,
                    }}
                  >
                    <Text style={{ color: "white", fontWeight: "800" }}>
                      {authBusy
                        ? "Applying…"
                        : settings.hotspotGatewayAuthEnabled
                          ? "Save & apply"
                          : "Save credentials"}
                    </Text>
                  </Pressable>
                </View>
                <Text
                  style={{ color: colors.muted, fontSize: 11, lineHeight: 16 }}
                >
                  {passwordSaved
                    ? "Saved in Android Keystore. The value stays here after saving; use Show password to verify it."
                    : "No password stored yet. A rejected password remains in the field so you can edit it."}{" "}
                  Use only on a trusted local network; authentication does not
                  add TLS encryption.
                </Text>
              </View>
            </>
          ) : null}

          {activeTab === "statistics" ? (
            <>
              <SectionIntro
                eyebrow="LIVE · NATIVE TELEMETRY"
                title="Gateway statistics"
                body="Shows observed peer IPs and established TCP sockets by Gateway port—not a guaranteed physical-device count. UDP sessions and TCP/UDP-specific speeds are not measured here; unavailable data is never replaced with a guessed zero."
              />
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 11,
                  padding: 14,
                  borderRadius: 17,
                  borderWidth: 1,
                  borderColor:
                    gatewayEnabled && vpnConnected
                      ? `${colors.success}40`
                      : colors.border,
                  backgroundColor:
                    gatewayEnabled && vpnConnected
                      ? `${colors.success}0D`
                      : colors.surface,
                }}
              >
                <MaterialIcons
                  name={
                    gatewayEnabled && vpnConnected ? "sensors" : "info-outline"
                  }
                  size={21}
                  color={
                    gatewayEnabled && vpnConnected
                      ? colors.success
                      : colors.muted
                  }
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: colors.foreground,
                      fontSize: 13,
                      fontWeight: "900",
                    }}
                  >
                    {gatewayEnabled && vpnConnected
                      ? "Live collection active"
                      : gatewayEnabled
                        ? "Waiting for VPN connection"
                        : "Gateway is off"}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 11,
                      lineHeight: 16,
                      marginTop: 3,
                    }}
                  >
                    {gatewayEnabled && vpnConnected
                      ? gatewaySnapshot?.gatewayTrafficSampledAt
                        ? `Last traffic sample: ${new Date(gatewaySnapshot.gatewayTrafficSampledAt).toLocaleTimeString()}${gatewaySnapshot.gatewaySocketPartial ? " · TCP socket sample is partial." : gatewaySnapshot.gatewaySocketIssue ? " · TCP socket sample unavailable." : ""}`
                        : gatewaySnapshot?.gatewaySocketSampledAt
                          ? `Last TCP sample: ${new Date(gatewaySnapshot.gatewaySocketSampledAt).toLocaleTimeString()}${gatewaySnapshot.gatewaySocketPartial ? " · Partial family sample." : ""}`
                          : gatewaySnapshot?.gatewaySocketIssue
                            ? `TCP session sampling unavailable: ${gatewaySnapshot.gatewaySocketIssue}`
                            : "Waiting for the first native sample…"
                      : "Turn on Hotspot Gateway in Overview to collect live statistics."}
                  </Text>
                </View>
                {gatewayEnabled && vpnConnected ? (
                  <View
                    style={[styles.liveTag, { backgroundColor: `${AQUA}18` }]}
                  >
                    <View style={[styles.liveDot, { backgroundColor: AQUA }]} />
                    <Text style={[styles.liveTagText, { color: "#168D7A" }]}>
                      LIVE
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.metricRow}>
                <MetricCard
                  icon="devices"
                  label="OBSERVED TCP PEER IPs"
                  value={
                    gatewayEnabled && vpnConnected
                      ? formatGatewayObservationCount(
                          gatewaySnapshot?.gatewayConnectionsAvailable === true,
                          gatewaySnapshot?.gatewayClientAddresses?.length,
                          gatewaySnapshot?.gatewaySocketPartial === true,
                        )
                      : "—"
                  }
                  tone={ACCENT}
                />
                <MetricCard
                  icon="swap-vert"
                  label="ESTABLISHED TCP SESSIONS"
                  value={
                    gatewayEnabled && vpnConnected
                      ? formatGatewayObservationCount(
                          gatewaySnapshot?.gatewayConnectionsAvailable === true,
                          gatewaySnapshot?.gatewayActiveConnections,
                          gatewaySnapshot?.gatewaySocketPartial === true,
                        )
                      : "—"
                  }
                  tone="#0D9C92"
                />
              </View>

              <View
                style={{
                  borderRadius: 18,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                  padding: 14,
                  gap: 10,
                }}
              >
                <Text
                  style={{
                    color: colors.foreground,
                    fontSize: 13,
                    fontWeight: "900",
                  }}
                >
                  TCP sessions and peer IPs by port
                </Text>
                <Text
                  style={{ color: colors.muted, fontSize: 10, lineHeight: 15 }}
                >
                  These are established TCP sockets only. They do not include
                  UDP associations or represent a guaranteed count of physical
                  devices.
                </Text>
                {ENDPOINTS.map((endpoint) => {
                  const port =
                    endpoint.key === "socks5"
                      ? (settings.hotspotGatewaySocksPort ?? endpoint.port)
                      : (settings.hotspotGatewayHttpPort ?? endpoint.port);
                  const sampleAvailable =
                    gatewayEnabled &&
                    vpnConnected &&
                    gatewaySnapshot?.gatewayConnectionsAvailable === true;
                  const sessions =
                    gatewaySnapshot?.gatewaySessionsByPort?.[String(port)];
                  const addresses =
                    gatewaySnapshot?.gatewayClientAddressesByPort?.[
                      String(port)
                    ] ?? [];
                  const partial =
                    gatewaySnapshot?.gatewaySocketPartial === true;
                  return (
                    <View
                      key={endpoint.key}
                      style={{
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.background,
                        padding: 11,
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <Text
                          style={{
                            color: endpoint.color,
                            fontSize: 11,
                            fontWeight: "900",
                          }}
                        >
                          {endpoint.protocol} · :{port}
                        </Text>
                        <Text
                          style={{
                            color: colors.foreground,
                            fontSize: 11,
                            fontWeight: "800",
                          }}
                        >
                          {formatGatewayObservationCount(
                            sampleAvailable,
                            sessions,
                            partial,
                          )}{" "}
                          TCP sessions
                        </Text>
                      </View>
                      {sampleAvailable && addresses.length > 0 ? (
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            gap: 6,
                          }}
                        >
                          {addresses.map((address) => (
                            <View
                              key={address}
                              style={{
                                backgroundColor: `${endpoint.color}12`,
                                borderColor: `${endpoint.color}35`,
                                borderWidth: 1,
                                borderRadius: 9,
                                paddingHorizontal: 9,
                                paddingVertical: 6,
                              }}
                            >
                              <Text
                                selectable
                                style={{
                                  color: endpoint.color,
                                  fontFamily: "monospace",
                                  fontSize: 11,
                                  fontWeight: "800",
                                }}
                              >
                                {address}
                              </Text>
                            </View>
                          ))}
                        </View>
                      ) : (
                        <Text
                          style={{
                            color: colors.muted,
                            fontSize: 10,
                            lineHeight: 14,
                          }}
                        >
                          {sampleAvailable
                            ? "No established TCP peer was observed on this port in the latest sample."
                            : gatewaySnapshot?.gatewaySocketIssue ||
                              "Waiting for an available native TCP sample."}
                        </Text>
                      )}
                    </View>
                  );
                })}
                {gatewaySnapshot?.gatewaySocketIssue ? (
                  <Text
                    style={{
                      color: colors.warning,
                      fontSize: 10,
                      lineHeight: 15,
                    }}
                  >
                    Sampling note: {gatewaySnapshot.gatewaySocketIssue}
                  </Text>
                ) : null}
              </View>

              <View style={styles.metricRow}>
                <MetricCard
                  icon="http"
                  label="HTTP + HTTPS · DOWN"
                  value={
                    gatewayEnabled &&
                    vpnConnected &&
                    gatewaySnapshot?.gatewayTrafficAvailable
                      ? formatTrafficBytes(
                          gatewaySnapshot.gatewayHttpDownlinkBytes,
                        )
                      : "Unavailable"
                  }
                  tone="#0D9C92"
                />
                <MetricCard
                  icon="north-east"
                  label="HTTP + HTTPS · UP"
                  value={
                    gatewayEnabled &&
                    vpnConnected &&
                    gatewaySnapshot?.gatewayTrafficAvailable
                      ? formatTrafficBytes(
                          gatewaySnapshot.gatewayHttpUplinkBytes,
                        )
                      : "Unavailable"
                  }
                  tone="#0D9C92"
                />
              </View>
              <View style={styles.metricRow}>
                <MetricCard
                  icon="lan"
                  label="SOCKS5 · DOWN"
                  value={
                    gatewayEnabled &&
                    vpnConnected &&
                    gatewaySnapshot?.gatewayTrafficAvailable
                      ? formatTrafficBytes(
                          gatewaySnapshot.gatewaySocksDownlinkBytes,
                        )
                      : "Unavailable"
                  }
                  tone={ACCENT}
                />
                <MetricCard
                  icon="north-east"
                  label="SOCKS5 · UP"
                  value={
                    gatewayEnabled &&
                    vpnConnected &&
                    gatewaySnapshot?.gatewayTrafficAvailable
                      ? formatTrafficBytes(
                          gatewaySnapshot.gatewaySocksUplinkBytes,
                        )
                      : "Unavailable"
                  }
                  tone={ACCENT}
                />
              </View>

              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 9,
                  padding: 13,
                  borderRadius: 15,
                  borderWidth: 1,
                  borderColor: `${colors.warning}35`,
                  backgroundColor: `${colors.warning}0D`,
                }}
              >
                <MaterialIcons
                  name="info-outline"
                  size={18}
                  color={colors.warning}
                />
                <Text
                  style={{
                    flex: 1,
                    color: colors.muted,
                    fontSize: 11,
                    lineHeight: 17,
                  }}
                >
                  An IP is not a physical-device identity, and one TCP session
                  is not one device. UDP sessions are not counted. If Android or
                  the phone manufacturer hides a socket table, the sample is
                  marked partial or unavailable instead of being shown as a
                  complete total. Samples refresh about every 1.5–2.5 seconds
                  while connected.
                </Text>
              </View>
              <View
                style={{
                  borderRadius: 18,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                  padding: 14,
                  gap: 9,
                }}
              >
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 9 }}
                >
                  <MaterialIcons name="history" size={19} color={ACCENT} />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: colors.foreground,
                        fontSize: 13,
                        fontWeight: "900",
                      }}
                    >
                      Recent Gateway activity
                    </Text>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: 9,
                        fontWeight: "800",
                        marginTop: 2,
                      }}
                    >
                      LATEST {gatewayLogs.length} EVENTS
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Copy redacted Gateway activity log"
                    disabled={gatewayLogs.length === 0}
                    onPress={() =>
                      void copyValue(
                        gatewayLogs
                          .map(
                            (entry) =>
                              `${formatDiagnosticTimestamp(entry.timestamp)} ${entry.level.toUpperCase()} ${sanitizeDiagnosticMessage(entry.message)}`,
                          )
                          .join("\n"),
                        "Gateway log copied",
                      )
                    }
                    style={({ pressed }) => [
                      {
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: colors.border,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        opacity: gatewayLogs.length === 0 ? 0.45 : 1,
                      },
                      pressed && gatewayLogs.length > 0 && styles.pressed,
                    ]}
                  >
                    <Text
                      style={{ color: ACCENT, fontSize: 10, fontWeight: "900" }}
                    >
                      COPY
                    </Text>
                  </Pressable>
                </View>
                <Text
                  style={{ color: colors.muted, fontSize: 10, lineHeight: 15 }}
                >
                  Logs listener start/stop, changed TCP observations, sampling
                  availability, and traffic-counter availability—not every
                  polling tick. This is a recent in-memory runtime log and may
                  reset if Android stops the app; copied messages are redacted.
                </Text>
                {gatewayLogs.length > 0 ? (
                  gatewayLogs.slice(0, 12).map((entry) => (
                    <View
                      key={entry.id}
                      style={{
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderColor: colors.border,
                        paddingTop: 8,
                        gap: 4,
                      }}
                    >
                      <Text
                        style={{
                          color:
                            entry.level === "error"
                              ? "#D14343"
                              : entry.level === "warn"
                                ? colors.warning
                                : ACCENT,
                          fontSize: 9,
                          fontWeight: "900",
                        }}
                      >
                        {formatDiagnosticTimestamp(entry.timestamp)} ·{" "}
                        {entry.level.toUpperCase()}
                      </Text>
                      <Text
                        selectable
                        style={{
                          color: colors.foreground,
                          fontSize: 10,
                          lineHeight: 15,
                        }}
                      >
                        {sanitizeDiagnosticMessage(entry.message)}
                      </Text>
                    </View>
                  ))
                ) : (
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 11,
                      lineHeight: 16,
                    }}
                  >
                    No Gateway event has been recorded in this app run yet.
                    Start the Gateway to see listener and sampling events here.
                  </Text>
                )}
              </View>
            </>
          ) : null}

          {activeTab === "guide" ? (
            <>
              <SectionIntro
                eyebrow="QUICK SETUP · 4 STEPS"
                title="Connect another device"
                body="The phone routes a local proxy through BaryoVPN. Each device must join the same Wi-Fi or hotspot and manually set a proxy; this does not redirect all traffic automatically."
              />
              <View
                style={[
                  styles.stepsCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <StepRow
                  number="01"
                  title="Choose a BaryoVPN server"
                  body="Select the server you want to share from the Servers page."
                />
                <StepRow
                  number="02"
                  title="Enable the phone hotspot"
                  body="Use the button below to open Android settings and turn on Wi-Fi hotspot."
                />
                <StepRow
                  number="03"
                  title="Switch on Hotspot Gateway"
                  body="Return here and turn on the switch in Overview. BaryoVPN connects automatically."
                />
                <StepRow
                  number="04"
                  title="Enter the local address and port"
                  body={`On the connected device, use the local IP and chosen port shown in the Access cards. HTTPS uses the same HTTP CONNECT port.`}
                  last
                />
              </View>

              <View
                style={[
                  styles.guideTip,
                  {
                    backgroundColor: `${ACCENT}0D`,
                    borderColor: `${ACCENT}28`,
                  },
                ]}
              >
                <View style={styles.guideTipIcon}>
                  <MaterialIcons
                    name="verified-user"
                    size={19}
                    color={ACCENT}
                  />
                </View>
                <View style={styles.guideTipCopy}>
                  <Text
                    style={[styles.guideTipTitle, { color: colors.foreground }]}
                  >
                    Keep the phone protected
                  </Text>
                  <Text style={[styles.guideTipBody, { color: colors.muted }]}>
                    BaryoVPN watches for Wi-Fi and mobile-data changes and can
                    recover the tunnel when needed. Android chooses the actual
                    route; the Overview shows detected networks, not a guessed
                    active path.
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => selectTab("overview")}
                style={({ pressed }) => [
                  styles.nextTabCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.nextTabIcon}>
                  <MaterialIcons name="tune" size={19} color={ACCENT} />
                </View>
                <View style={styles.nextTabCopy}>
                  <Text
                    style={[styles.nextTabTitle, { color: colors.foreground }]}
                  >
                    Gateway control
                  </Text>
                  <Text style={[styles.nextTabBody, { color: colors.muted }]}>
                    Return to Overview to enable or disable sharing.
                  </Text>
                </View>
                <MaterialIcons
                  name="chevron-right"
                  size={22}
                  color={colors.muted}
                />
              </Pressable>
            </>
          ) : null}
        </ScrollView>

        {!keyboardVisible ? (
          <View
            style={[
              styles.footer,
              {
                backgroundColor: colors.background,
                borderTopColor: colors.border,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Wi-Fi and hotspot settings"
              onPress={() => void openAndroidSettings()}
              style={({ pressed }) => [
                styles.settingsButton,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.settingsIcon}>
                <MaterialIcons
                  name="wifi-tethering"
                  size={21}
                  color="#FFFFFF"
                />
              </View>
              <View style={styles.settingsCopy}>
                <Text style={styles.settingsButtonTitle}>
                  Open Wi-Fi & hotspot settings
                </Text>
                <Text style={styles.settingsButtonSubtitle}>
                  Android manages hotspot permissions
                </Text>
              </View>
              <View style={styles.settingsArrow}>
                <MaterialIcons name="arrow-forward" size={18} color="#FFFFFF" />
              </View>
            </Pressable>
          </View>
        ) : null}
      </View>

      <Modal
        visible={Boolean(notice)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setNotice(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setNotice(null)}>
          <Pressable
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.modalIcon}>
              <MaterialIcons name="info-outline" size={24} color="#FFFFFF" />
            </View>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {notice?.title}
            </Text>
            <Text style={[styles.modalBody, { color: colors.muted }]}>
              {notice?.message}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setNotice(null)}
              style={({ pressed }) => [
                styles.modalButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.modalButtonText}>Got it</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, width: "100%" },
  topBar: {
    alignItems: "center",
    flexDirection: "row",
    gap: 9,
    paddingHorizontal: 16,
    paddingTop: 9,
    paddingBottom: 11,
  },
  backButton: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  brandMark: {
    alignItems: "center",
    backgroundColor: ACCENT,
    borderRadius: 14,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  topCopy: { flex: 1, minWidth: 0 },
  topEyebrow: { fontSize: 9, fontWeight: "900", letterSpacing: 1.1 },
  pageTitle: {
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.3,
    marginTop: 2,
  },
  tabBar: {
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 6,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 6,
    shadowColor: ACCENT,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 2,
  },
  tabButton: {
    alignItems: "center",
    borderRadius: 12,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: 8,
    position: "relative",
  },
  tabLabel: { fontSize: 12, fontWeight: "800" },
  tabLabelSelected: { fontWeight: "900" },
  tabIndicator: {
    backgroundColor: AQUA,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    bottom: 0,
    height: 2,
    left: "30%",
    position: "absolute",
    right: "30%",
  },
  globalStatusRibbon: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    marginHorizontal: 16,
    marginBottom: 9,
    minHeight: 57,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  globalStatusIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 35,
    justifyContent: "center",
    width: 35,
  },
  globalStatusCopy: { flex: 1, minWidth: 0 },
  globalStatusTitle: { fontSize: 11, fontWeight: "900" },
  globalStatusBody: { fontSize: 9, fontWeight: "600", marginTop: 3 },
  globalStatusBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  globalStatusBadgeText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  scrollView: { flex: 1, minHeight: 0 },
  scrollContent: {
    flexGrow: 1,
    gap: 13,
    paddingHorizontal: 16,
    paddingTop: 1,
    paddingBottom: 20,
  },
  toast: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: DEEP_ACCENT,
    borderRadius: 18,
    flexDirection: "row",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  toastText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
  hero: {
    backgroundColor: DEEP_ACCENT,
    borderRadius: 24,
    minHeight: 166,
    overflow: "hidden",
    padding: 17,
    position: "relative",
  },
  heroGlowLarge: {
    backgroundColor: "#FFFFFF0C",
    borderRadius: 100,
    height: 190,
    position: "absolute",
    right: -45,
    top: -100,
    width: 190,
  },
  heroGlowSmall: {
    backgroundColor: "#8A75FF25",
    borderRadius: 60,
    height: 120,
    position: "absolute",
    right: 50,
    top: 100,
    width: 120,
  },
  heroTop: { alignItems: "center", flexDirection: "row", gap: 10 },
  heroIcon: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 15,
    height: 43,
    justifyContent: "center",
    width: 43,
  },
  heroCopy: { flex: 1, minWidth: 0 },
  heroEyebrow: {
    color: "#D8D1FF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  heroTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "900",
    marginTop: 4,
  },
  heroState: {
    alignItems: "center",
    borderRadius: 18,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  stateDot: { borderRadius: 4, height: 7, width: 7 },
  heroStateText: { color: "#FFFFFF", fontSize: 8, fontWeight: "900" },
  heroBody: {
    color: "#F1EEFF",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 14,
    maxWidth: 500,
  },
  heroFoot: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginTop: 11,
  },
  heroFootText: { color: "#D6CEFF", fontSize: 10, fontWeight: "800" },
  routeCard: {
    alignItems: "center",
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    minHeight: 68,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  routeIcon: {
    alignItems: "center",
    backgroundColor: `${ACCENT}15`,
    borderRadius: 12,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  routeCopy: { flex: 1, minWidth: 0 },
  routeLabel: { fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  routeValue: { fontSize: 14, fontWeight: "900", marginTop: 4 },
  routeHint: { fontSize: 9, fontWeight: "600", lineHeight: 12, marginTop: 3 },
  liveTag: {
    alignItems: "center",
    backgroundColor: `${AQUA}16`,
    borderRadius: 12,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  liveDot: { borderRadius: 4, height: 6, width: 6 },
  liveTagText: {
    color: "#168D7A",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  metricRow: { flexDirection: "row", gap: 9 },
  metricCard: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    flexDirection: "row",
    gap: 9,
    minHeight: 63,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  metricIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 33,
    justifyContent: "center",
    width: 33,
  },
  metricCopy: { flex: 1, minWidth: 0 },
  metricLabel: { fontSize: 8, fontWeight: "900", letterSpacing: 0.45 },
  metricValue: { fontSize: 12, fontWeight: "900", marginTop: 4 },
  controlCard: {
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 4,
  },
  orbControlHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
  },
  orbControlCopy: { flex: 1, minWidth: 0 },
  orbStatusPill: {
    alignItems: "center",
    borderRadius: 999,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  orbStatusDot: { borderRadius: 4, height: 7, width: 7 },
  orbStatusText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.5 },
  orbStage: {
    alignItems: "center",
    height: 188,
    justifyContent: "center",
    marginTop: 2,
    position: "relative",
  },
  orbHalo: {
    borderRadius: 100,
    height: 166,
    position: "absolute",
    width: 166,
  },
  gatewayOrb: {
    alignItems: "center",
    borderRadius: 84,
    elevation: 9,
    height: 142,
    justifyContent: "center",
    shadowColor: DEEP_ACCENT,
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.24,
    shadowRadius: 14,
    width: 142,
  },
  orbInner: {
    alignItems: "center",
    borderColor: "#FFFFFF55",
    borderRadius: 67,
    borderWidth: 1,
    height: 116,
    justifyContent: "center",
    width: 116,
  },
  orbLabel: { color: "#FFFFFF", fontSize: 11, fontWeight: "900", letterSpacing: 1.5, marginTop: 5 },
  orbPressed: { opacity: 0.78, transform: [{ scale: 0.96 }] },
  controlMain: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    minHeight: 55,
  },
  controlIcon: {
    alignItems: "center",
    backgroundColor: `${ACCENT}16`,
    borderRadius: 12,
    height: 39,
    justifyContent: "center",
    width: 39,
  },
  controlCopy: { flex: 1, minWidth: 0 },
  controlTitle: { fontSize: 12, fontWeight: "900" },
  controlBody: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  controlFoot: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 7,
    marginTop: 8,
    paddingVertical: 9,
  },
  controlFootText: { flex: 1, fontSize: 10, fontWeight: "700", lineHeight: 14 },
  statusCard: {
    alignItems: "flex-start",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    padding: 12,
  },
  statusCopy: { flex: 1, minWidth: 0 },
  statusTitle: { fontSize: 11, fontWeight: "900" },
  statusBody: { fontSize: 10, fontWeight: "600", lineHeight: 15, marginTop: 3 },
  quickAddress: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    minHeight: 62,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  quickAddressIcon: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 11,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  quickAddressCopy: { flex: 1, minWidth: 0 },
  quickAddressLabel: { fontSize: 8, fontWeight: "900", letterSpacing: 0.6 },
  quickAddressValue: {
    fontFamily: "monospace",
    fontSize: 13,
    fontWeight: "900",
    marginTop: 4,
  },
  quickCopyButton: {
    alignItems: "center",
    borderRadius: 10,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  nextTabCard: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    minHeight: 61,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  nextTabIcon: {
    alignItems: "center",
    backgroundColor: `${ACCENT}12`,
    borderRadius: 11,
    height: 35,
    justifyContent: "center",
    width: 35,
  },
  nextTabCopy: { flex: 1, minWidth: 0 },
  nextTabTitle: { fontSize: 12, fontWeight: "900" },
  nextTabBody: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
    marginTop: 3,
  },
  sectionIntro: { gap: 5, paddingTop: 5, paddingBottom: 2 },
  sectionEyebrow: { fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  sectionTitle: { fontSize: 21, fontWeight: "900", letterSpacing: -0.4 },
  sectionBody: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 16,
    marginTop: 2,
  },
  addressCard: { borderRadius: 19, borderWidth: 1, padding: 13 },
  addressHeader: { alignItems: "center", flexDirection: "row", gap: 8 },
  addressIcon: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  addressCopy: { flex: 1, minWidth: 0 },
  addressLabel: { fontSize: 8, fontWeight: "900", letterSpacing: 0.65 },
  addressValue: {
    fontFamily: "monospace",
    fontSize: 16,
    fontWeight: "900",
    marginTop: 4,
  },
  iconButton: {
    alignItems: "center",
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  addressHint: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 8,
  },
  protocolHeading: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 5,
  },
  protocolSectionTitle: { fontSize: 15, fontWeight: "900", marginTop: 4 },
  protocolCount: {
    backgroundColor: `${ACCENT}12`,
    borderRadius: 11,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  protocolCountText: {
    color: ACCENT,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  localAddressBar: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  localAddressBarCopy: { flex: 1, minWidth: 0 },
  localAddressBarValue: {
    fontFamily: "monospace",
    fontSize: 14,
    fontWeight: "900",
    marginTop: 3,
  },
  endpointList: { flexDirection: "row", gap: 10 },
  endpointCard: {
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    gap: 11,
    minHeight: 245,
    minWidth: 0,
    padding: 12,
  },
  endpointCardHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    minHeight: 42,
  },
  endpointIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  endpointCopy: { flex: 1, minWidth: 0 },
  endpointTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 0.1 },
  endpointCardSub: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 16,
    marginTop: 3,
  },
  endpointAddressBlock: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 0,
    paddingHorizontal: 9,
    paddingVertical: 9,
  },
  endpointAddressValue: {
    fontFamily: "monospace",
    fontSize: 12,
    fontWeight: "900",
    marginTop: 4,
  },
  portLabel: { fontSize: 10, fontWeight: "900", letterSpacing: 0.4 },
  portEditorHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  portHint: { fontSize: 10, fontWeight: "700" },
  portEditorRow: { alignItems: "center", flexDirection: "row", gap: 7 },
  portInput: {
    borderRadius: 11,
    borderWidth: 1,
    flex: 1,
    fontFamily: "monospace",
    fontSize: 17,
    fontWeight: "900",
    minWidth: 0,
    paddingHorizontal: 9,
    paddingVertical: 8,
    textAlign: "center",
  },
  portApplyButton: {
    alignItems: "center",
    borderRadius: 11,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  endpointCopyButton: {
    alignItems: "center",
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    marginTop: "auto",
    minHeight: 44,
    paddingHorizontal: 10,
  },
  endpointCopyButtonText: { fontSize: 11, fontWeight: "800" },
  httpsCard: {
    alignItems: "flex-start",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    padding: 12,
  },
  httpsIcon: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  httpsCopy: { flex: 1, minWidth: 0 },
  httpsTitle: { fontSize: 11, fontWeight: "900" },
  httpsBody: { fontSize: 12, fontWeight: "600", lineHeight: 18, marginTop: 4 },
  availabilityNote: {
    alignItems: "flex-start",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 8,
    padding: 10,
  },
  availabilityText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
  },
  stepsCard: {
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingTop: 7,
  },
  stepRow: {
    flexDirection: "row",
    gap: 11,
    minHeight: 72,
    paddingVertical: 11,
  },
  stepRail: { alignItems: "center", width: 30 },
  stepNumber: {
    alignItems: "center",
    backgroundColor: `${ACCENT}16`,
    borderRadius: 10,
    height: 27,
    justifyContent: "center",
    width: 27,
  },
  stepNumberText: { color: ACCENT, fontSize: 10, fontWeight: "900" },
  stepLine: { backgroundColor: `${ACCENT}30`, flex: 1, marginTop: 5, width: 1 },
  stepCopy: { flex: 1, minWidth: 0, paddingBottom: 3 },
  stepTitle: { fontSize: 12, fontWeight: "900", lineHeight: 18 },
  stepBody: { fontSize: 12, fontWeight: "600", lineHeight: 18, marginTop: 3 },
  guideTip: {
    alignItems: "flex-start",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    padding: 12,
  },
  guideTipIcon: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  guideTipCopy: { flex: 1, minWidth: 0 },
  guideTipTitle: { fontSize: 12, fontWeight: "900" },
  guideTipBody: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 4,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 15,
    paddingTop: 9,
    paddingBottom: 7,
  },
  settingsButton: {
    alignItems: "center",
    backgroundColor: ACCENT,
    borderColor: "#8E7CFF",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    minHeight: 59,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  settingsIcon: {
    alignItems: "center",
    backgroundColor: "#FFFFFF24",
    borderRadius: 11,
    height: 37,
    justifyContent: "center",
    width: 37,
  },
  settingsCopy: { flex: 1, minWidth: 0 },
  settingsButtonTitle: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "900",
    lineHeight: 15,
  },
  settingsButtonSubtitle: {
    color: "#EEE9FF",
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 12,
    marginTop: 2,
  },
  settingsArrow: {
    alignItems: "center",
    backgroundColor: "#FFFFFF24",
    borderRadius: 10,
    height: 31,
    justifyContent: "center",
    width: 31,
  },
  modalBackdrop: {
    alignItems: "center",
    backgroundColor: "#10101BCC",
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  modalCard: {
    alignItems: "center",
    borderRadius: 24,
    borderWidth: 1,
    maxWidth: 390,
    padding: 23,
    width: "100%",
  },
  modalIcon: {
    alignItems: "center",
    backgroundColor: ACCENT,
    borderRadius: 17,
    height: 51,
    justifyContent: "center",
    marginBottom: 13,
    width: 51,
  },
  modalTitle: { fontSize: 16, fontWeight: "900", textAlign: "center" },
  modalBody: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 9,
    textAlign: "center",
  },
  modalButton: {
    alignItems: "center",
    backgroundColor: ACCENT,
    borderRadius: 13,
    marginTop: 17,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  modalButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.48 },
});
