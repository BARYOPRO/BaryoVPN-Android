import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { router } from "expo-router";
import {
  memo,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Line,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg";

import { formatBytes, StatusBadge } from "@/components/baryo-ui";
import type { ColorScheme } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import {
  connectionTone,
  pingTone as semanticPingTone,
  statusTone,
  trafficTone,
} from "@/lib/vpn/status-palette";
import {
  areaPath,
  chartCeiling,
  dnsShortLabel,
  formatClock,
  linePath,
  pushSample,
  shade,
  splitRate,
  toPoints,
} from "@/lib/vpn/dashboard-utils";
import { applyGhostOverlay, ghostLevel, ghostPosture } from "@/lib/vpn/privacy";
import type {
  ConnectionStatus,
  ServerProfile,
  VpnSettings,
} from "@/lib/vpn/types";

type IconName = keyof typeof MaterialIcons.glyphMap;
const EMPTY_HISTORY: number[] = [];

export type DashboardViewProps = {
  selectedProfile: ServerProfile | null;
  hydrating?: boolean;
  status: ConnectionStatus;
  settings: VpnSettings;
  busy: boolean;
  smartPauseBusy?: boolean;
  testing: boolean;
  ghostBusy?: boolean;
  onToggleConnection: () => void;
  onTestServer: () => void;
  onToggleGhost: (enabled: boolean) => void;
  onOpenDiagnostics: () => void;
  smartPause?: { resumeAt: number; profileId: string } | null;
  onStartSmartPause?: (minutes: 5 | 10 | 20 | 30) => void;
  onCancelSmartPause?: () => void;
  firstRun: ReactNode;
};

/* ------------------------------------------------------------------ */
/* Real-sample history                                                 */
/* ------------------------------------------------------------------ */

/**
 * Collects the rates the native Xray sampler reports. A point is added only
 * when a genuinely new sample arrives (new `trafficSampledAt`), and the window
 * resets with the session, so the chart can never show invented data.
 */
function useRateHistory(
  status: ConnectionStatus,
  live: boolean,
  rateReady: boolean,
) {
  const [history, setHistory] = useState<{ down: number[]; up: number[] }>({
    down: [],
    up: [],
  });
  const lastSample = useRef("");

  useEffect(() => {
    if (!live) {
      lastSample.current = "";
      setHistory((current) =>
        current.down.length === 0 ? current : { down: [], up: [] },
      );
      return;
    }
    // The native baseline sample has no elapsed interval and its rate is 0 by
    // definition. Do not put that bootstrap value in the chart or UI.
    if (!rateReady) return;
    const key = `${status.trafficSessionId}:${status.trafficSampledAt}`;
    if (key === lastSample.current) return;
    const sessionChanged =
      lastSample.current.split(":")[0] !== status.trafficSessionId;
    lastSample.current = key;
    setHistory((current) => {
      const base = sessionChanged ? { down: [], up: [] } : current;
      return {
        down: pushSample(base.down, status.downloadRate),
        up: pushSample(base.up, status.uploadRate),
      };
    });
  }, [
    live,
    rateReady,
    status.trafficSessionId,
    status.trafficSampledAt,
    status.downloadRate,
    status.uploadRate,
  ]);

  return history;
}

/* ------------------------------------------------------------------ */
/* Atoms                                                               */
/* ------------------------------------------------------------------ */

function Card({ children, style }: { children: ReactNode; style?: object }) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: `${colors.primary}24`,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

function useSystemReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReducedMotion(enabled);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReducedMotion,
    );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reducedMotion;
}

function PowerOrb({
  tone,
  state,
  disabled,
  reducedMotion,
  size,
  darkMode,
  onPress,
}: {
  tone: string;
  state: "connected" | "connecting" | "disconnecting" | "idle" | "error";
  disabled: boolean;
  reducedMotion: boolean;
  size: number;
  darkMode: boolean;
  onPress: () => void;
}) {
  const pulse = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  const signal = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    pulse.setValue(0);
    breathe.setValue(0);
    signal.setValue(0);
    const animations: Animated.CompositeAnimation[] = [];
    const busy = state === "connecting" || state === "disconnecting";
    if (state === "connected" && !reducedMotion) {
      animations.push(
        Animated.loop(
          Animated.timing(pulse, {
            toValue: 1,
            duration: 3000,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ),
      );
      animations.push(
        Animated.loop(
          Animated.sequence([
            Animated.timing(breathe, {
              toValue: 1,
              duration: 1800,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(breathe, {
              toValue: 0,
              duration: 1800,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
          ]),
        ),
      );
    }
    if (busy && !reducedMotion) {
      animations.push(
        Animated.loop(
          Animated.sequence([
            Animated.timing(signal, {
              toValue: 1,
              duration: 900,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(signal, {
              toValue: 0,
              duration: 900,
              easing: Easing.in(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
        ),
      );
    }
    animations.forEach((animation) => animation.start());
    return () => animations.forEach((animation) => animation.stop());
  }, [breathe, pulse, reducedMotion, signal, state]);

  const ringScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.6],
  });
  const ringOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.38, 0],
  });
  const breatheScale = breathe.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1.035],
  });
  const breatheOpacity = breathe.interpolate({
    inputRange: [0, 1],
    outputRange: [0.72, 1],
  });
  const signalScale = signal.interpolate({
    inputRange: [0, 1],
    outputRange: [0.88, 1.16],
  });
  const signalOpacity = signal.interpolate({
    inputRange: [0, 1],
    outputRange: [0.72, 0.04],
  });
  const darkIdle = darkMode && state === "idle";
  const coreIconColor = darkIdle ? "#17243A" : "#FFFFFF";
  const coreStrokeColor = darkMode ? "#D8E2F0" : "#FFFFFF";
  const coreShadowColor = darkMode ? "#050A14" : shade(tone, -0.34);
  const coreHighlightOpacity = darkMode ? 0.11 : 0.18;
  const busy = state === "connecting" || state === "disconnecting";
  return (
    <View style={[styles.orbStage, { height: size, width: size }]}>
      <Svg
        width={size}
        height={size}
        viewBox="0 0 236 236"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <RadialGradient id="orbGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={tone} stopOpacity={0.28} />
            <Stop offset="0.55" stopColor={tone} stopOpacity={0.08} />
            <Stop offset="1" stopColor={tone} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="orbCoreFill" cx="34%" cy="24%" r="82%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.42} />
            <Stop offset="0.24" stopColor={tone} stopOpacity={0.98} />
            <Stop offset="0.72" stopColor={tone} stopOpacity={0.86} />
            <Stop
              offset="1"
              stopColor={coreShadowColor}
              stopOpacity={darkMode ? 0.7 : 0.86}
            />
          </RadialGradient>
        </Defs>
        <Circle cx={118} cy={118} r={118} fill="url(#orbGlow)" />
        <Circle
          cx={118}
          cy={118}
          r={112}
          fill="none"
          stroke={tone}
          strokeOpacity={0.1}
          strokeWidth={1}
          strokeDasharray="2 6"
        />
        <Circle
          cx={118}
          cy={118}
          r={108}
          fill="none"
          stroke={tone}
          strokeOpacity={0.14}
          strokeWidth={1}
        />
        <Circle
          cx={118}
          cy={118}
          r={98}
          fill="none"
          stroke={tone}
          strokeOpacity={0.22}
          strokeWidth={1.5}
        />
        <Circle
          cx={118}
          cy={118}
          r={84}
          fill="none"
          stroke={tone}
          strokeOpacity={0.28}
          strokeWidth={1}
        />
      </Svg>
      {state === "connected" && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.orbPulse,
            {
              borderColor: tone,
              opacity: ringOpacity,
              transform: [{ scale: ringScale }],
            },
          ]}
        />
      )}
      {!reducedMotion && state === "connected" && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.orbBreathingRing,
            {
              borderColor: tone,
              opacity: breatheOpacity,
              transform: [{ scale: breatheScale }],
            },
          ]}
        />
      )}
      {!reducedMotion && busy && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.orbSignalRing,
            {
              borderColor: tone,
              opacity: signalOpacity,
              transform: [{ scale: signalScale }],
            },
          ]}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          state === "disconnecting"
            ? "VPN disconnecting"
            : state === "idle" || state === "error"
              ? "Start VPN"
              : "Stop VPN"
        }
        accessibilityHint={
          state === "connecting"
            ? "Double tap to cancel the connection attempt"
            : state === "disconnecting"
              ? "The VPN is stopping. Please wait for Android to finish cleanup"
              : state === "connected"
                ? "Double tap to disconnect the VPN"
                : "Double tap to connect the VPN"
        }
        accessibilityState={{ disabled, busy }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.orbCore,
          { shadowColor: tone },
          pressed && styles.orbPressed,
          disabled && styles.dimmed,
        ]}
      >
        <Svg width={132} height={132} style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id="orbCoreFillInner" cx="34%" cy="24%" r="82%">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.42} />
              <Stop offset="0.24" stopColor={tone} stopOpacity={0.98} />
              <Stop offset="0.72" stopColor={tone} stopOpacity={0.86} />
              <Stop
                offset="1"
                stopColor={coreShadowColor}
                stopOpacity={darkMode ? 0.86 : 0.92}
              />
            </RadialGradient>
          </Defs>
          <Circle cx={66} cy={66} r={66} fill="url(#orbCoreFillInner)" />
          <Circle
            cx={66}
            cy={66}
            r={64.5}
            fill="none"
            stroke={coreStrokeColor}
            strokeOpacity={0.38}
            strokeWidth={1.5}
          />
          <Circle
            cx={66}
            cy={66}
            r={53}
            fill="none"
            stroke={coreStrokeColor}
            strokeOpacity={0.13}
            strokeWidth={1}
          />
          <Circle
            cx={43}
            cy={35}
            r={15}
            fill="#FFFFFF"
            fillOpacity={coreHighlightOpacity}
          />
        </Svg>
        {busy ? (
          <View style={styles.orbBusyMark}>
            <MaterialIcons name="sync" size={38} color={coreIconColor} />
            <View
              style={[styles.orbBusyDot, { backgroundColor: coreIconColor }]}
            />
          </View>
        ) : (
          <>
            <MaterialIcons
              name="power-settings-new"
              size={48}
              color={coreIconColor}
            />
            <Text style={[styles.orbStateLabel, { color: coreIconColor }]}>
              {state === "connected"
                ? "ON"
                : state === "error"
                  ? "ERROR"
                  : "OFF"}
            </Text>
          </>
        )}
        {busy && (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.orbStateLabel, { color: coreIconColor }]}
          >
            {state === "disconnecting" ? "STOPPING" : "CONNECTING"}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

function SessionClock({
  startedAt,
  active,
  color,
}: {
  startedAt: number;
  active: boolean;
  color: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !startedAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, startedAt]);
  return (
    <Text style={[styles.clock, { color }]}>{formatClock(startedAt, now)}</Text>
  );
}

function Sparkline({
  down,
  up,
  downColor,
  upColor,
  gridColor,
  height = 84,
}: {
  down: number[];
  up: number[];
  downColor: string;
  upColor: string;
  gridColor: string;
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const ceiling = chartCeiling(down, up);
  const inner = height - 8;
  const downPoints = toPoints(down, width, inner, ceiling);
  const upPoints = toPoints(up, width, inner, ceiling);
  const hasData = down.length > 1;

  return (
    <View
      style={{ height }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {width > 0 && (
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id="areaDown" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={downColor} stopOpacity={0.34} />
              <Stop offset="1" stopColor={downColor} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {[0, 0.5, 1].map((fraction) => (
            <Line
              key={fraction}
              x1={0}
              x2={width}
              y1={4 + inner * fraction}
              y2={4 + inner * fraction}
              stroke={gridColor}
              strokeWidth={1}
              strokeDasharray="3 5"
            />
          ))}
          {hasData && (
            <>
              <Path
                d={areaPath(downPoints, inner)}
                fill="url(#areaDown)"
                transform="translate(0 4)"
              />
              <Path
                d={linePath(downPoints)}
                fill="none"
                stroke={downColor}
                strokeWidth={2.2}
                strokeLinecap="round"
                transform="translate(0 4)"
              />
              <Path
                d={linePath(upPoints)}
                fill="none"
                stroke={upColor}
                strokeWidth={1.8}
                strokeLinecap="round"
                transform="translate(0 4)"
              />
            </>
          )}
        </Svg>
      )}
    </View>
  );
}

function RateBlock({
  icon,
  label,
  bytesPerSecond,
  tone,
  available,
}: {
  icon: IconName;
  label: string;
  bytesPerSecond: number;
  tone: string;
  available: boolean;
}) {
  const colors = useColors();
  const parts = splitRate(bytesPerSecond);
  return (
    <View style={styles.rateBlock}>
      <View style={styles.rateLabelRow}>
        <View style={[styles.rateDot, { backgroundColor: `${tone}22` }]}>
          <MaterialIcons name={icon} size={13} color={tone} />
        </View>
        <Text style={[styles.rateLabel, { color: colors.muted }]}>{label}</Text>
      </View>
      <View style={styles.rateValueRow}>
        <Text style={[styles.rateValue, { color: colors.foreground }]}>
          {available ? parts.value : "—"}
        </Text>
        {available && (
          <Text style={[styles.rateUnit, { color: colors.muted }]}>
            {parts.unit}
          </Text>
        )}
      </View>
    </View>
  );
}

function TrafficCard({
  status,
  connected,
  mode,
}: {
  status: ConnectionStatus;
  connected: boolean;
  mode: VpnSettings["mode"];
}) {
  const colors = useColors();
  const scheme = (useColorScheme() ?? "light") as ColorScheme;
  const live = connected && status.trafficAvailable;
  const rateLive = live && status.trafficRateReady;
  const history = useRateHistory(status, live, status.trafficRateReady);
  const peak = Math.max(0, ...history.down);
  const average = history.down.length
    ? history.down.reduce((sum, value) => sum + value, 0) / history.down.length
    : undefined;
  const sessionTotal = live ? status.downloadBytes + status.uploadBytes : 0;
  const pill = live
    ? { label: "LIVE", tone: trafficTone(true, false, scheme) }
    : connected
      ? { label: "WAITING FOR SAMPLE", tone: trafficTone(false, true, scheme) }
      : { label: "IDLE", tone: trafficTone(false, false, scheme) };

  return (
    <Card>
      <View style={styles.rowBetween}>
        <View style={styles.titleRow}>
          <MaterialIcons name="swap-vert" size={19} color={colors.primary} />
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>
            Live traffic
          </Text>
        </View>
        <View style={[styles.pill, { backgroundColor: `${pill.tone}1A` }]}>
          <View style={[styles.pillDot, { backgroundColor: pill.tone }]} />
          <Text style={[styles.pillText, { color: pill.tone }]}>
            {pill.label}
          </Text>
        </View>
      </View>

      <View style={styles.rateRow}>
        <RateBlock
          icon="arrow-downward"
          label="Download"
          bytesPerSecond={status.downloadRate}
          tone={statusTone("info", scheme)}
          available={rateLive}
        />
        <View
          style={[styles.rateDivider, { backgroundColor: colors.border }]}
        />
        <RateBlock
          icon="arrow-upward"
          label="Upload"
          bytesPerSecond={status.uploadRate}
          tone={statusTone("connect", scheme)}
          available={rateLive}
        />
      </View>

      <MemoSparkline
        down={history.down}
        up={history.up}
        downColor={statusTone("info", scheme)}
        upColor={statusTone("connect", scheme)}
        gridColor={`${colors.muted}33`}
      />
      <View style={[styles.chartMeta, { borderTopColor: colors.border }]}>
        <View style={styles.chartMetaCell}>
          <Text style={[styles.chartMetaValue, { color: colors.foreground }]}>
            {rateLive
              ? `${splitRate(status.downloadRate).value} ${splitRate(status.downloadRate).unit}`
              : "—"}
          </Text>
          <Text style={[styles.chartMetaLabel, { color: colors.muted }]}>
            Current ↓
          </Text>
        </View>
        <View style={styles.chartMetaCell}>
          <Text style={[styles.chartMetaValue, { color: colors.foreground }]}>
            {average !== undefined
              ? `${splitRate(average).value} ${splitRate(average).unit}`
              : "—"}
          </Text>
          <Text style={[styles.chartMetaLabel, { color: colors.muted }]}>
            Average ↓
          </Text>
        </View>
        <View style={styles.chartMetaCell}>
          <Text style={[styles.chartMetaValue, { color: colors.foreground }]}>
            {history.down.length
              ? `${splitRate(peak).value} ${splitRate(peak).unit}`
              : "—"}
          </Text>
          <Text style={[styles.chartMetaLabel, { color: colors.muted }]}>
            Peak ↓
          </Text>
        </View>
      </View>
      <View style={[styles.rowBetween, { marginTop: 8 }]}>
        <Text style={[styles.hint, { color: colors.muted }]}>
          {rateLive
            ? `Real Xray samples · ${history.down.length}s window · updated ${Math.max(0, Math.round((Date.now() - status.trafficSampledAt) / 1000))}s ago`
            : connected
              ? !live
                ? mode === "proxy"
                  ? "Waiting for an app configured to use the local proxy"
                  : "Waiting for device traffic through the VPN tunnel"
                : "Measuring the first complete traffic interval…"
              : "Connect to start measuring"}
        </Text>
      </View>
      {connected && !live && (
        <Text style={[styles.source, { color: colors.muted, marginTop: 4 }]}>
          {mode === "proxy"
            ? "Local Proxy is not system-wide. Configure an app to use the proxy shown on the Proxy tab, or switch to Device VPN."
            : "Open a page in a routed app. If counters remain unavailable, open Diagnostics for the native metrics reason."}
        </Text>
      )}

      <View style={[styles.totals, { borderTopColor: colors.border }]}>
        <View style={styles.totalCell}>
          <Text style={[styles.totalValue, { color: colors.foreground }]}>
            {live ? formatBytes(sessionTotal) : "—"}
          </Text>
          <Text style={[styles.totalLabel, { color: colors.muted }]}>
            This session
          </Text>
        </View>
        <View style={styles.totalCell}>
          <Text style={[styles.totalValue, { color: colors.foreground }]}>
            {formatBytes(status.totalDownloadBytes)}
          </Text>
          <Text style={[styles.totalLabel, { color: colors.muted }]}>
            Total ↓
          </Text>
        </View>
        <View style={styles.totalCell}>
          <Text style={[styles.totalValue, { color: colors.foreground }]}>
            {formatBytes(status.totalUploadBytes)}
          </Text>
          <Text style={[styles.totalLabel, { color: colors.muted }]}>
            Total ↑
          </Text>
        </View>
      </View>
      <Text style={[styles.source, { color: colors.muted }]}>
        {"Measured from Xray's tunnel counters. Nothing is estimated."}
      </Text>
    </Card>
  );
}

const SHIELD_LABELS: Record<string, string> = {
  tunnel: "Tunnel",
  ipv6: "IPv6",
  dns: "DNS",
  killswitch: "Kill switch",
  apps: "All apps",
};

function ShieldCard({
  settings,
  onToggle,
  busy,
}: {
  settings: VpnSettings;
  onToggle: (enabled: boolean) => void;
  busy?: boolean;
}) {
  const colors = useColors();
  const enabled = settings.ghostMode === true;
  const level = ghostLevel(settings);
  const items = ghostPosture(settings).filter((item) => item.critical);
  const tone =
    level === "full"
      ? colors.success
      : level === "partial"
        ? colors.warning
        : colors.muted;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={styles.rowBetween}>
        <View style={styles.shieldHead}>
          <View
            style={[
              styles.shieldIcon,
              { backgroundColor: `${colors.muted}14` },
            ]}
          >
            <MaterialIcons
              name={enabled ? "visibility-off" : "remove-red-eye"}
              size={22}
              color={tone}
            />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>
              Ghost Mode
            </Text>
            <Text
              style={[styles.hint, { color: tone, fontWeight: "800" }]}
              numberOfLines={1}
            >
              {level === "full"
                ? "Full protection"
                : level === "partial"
                  ? "Partial · needs Device VPN"
                  : "Off"}
            </Text>
          </View>
        </View>
        <Switch
          accessibilityLabel="Ghost Mode"
          accessibilityHint="Toggles the stricter privacy profile"
          value={enabled}
          disabled={busy}
          onValueChange={onToggle}
          trackColor={{ false: colors.border, true: `${colors.primary}88` }}
          thumbColor={enabled ? colors.primary : colors.surface}
        />
      </View>

      {enabled ? (
        <View style={styles.chipWrap}>
          {items.map((item) => {
            const chipTone =
              item.state === "on"
                ? colors.success
                : item.state === "warn"
                  ? colors.warning
                  : colors.error;
            return (
              <View
                key={item.id}
                style={[
                  styles.chip,
                  {
                    backgroundColor: `${chipTone}14`,
                    borderColor: `${chipTone}38`,
                  },
                ]}
              >
                <MaterialIcons
                  name={item.state === "on" ? "check-circle" : "error-outline"}
                  size={14}
                  color={chipTone}
                />
                <Text style={[styles.chipText, { color: colors.foreground }]}>
                  {SHIELD_LABELS[item.id] ?? item.label}
                </Text>
              </View>
            );
          })}
        </View>
      ) : (
        <Text style={[styles.body, { color: colors.muted }]}>
          Encrypted DNS through the tunnel, Kill Switch and every app routed
          through the VPN, so nothing slips out with your real address.
        </Text>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Run privacy check"
        onPress={() => router.push("/privacy" as never)}
        style={({ pressed }) => [
          styles.linkButton,
          { borderColor: colors.border },
          pressed && styles.pressed,
        ]}
      >
        <MaterialIcons name="fact-check" size={17} color={colors.primary} />
        <Text style={[styles.linkButtonText, { color: colors.primary }]}>
          Run privacy check
        </Text>
        <MaterialIcons name="chevron-right" size={18} color={colors.primary} />
      </Pressable>
    </View>
  );
}

function RouteFlow({
  active,
  dns,
  protocol,
}: {
  active: boolean;
  dns: string;
  protocol: string;
}) {
  const colors = useColors();
  const nodes: { icon: IconName; label: string }[] = [
    { icon: "smartphone", label: "Your device" },
    { icon: "vpn-lock", label: "Baryo tunnel" },
    { icon: "dns", label: dns },
    { icon: "public", label: protocol },
  ];
  return (
    <Card style={{ backgroundColor: colors.background }}>
      <View style={styles.flow}>
        {nodes.map((node, index) => (
          <View key={node.label + index} style={styles.flowNodeWrap}>
            <View style={styles.flowNode}>
              <View
                style={[
                  styles.flowIcon,
                  {
                    backgroundColor: active
                      ? colors.primary
                      : `${colors.muted}1F`,
                  },
                ]}
              >
                <MaterialIcons
                  name={node.icon}
                  size={18}
                  color={active ? "#FFFFFF" : colors.muted}
                />
              </View>
              <Text
                style={[styles.flowLabel, { color: colors.muted }]}
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.86}
              >
                {node.label}
              </Text>
            </View>
            {index < nodes.length - 1 && (
              <View
                style={[
                  styles.flowLine,
                  {
                    backgroundColor: active
                      ? `${colors.primary}88`
                      : colors.border,
                  },
                ]}
              />
            )}
          </View>
        ))}
      </View>
    </Card>
  );
}

// Telemetry updates frequently. These memo boundaries keep unrelated cards and
// controls from re-rendering when their own inputs have not changed.
const MemoPowerOrb = memo(PowerOrb);
const MemoSessionClock = memo(SessionClock);
const MemoSparkline = memo(Sparkline);
const MemoTrafficCard = memo(TrafficCard);
const MemoShieldCard = memo(ShieldCard);
const MemoRouteFlow = memo(RouteFlow);

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

export function DashboardView({
  selectedProfile,
  hydrating = false,
  status,
  settings,
  busy,
  smartPauseBusy = false,
  testing,
  ghostBusy,
  onToggleConnection,
  onTestServer,
  onToggleGhost,
  onOpenDiagnostics,
  smartPause = null,
  onStartSmartPause,
  onCancelSmartPause,
  firstRun,
}: DashboardViewProps) {
  const colors = useColors();
  const { width: windowWidth } = useWindowDimensions();
  const compact = windowWidth < 380;
  const narrow = windowWidth < 420;
  const reducedMotion = useSystemReducedMotion();
  const scheme = (useColorScheme() ?? "light") as ColorScheme;
  const disconnecting = status.state === "disconnecting" || status.stopPending;
  const connected = status.state === "connected" && !disconnecting;
  const connecting = status.state === "connecting";
  const failed = status.state === "error" && !disconnecting;
  const trafficLive = connected && status.trafficAvailable;
  const trafficRateLive = trafficLive && status.trafficRateReady;
  const telemetryLabel = trafficRateLive
    ? "LIVE"
    : connected
      ? "MEASURING"
      : "IDLE";
  const orbState = connected
    ? "connected"
    : disconnecting
      ? "disconnecting"
      : connecting
        ? "connecting"
        : failed
          ? "error"
          : "idle";
  const tone = connectionTone(
    failed
      ? "error"
      : connected
        ? "connected"
        : connecting
          ? "connecting"
          : disconnecting
            ? "disconnecting"
            : "idle",
    scheme,
  );
  const orbTone =
    scheme === "dark"
      ? !connected && !connecting && !disconnecting && !failed
        ? "#F7FAFF"
        : tone
      : tone;
  const effective = useMemo(() => applyGhostOverlay(settings), [settings]);
  // Preserve a generous tap target while reserving room for text and metrics
  // on narrow Android screens.
  const orbSize = compact
    ? 136
    : Math.min(154, Math.max(136, windowWidth - (narrow ? 228 : 214)));
  const displayProtocol = String(
    selectedProfile?.protocol ?? "unknown",
  ).toUpperCase();
  const displayName = String(selectedProfile?.name ?? "Unnamed server");
  const displayHost = String(selectedProfile?.host ?? "unknown");
  const displayPort = Number.isFinite(selectedProfile?.port)
    ? String(selectedProfile?.port)
    : "—";

  const history = selectedProfile?.testHistory ?? EMPTY_HISTORY;
  const averagePing = useMemo(
    () =>
      history.length
        ? Math.round(
            history.reduce((sum, value) => sum + value, 0) / history.length,
          )
        : undefined,
    [history],
  );
  const pingTone = semanticPingTone(
    averagePing,
    Boolean(selectedProfile?.lastPingError),
    scheme,
  );
  const [pauseNow, setPauseNow] = useState(Date.now());
  useEffect(() => {
    if (!smartPause) return;
    const timer = setInterval(() => setPauseNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [smartPause]);
  const pauseSeconds = smartPause
    ? Math.max(0, Math.ceil((smartPause.resumeAt - pauseNow) / 1000))
    : 0;
  const pauseLabel = `${Math.floor(pauseSeconds / 60)}:${String(pauseSeconds % 60).padStart(2, "0")}`;

  const headline = connected
    ? "Protected"
    : disconnecting
      ? "Disconnecting…"
      : connecting
        ? "Connecting…"
        : failed
          ? "Needs attention"
          : "Not protected";
  const subline = connected
    ? `Traffic flows through ${displayProtocol === "UNKNOWN" ? "the tunnel" : displayProtocol}`
    : disconnecting
      ? "Waiting for Android to finish VPN cleanup"
      : connecting
        ? "Tap the button to cancel"
        : failed
          ? status.error || "Open Activity for details"
          : "Tap the button to connect";
  const sourceTab = selectedProfile?.sourceId ?? "manual";
  const openServers = useCallback(
    () =>
      router.push({
        pathname: "/servers" as never,
        params: { tab: sourceTab },
      } as never),
    [sourceTab],
  );
  const openActivity = useCallback(() => router.push("/activity" as never), []);
  const openDiagnostics = useCallback(
    () => onOpenDiagnostics(),
    [onOpenDiagnostics],
  );

  // Keep the real dashboard hidden until persisted profiles and selection have
  // both been restored. This prevents a false first-run/loading frame on a
  // cold reopen without adding a splash or replacement screen.
  if (hydrating) return null;

  return (
    <>
      <View style={hs.header}>
        <View
          style={[
            hs.brandChip,
            {
              backgroundColor: `${colors.primary}1A`,
              borderColor: `${colors.primary}40`,
            },
          ]}
        >
          <MaterialIcons name="shield" size={20} color={colors.primary} />
        </View>
        <View style={hs.headerCopy}>
          <Text style={[hs.kicker, { color: colors.primary }]}>BARYO VPN</Text>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
            maxFontSizeMultiplier={1.1}
            style={[hs.pageTitle, { color: colors.foreground }]}
          >
            Home
          </Text>
        </View>
        <StatusBadge state={disconnecting ? "disconnecting" : status.state} />
      </View>

      {!selectedProfile ? (
        firstRun
      ) : (
        <>
          <View
            style={[
              hs.hero,
              {
                backgroundColor: colors.surface,
                borderColor: connected ? `${tone}66` : `${colors.border}`,
              },
            ]}
          >
            <View
              pointerEvents="none"
              style={[hs.heroGlow, { backgroundColor: `${tone}14` }]}
            />
            <View style={hs.heroTop}>
              <View style={hs.heroCopy}>
                <View style={hs.heroKickerRow}>
                  <View style={[hs.heroDot, { backgroundColor: tone }]} />
                  <Text style={[hs.heroKicker, { color: tone }]}>
                    CONNECTION
                  </Text>
                </View>
                <Text
                  style={[hs.heroTitle, { color: colors.foreground }]}
                  maxFontSizeMultiplier={1.1}
                >
                  {headline}
                </Text>
                <Text
                  style={[
                    hs.heroSubtitle,
                    { color: failed ? colors.error : colors.muted },
                  ]}
                  numberOfLines={2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.88}
                  maxFontSizeMultiplier={1.1}
                >
                  {subline}
                </Text>
              </View>
              <View
                style={[
                  hs.modeChip,
                  {
                    backgroundColor: `${colors.primary}14`,
                    borderColor: `${colors.primary}33`,
                  },
                ]}
              >
                <MaterialIcons
                  name={
                    settings.mode === "vpn" ? "shield" : "settings-ethernet"
                  }
                  size={14}
                  color={colors.primary}
                />
                <Text style={[hs.modeChipText, { color: colors.primary }]}>
                  {settings.mode === "vpn" ? "VPN" : "PROXY"}
                </Text>
              </View>
            </View>

            <View style={[hs.orbArea, compact && hs.orbAreaCompact]}>
              <MemoPowerOrb
                tone={orbTone}
                state={orbState}
                disabled={disconnecting || (busy && !connecting)}
                reducedMotion={reducedMotion}
                size={orbSize}
                darkMode={scheme === "dark"}
                onPress={onToggleConnection}
              />
            </View>

            <View style={hs.metaRow}>
              {connected && (
                <View
                  style={[
                    hs.metaPill,
                    { backgroundColor: `${tone}18`, borderColor: `${tone}40` },
                  ]}
                >
                  <MaterialIcons name="timer" size={15} color={tone} />
                  <MemoSessionClock
                    startedAt={status.startedAt}
                    active
                    color={tone}
                  />
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Test selected server ping"
                onPress={onTestServer}
                disabled={testing}
                style={({ pressed }) => [
                  hs.metaPill,
                  {
                    backgroundColor: `${colors.warning}18`,
                    borderColor: `${colors.warning}50`,
                  },
                  pressed && styles.pressed,
                  testing && styles.dimmed,
                ]}
              >
                <MaterialIcons
                  name={testing ? "hourglass-top" : "speed"}
                  size={15}
                  color={colors.warning}
                />
                <Text style={[hs.metaPillText, { color: colors.warning }]}>
                  {testing
                    ? "TESTING"
                    : selectedProfile?.lastPingError
                      ? "PING ERROR"
                      : selectedProfile?.lastPing
                        ? `${selectedProfile.lastPing} ms`
                        : "PING —"}
                </Text>
              </Pressable>
            </View>

            <View style={hs.statRow}>
              <View
                style={[
                  hs.statTile,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    hs.statIcon,
                    { backgroundColor: `${statusTone("info", scheme)}1A` },
                  ]}
                >
                  <MaterialIcons
                    name="arrow-downward"
                    size={16}
                    color={statusTone("info", scheme)}
                  />
                </View>
                <Text style={[hs.statValue, { color: colors.foreground }]}>
                  {trafficRateLive
                    ? `${splitRate(status.downloadRate).value} ${splitRate(status.downloadRate).unit}`
                    : "—"}
                </Text>
                <Text style={[hs.statLabel, { color: colors.muted }]}>
                  Download
                </Text>
              </View>
              <View
                style={[
                  hs.statTile,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    hs.statIcon,
                    { backgroundColor: `${statusTone("connect", scheme)}1A` },
                  ]}
                >
                  <MaterialIcons
                    name="arrow-upward"
                    size={16}
                    color={statusTone("connect", scheme)}
                  />
                </View>
                <Text style={[hs.statValue, { color: colors.foreground }]}>
                  {trafficRateLive
                    ? `${splitRate(status.uploadRate).value} ${splitRate(status.uploadRate).unit}`
                    : "—"}
                </Text>
                <Text style={[hs.statLabel, { color: colors.muted }]}>
                  Upload
                </Text>
              </View>
            </View>
            <View style={hs.liveRow}>
              <View
                accessibilityRole="text"
                accessibilityLabel={`Traffic telemetry ${telemetryLabel.toLowerCase()}`}
                style={[
                  hs.livePill,
                  {
                    backgroundColor: `${trafficRateLive ? colors.success : connected ? colors.warning : colors.muted}14`,
                    borderColor: `${trafficRateLive ? colors.success : connected ? colors.warning : colors.muted}45`,
                  },
                ]}
              >
                <MaterialIcons
                  name={
                    trafficRateLive
                      ? "bolt"
                      : connected
                        ? "sync"
                        : "pause-circle-outline"
                  }
                  size={13}
                  color={
                    trafficRateLive
                      ? colors.success
                      : connected
                        ? colors.warning
                        : colors.muted
                  }
                />
                <View
                  style={[
                    hs.liveDot,
                    {
                      backgroundColor: trafficRateLive
                        ? colors.success
                        : connected
                          ? colors.warning
                          : colors.muted,
                    },
                  ]}
                />
                <Text
                  style={[
                    hs.liveText,
                    {
                      color: trafficRateLive
                        ? colors.success
                        : connected
                          ? colors.warning
                          : colors.muted,
                    },
                  ]}
                >
                  {telemetryLabel}
                </Text>
              </View>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change selected server"
            onPress={openServers}
            style={({ pressed }) => [
              hs.routeCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <View
              style={[hs.routeIcon, { backgroundColor: `${colors.primary}1A` }]}
            >
              <MaterialIcons name="public" size={22} color={colors.primary} />
            </View>
            <View style={styles.flex}>
              <Text style={[hs.routeKicker, { color: colors.muted }]}>
                ACTIVE ROUTE
              </Text>
              <Text
                style={[hs.routeName, { color: colors.foreground }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
                maxFontSizeMultiplier={1.1}
              >
                {displayName}
              </Text>
              <Text
                style={[hs.routeMeta, { color: colors.muted }]}
                numberOfLines={1}
              >
                {displayProtocol} · {displayHost}:{displayPort}
              </Text>
            </View>
            <View style={hs.routeBars}>
              {[0, 1, 2, 3, 4].map((index) => (
                <View
                  key={index}
                  style={[
                    hs.routeBar,
                    {
                      height: 6 + index * 3,
                      backgroundColor:
                        history.length > index ? pingTone : `${colors.muted}33`,
                    },
                  ]}
                />
              ))}
            </View>
            <MaterialIcons
              name="chevron-right"
              size={22}
              color={colors.muted}
            />
          </Pressable>

          <View
            style={[
              hs.pauseCard,
              {
                backgroundColor: colors.surface,
                borderColor: smartPause ? `${colors.warning}66` : colors.border,
              },
            ]}
          >
            <View style={hs.pauseHeader}>
              <View
                style={[
                  hs.pauseIcon,
                  { backgroundColor: `${colors.warning}18` },
                ]}
              >
                <MaterialIcons
                  name={smartPause ? "hourglass-top" : "pause-circle-outline"}
                  size={22}
                  color={colors.warning}
                />
              </View>
              <View style={styles.flex}>
                <Text style={[hs.pauseTitle, { color: colors.foreground }]}>
                  Smart Pause
                </Text>
                <Text style={[hs.pauseSubtitle, { color: colors.muted }]}>
                  {smartPauseBusy
                    ? "Applying your pause securely…"
                    : smartPause
                      ? `Resumes automatically in ${pauseLabel} · ${new Date(smartPause.resumeAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                      : "Temporarily sleep the tunnel without losing your server"}
                </Text>
              </View>
              {smartPause && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel Smart Pause"
                  accessibilityHint="Resume the VPN now and remove the automatic resume timer"
                  accessibilityState={{
                    disabled: smartPauseBusy,
                    busy: smartPauseBusy,
                  }}
                  onPress={onCancelSmartPause}
                  disabled={smartPauseBusy}
                  style={({ pressed }) => [
                    hs.pauseCancel,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[hs.pauseCancelText, { color: colors.error }]}>
                    Cancel
                  </Text>
                </Pressable>
              )}
            </View>
            {!smartPause && (
              <View style={hs.pausePresets}>
                {[5, 10, 20, 30].map((minutes) => (
                  <Pressable
                    key={minutes}
                    accessibilityRole="button"
                    accessibilityLabel={`Pause VPN for ${minutes} minutes`}
                    disabled={!connected || busy || smartPauseBusy}
                    onPress={() =>
                      onStartSmartPause?.(minutes as 5 | 10 | 20 | 30)
                    }
                    style={({ pressed }) => [
                      hs.pausePreset,
                      {
                        backgroundColor: `${colors.primary}12`,
                        borderColor: `${colors.primary}35`,
                      },
                      pressed && styles.pressed,
                      (!connected || busy || smartPauseBusy) && styles.dimmed,
                    ]}
                  >
                    <Text
                      style={[hs.pausePresetText, { color: colors.primary }]}
                    >
                      {minutes} min
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          <View style={hs.quickRow}>
            {(
              [
                { icon: "dns", label: "Servers", onPress: openServers },
                { icon: "list-alt", label: "Activity", onPress: openActivity },
                {
                  icon: "troubleshoot",
                  label: "Diagnose",
                  onPress: openDiagnostics,
                },
              ] as const
            ).map((item) => (
              <Pressable
                key={item.label}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={item.onPress}
                style={({ pressed }) => [
                  hs.quickItem,
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    hs.quickCircle,
                    {
                      backgroundColor: colors.surface,
                      borderColor: `${colors.primary}33`,
                    },
                  ]}
                >
                  <MaterialIcons
                    name={item.icon}
                    size={26}
                    color={colors.primary}
                  />
                </View>
                <Text style={[hs.quickLabel, { color: colors.foreground }]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={hs.sectionHeader}>
            <View style={styles.flex}>
              <Text style={[hs.sectionTitle, { color: colors.foreground }]}>
                Live telemetry
              </Text>
              <Text style={[hs.sectionBody, { color: colors.muted }]}>
                The important signals, organized in one place.
              </Text>
            </View>
            <Pressable
              onPress={openDiagnostics}
              style={({ pressed }) => [
                hs.sectionLink,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[hs.sectionLinkText, { color: colors.primary }]}>
                Details
              </Text>
              <MaterialIcons
                name="arrow-forward"
                size={15}
                color={colors.primary}
              />
            </Pressable>
          </View>
          <MemoTrafficCard
            status={status}
            connected={connected}
            mode={settings.mode}
          />

          <View style={hs.sectionHeader}>
            <View style={styles.flex}>
              <Text style={[hs.sectionTitle, { color: colors.foreground }]}>
                Privacy & protection
              </Text>
            </View>
          </View>
          <MemoShieldCard
            settings={settings}
            onToggle={onToggleGhost}
            busy={ghostBusy}
          />

          <View style={hs.sectionHeader}>
            <View style={styles.flex}>
              <Text style={[hs.sectionTitle, { color: colors.foreground }]}>
                Route overview
              </Text>
            </View>
          </View>
          <MemoRouteFlow
            active={connected}
            dns={dnsShortLabel(effective.dnsMode)}
            protocol={displayProtocol}
          />
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  header: {
    alignItems: "center",
    gap: 10,
  },
  headerCompact: { gap: 8 },
  headerIdentity: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  eyebrow: { fontSize: 11, fontWeight: "900", letterSpacing: 1.6 },
  eyebrowSmall: { fontSize: 10, fontWeight: "800", letterSpacing: 1.1 },
  title: { fontSize: 17, fontWeight: "900", letterSpacing: -0.6, marginTop: 2 },
  titleCompact: { fontSize: 16 },
  headerSubtitle: { fontSize: 10, fontWeight: "600", marginTop: 3 },
  homeHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  brandMark: {
    alignItems: "center",
    borderRadius: 15,
    borderWidth: 1,
    height: 34,
    justifyContent: "center",
    marginTop: 1,
    width: 34,
  },
  homeHeaderCopy: { flex: 1, minWidth: 0 },
  connectionCard: {
    borderRadius: 30,
    borderWidth: 1,
    marginTop: 12,
    overflow: "hidden",
    padding: 16,
    shadowOffset: { height: 10, width: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 22,
    elevation: 3,
  },
  connectionTopline: {
    alignItems: "flex-start",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    justifyContent: "space-between",
  },
  connectionTopCopy: { flex: 1, minWidth: 0 },
  connectionKicker: { fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  connectionTitle: {
    fontSize: 17,
    fontWeight: "900",
    letterSpacing: -0.8,
    marginTop: 4,
  },
  connectionSubtitle: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 16,
    marginTop: 4,
  },
  connectionMode: {
    alignItems: "center",
    borderRadius: 13,
    borderColor: "#6C63FF35",
    borderWidth: 1,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  connectionBadges: {
    alignItems: "flex-end",
    gap: 7,
    marginLeft: "auto",
    paddingTop: 1,
  },
  connectionModeText: { fontSize: 10, fontWeight: "900", letterSpacing: 0.7 },
  pingBadge: {
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    marginTop: 0,
    minWidth: 86,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  pingBadgeText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.35,
  },
  connectionMetrics: {
    alignItems: "center",
    gap: 11,
    marginLeft: 8,
    marginTop: 2,
  },
  connectionMetricsCompact: { marginLeft: 0, marginTop: 4 },
  connectionOrbArea: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    marginBottom: 1,
    marginTop: 2,
  },
  connectionOrbAreaCompact: {
    flexDirection: "column",
    marginTop: 2,
  },
  trafficSnapshot: {
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 14,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  trafficSnapshotHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  trafficSnapshotTitle: { alignItems: "center", flexDirection: "row", gap: 6 },
  trafficSnapshotLabel: { fontSize: 11, fontWeight: "900" },
  trafficSnapshotRates: {
    alignItems: "center",
    flexDirection: "row",
    marginTop: 8,
  },
  trafficSnapshotRate: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 5,
  },
  trafficSnapshotValue: { fontSize: 12, fontWeight: "900" },
  trafficSnapshotHint: { fontSize: 10, fontWeight: "600" },
  trafficSnapshotDivider: {
    height: 22,
    marginHorizontal: 8,
    width: StyleSheet.hairlineWidth,
  },
  serverCard: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    marginTop: 12,
    padding: 14,
  },
  serverHealth: { alignItems: "flex-end", gap: 5 },
  serverHealthText: { fontSize: 9, fontWeight: "800" },
  sectionHeadingRow: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
    marginBottom: 12,
    marginTop: 24,
    paddingTop: 16,
  },
  sectionHeadingCopy: { flex: 1, minWidth: 0 },
  sectionHeadingTitle: { fontSize: 14, fontWeight: "900", letterSpacing: -0.2 },
  sectionHeadingBody: { fontSize: 10, fontWeight: "600", marginTop: 3 },
  headingLink: {
    alignItems: "center",
    flexDirection: "row",
    gap: 3,
    padding: 4,
  },
  headingLinkText: { fontSize: 11, fontWeight: "900" },
  sectionLabel: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    marginBottom: 12,
    marginTop: 24,
    minHeight: 18,
  },
  sectionLabelAccent: {
    borderRadius: 2,
    height: 12,
    width: 3,
  },
  sectionLabelText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.35,
  },
  sectionLabelLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  card: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 2,
  },
  rowBetween: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
  },
  chipRow: {
    alignItems: "center",
    alignSelf: "stretch",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  titleRow: { alignItems: "center", flexDirection: "row", gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: "800", letterSpacing: -0.2 },
  hint: { fontSize: 11, fontWeight: "600" },
  body: { fontSize: 12, fontWeight: "500", lineHeight: 17, marginTop: 12 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },
  dimmed: { opacity: 0.55 },
  hero: {
    alignItems: "center",
    borderRadius: 32,
    borderWidth: 1,
    marginTop: 16,
    overflow: "hidden",
    paddingBottom: 2,
    paddingTop: 16,
    shadowOffset: { height: 9, width: 0 },
    shadowOpacity: 0.12,
    shadowRadius: 22,
    elevation: 4,
  },
  heroCompact: {
    borderRadius: 26,
    marginTop: 10,
    paddingTop: 12,
  },
  modeChip: {
    alignItems: "center",
    borderRadius: 999,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modeChipText: { fontSize: 10, fontWeight: "900", letterSpacing: 0.9 },
  heroStatusRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 7,
    marginTop: 12,
  },
  statusDot: { borderRadius: 5, height: 8, width: 8 },
  heroStatusLabel: { fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  heroStatusDivider: { backgroundColor: "#9CA3AF55", height: 14, width: 1 },
  heroStatusValue: { fontSize: 10, fontWeight: "800", letterSpacing: 0.8 },
  orbStage: {
    alignItems: "center",
    height: 236,
    justifyContent: "center",
    marginTop: 4,
    width: 236,
  },
  orbPulse: {
    borderRadius: 66,
    borderWidth: 3,
    height: 132,
    position: "absolute",
    width: 132,
  },
  orbBreathingRing: {
    borderRadius: 78,
    borderWidth: 1.5,
    height: 156,
    position: "absolute",
    width: 156,
  },
  orbSignalRing: {
    borderRadius: 92,
    borderWidth: 2,
    height: 184,
    position: "absolute",
    width: 184,
  },
  orbBusyMark: { alignItems: "center", justifyContent: "center" },
  orbBusyDot: { borderRadius: 3, height: 6, marginTop: 5, width: 6 },
  orbCore: {
    alignItems: "center",
    borderRadius: 66,
    elevation: 10,
    height: 132,
    justifyContent: "center",
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 18,
    width: 132,
  },
  orbPressed: { transform: [{ scale: 0.96 }] },
  orbStateLabel: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1.2,
    marginTop: -8,
  },
  headline: {
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.5,
    marginTop: 2,
  },
  subline: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 4,
    maxWidth: 280,
    paddingHorizontal: 16,
    textAlign: "center",
  },
  clockPill: {
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    marginTop: 0,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  clock: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  vitals: {
    alignSelf: "stretch",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    marginTop: 18,
  },
  vital: { alignItems: "center", flex: 1, gap: 3, paddingVertical: 14 },
  vitalValue: { fontSize: 13, fontWeight: "800", maxWidth: 96 },
  vitalLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },

  server: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
    marginTop: 14,
    padding: 14,
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 1,
  },
  serverIcon: {
    alignItems: "center",
    borderRadius: 14,
    height: 46,
    justifyContent: "center",
    width: 46,
  },
  serverName: { fontSize: 14, fontWeight: "800", marginTop: 2 },
  serverBars: { alignItems: "flex-end", flexDirection: "row", gap: 3 },
  serverBar: { borderRadius: 2, width: 4 },

  pill: {
    alignItems: "center",
    borderRadius: 999,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  pillDot: { borderRadius: 4, height: 6, width: 6 },
  pillText: { fontSize: 11, fontWeight: "900", letterSpacing: 0.6 },
  rateRow: {
    alignItems: "center",
    flexDirection: "row",
    marginBottom: 14,
    marginTop: 16,
  },
  rateBlock: { flex: 1, minWidth: 0 },
  rateDivider: {
    alignSelf: "stretch",
    marginHorizontal: 14,
    width: StyleSheet.hairlineWidth,
  },
  rateLabelRow: { alignItems: "center", flexDirection: "row", gap: 7 },
  rateDot: {
    alignItems: "center",
    borderRadius: 8,
    height: 22,
    justifyContent: "center",
    width: 22,
  },
  rateLabel: { fontSize: 12, fontWeight: "700" },
  rateValueRow: {
    alignItems: "baseline",
    flexDirection: "row",
    gap: 4,
    marginTop: 6,
  },
  rateValue: {
    fontSize: 22,
    fontVariant: ["tabular-nums"],
    fontWeight: "900",
    letterSpacing: -1,
  },
  rateUnit: { fontSize: 12, fontWeight: "800" },
  chartMeta: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    marginTop: 4,
    paddingTop: 10,
  },
  chartMetaCell: { flex: 1, minWidth: 0 },
  chartMetaValue: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    fontWeight: "900",
  },
  chartMetaLabel: { fontSize: 10, fontWeight: "700", marginTop: 3 },
  totals: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    marginTop: 12,
    paddingTop: 12,
  },
  totalCell: { flex: 1 },
  totalValue: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    fontWeight: "800",
  },
  totalLabel: { fontSize: 12, fontWeight: "600", marginTop: 3 },
  source: { fontSize: 12, fontWeight: "500", lineHeight: 18, marginTop: 12 },

  shieldHead: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 12,
    minWidth: 0,
  },
  shieldIcon: {
    alignItems: "center",
    borderRadius: 14,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 14 },
  chip: {
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  chipText: { fontSize: 12, fontWeight: "800" },
  linkButton: {
    alignItems: "center",
    alignSelf: "stretch",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  linkButtonText: { flex: 1, fontSize: 13, fontWeight: "800" },

  flow: { alignItems: "flex-start", flexDirection: "row", minWidth: 0 },
  flowNodeWrap: { alignItems: "flex-start", flex: 1, flexDirection: "row" },
  flowNode: { alignItems: "center", flex: 1, minWidth: 0 },
  flowIcon: {
    alignItems: "center",
    borderRadius: 16,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  flowLabel: {
    maxWidth: 72,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 7,
    textAlign: "center",
  },
  flowLine: {
    borderRadius: 2,
    flex: 1,
    height: 3,
    marginHorizontal: -6,
    marginTop: 18,
  },

  tiles: { flexDirection: "row", gap: 10, marginBottom: 8 },
  tilesCompact: { flexWrap: "wrap" },
  tile: {
    alignItems: "center",
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    gap: 8,
    minHeight: 96,
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 14,
  },
  tileIcon: {
    alignItems: "center",
    borderRadius: 13,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  tileLabel: { fontSize: 12, fontWeight: "800", textAlign: "center" },
});

/* ------------------------------------------------------------------ */
/* Home layout (redesign)                                              */
/* ------------------------------------------------------------------ */

const hs = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 18,
    paddingHorizontal: 2,
  },
  brandChip: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: { flex: 1, minWidth: 0 },
  kicker: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  pageTitle: {
    fontSize: 26,
    fontWeight: "800",
    letterSpacing: -0.4,
    marginTop: 1,
  },

  hero: {
    borderRadius: 30,
    borderWidth: 1,
    padding: 20,
    paddingBottom: 18,
    overflow: "hidden",
    marginBottom: 14,
  },
  heroGlow: {
    position: "absolute",
    top: -80,
    left: -40,
    right: -40,
    height: 220,
    borderRadius: 200,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  heroCopy: { flex: 1, minWidth: 0 },
  heroKickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 6,
  },
  heroDot: { width: 7, height: 7, borderRadius: 4 },
  heroKicker: { fontSize: 11, fontWeight: "700", letterSpacing: 1.3 },
  heroTitle: { fontSize: 23, fontWeight: "800", letterSpacing: -0.4 },
  heroSubtitle: { fontSize: 11, lineHeight: 17, marginTop: 4 },
  modeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  modeChipText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.8 },

  orbArea: {
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 14,
  },
  orbAreaCompact: { marginVertical: 8 },

  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  metaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  metaPillText: { fontSize: 12, fontWeight: "800", letterSpacing: 0.4 },

  statRow: { flexDirection: "row", gap: 10 },
  statTile: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
  },
  statIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  statValue: { fontSize: 15, fontWeight: "800", letterSpacing: -0.1 },
  statLabel: { fontSize: 10, fontWeight: "600", marginTop: 3 },
  liveRow: { flexDirection: "row", justifyContent: "center", marginTop: 12 },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { fontSize: 10, fontWeight: "800", letterSpacing: 1 },

  routeCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 22,
    borderWidth: 1,
    padding: 14,
    marginBottom: 18,
  },
  routeIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  routeKicker: { fontSize: 10, fontWeight: "700", letterSpacing: 1.2 },
  routeName: { fontSize: 14, fontWeight: "700", marginTop: 2 },
  routeMeta: { fontSize: 10, marginTop: 2 },
  routeBars: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
    height: 18,
  },
  routeBar: { width: 4, borderRadius: 2 },

  pauseCard: {
    borderRadius: 22,
    borderWidth: 1,
    marginBottom: 18,
    padding: 14,
  },
  pauseHeader: { alignItems: "center", flexDirection: "row", gap: 11 },
  pauseIcon: {
    alignItems: "center",
    borderRadius: 14,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  pauseTitle: { fontSize: 14, fontWeight: "900" },
  pauseSubtitle: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  pauseCancel: { paddingHorizontal: 6, paddingVertical: 8 },
  pauseCancelText: { fontSize: 11, fontWeight: "900" },
  pausePresets: { flexDirection: "row", gap: 7, marginTop: 13 },
  pausePreset: {
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    paddingVertical: 10,
  },
  pausePresetText: { fontSize: 11, fontWeight: "900" },

  quickRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    marginBottom: 22,
  },
  quickItem: { alignItems: "center", width: 96 },
  quickCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  quickLabel: { fontSize: 11, fontWeight: "700" },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 6,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: { fontSize: 15, fontWeight: "800", letterSpacing: -0.1 },
  sectionBody: { fontSize: 11, marginTop: 2 },
  sectionLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 4,
  },
  sectionLinkText: { fontSize: 12, fontWeight: "700" },
});
