import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  useColorScheme,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { useTabContentPadding } from "@/components/tab-content-inset";
import { useGhostMode } from "@/lib/vpn/use-ghost";
import {
  accentColor,
  FusionSpectrum,
  type AccentTheme,
} from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { useThemeContext } from "@/lib/theme-provider";
import { FEATURE_IDS, useFeatureDiscovery } from "@/lib/feature-discovery";
import {
  useVpn,
  useVpnConnectionState,
  useVpnRuntime,
} from "@/lib/vpn/VpnProvider";
import { effectiveStartupDestination } from "@/lib/vpn/startup";
import type {
  ConnectionIdleSeconds,
  ConnectionPreset,
  IpStackMode,
  VideoTransportMode,
  DnsMode,
  DnsQueryStrategy,
  FragmentPackets,
  FragmentProfile,
  NetworkProfile,
  RoutingDomainStrategy,
  SniffingMode,
  StartupDestination,
  TlsMinVersion,
  VpnMode,
  VpnSettings,
} from "@/lib/vpn/types";
import { COMMUNITY_DNS_POOL } from "@/lib/vpn/config-builder";
import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";

type SettingsGroup = "network" | "transport" | "system";

function minutesToClock(minutes: number) {
  const safe = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function clockToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59
    ? hours * 60 + minutes
    : null;
}

function SettingRow({
  icon,
  title,
  description,
  trailing,
  badge,
  last = false,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  title: string;
  description: string;
  trailing: React.ReactNode;
  badge?: string;
  last?: boolean;
}) {
  const colors = useColors();
  const scheme = useColorScheme() ?? "light";
  const accentOrder: AccentTheme[] = [
    "blue",
    "purple",
    "orange",
    "red",
    "yellow",
    "aurora",
    "fusion",
    "retro",
  ];
  const iconAccent = accentColor(
    accentOrder[(title.length + String(icon).length) % accentOrder.length],
    scheme,
  );
  return (
    <View
      style={[
        styles.row,
        !last && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={[styles.rowIcon, { backgroundColor: `${iconAccent}18` }]}>
        <MaterialIcons name={icon} size={19} color={iconAccent} />
      </View>
      <View style={styles.rowCopy}>
        <View style={styles.rowTitleLine}>
          <Text
            allowFontScaling={false}
            style={[styles.rowTitle, { color: colors.foreground }]}
          >
            {title}
          </Text>
          {badge ? (
            <View style={styles.newBadge}>
              <Text allowFontScaling={false} style={styles.newBadgeText}>
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.rowDescription, { color: colors.muted }]}
        >
          {description}
        </Text>
      </View>
      {trailing}
    </View>
  );
}

function GroupTabs({
  selected,
  onChange,
  showSystemNew = false,
}: {
  selected: SettingsGroup;
  onChange: (value: SettingsGroup) => void;
  showSystemNew?: boolean;
}) {
  const colors = useColors();
  const scheme = useColorScheme() ?? "light";
  const tabAccents: Record<SettingsGroup, AccentTheme> = {
    network: "blue",
    transport: "orange",
    system: "purple",
  };
  const tabs: {
    id: SettingsGroup;
    number: string;
    label: string;
    icon: keyof typeof MaterialIcons.glyphMap;
  }[] = [
    { id: "network", number: "1", label: "Network", icon: "public" },
    { id: "transport", number: "2", label: "Transport", icon: "speed" },
    { id: "system", number: "3", label: "System", icon: "shield" },
  ];
  return (
    <View
      style={[
        styles.groupTabs,
        {
          backgroundColor: `${colors.primary}08`,
          borderColor: `${colors.primary}24`,
        },
      ]}
    >
      {tabs.map((tab) => {
        const accent = accentColor(tabAccents[tab.id], scheme);
        const active = selected === tab.id;
        return (
          <Pressable
            key={tab.id}
            onPress={() => onChange(tab.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.groupTab,
              {
                borderColor: active ? accent : "transparent",
                backgroundColor: active ? accent : "transparent",
              },
              pressed && styles.pressed,
            ]}
          >
            <View
              style={[
                styles.groupTabIcon,
                { backgroundColor: active ? "#FFFFFF24" : `${accent}12` },
              ]}
            >
              <MaterialIcons
                name={tab.icon}
                size={17}
                color={active ? "#fff" : accent}
              />
            </View>
            <Text
              allowFontScaling={false}
              style={[
                styles.groupTabNumber,
                { color: active ? "#FFFFFFB8" : colors.muted },
              ]}
            >
              {tab.number}
            </Text>
            <Text
              allowFontScaling={false}
              style={[
                styles.groupTabText,
                { color: active ? "#fff" : colors.foreground },
              ]}
            >
              {tab.label}
            </Text>
            {tab.id === "system" && showSystemNew ? (
              <View style={styles.tabNewBadge}>
                <Text allowFontScaling={false} style={styles.tabNewBadgeText}>
                  NEW
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function GroupHeader({ group }: { group: SettingsGroup }) {
  const colors = useColors();
  const meta: Record<
    SettingsGroup,
    {
      number: string;
      title: string;
      subtitle: string;
      icon: keyof typeof MaterialIcons.glyphMap;
    }
  > = {
    network: {
      number: "1",
      title: "Network & Routing",
      subtitle: "DNS, IP stacks, leak protection and device traffic rules",
      icon: "public",
    },
    transport: {
      number: "2",
      title: "Transport & Performance",
      subtitle: "TLS, video, UDP, MTU, Mux and anti-lag behavior",
      icon: "speed",
    },
    system: {
      number: "3",
      title: "System & Recovery",
      subtitle: "VPN mode, automation, security, presets and app information",
      icon: "shield",
    },
  };
  const item = meta[group];
  const scheme = useColorScheme() ?? "light";
  const groupAccent = accentColor(
    group === "network" ? "blue" : group === "transport" ? "orange" : "purple",
    scheme,
  );
  return (
    <View
      style={[
        styles.groupHeader,
        {
          backgroundColor: `${groupAccent}0A`,
          borderColor: `${groupAccent}28`,
        },
      ]}
    >
      <View
        style={[
          styles.groupHeaderIcon,
          { backgroundColor: `${groupAccent}18` },
        ]}
      >
        <MaterialIcons name={item.icon} size={21} color={groupAccent} />
      </View>
      <View style={styles.rowCopy}>
        <View style={styles.groupHeaderTopline}>
          <Text
            allowFontScaling={false}
            style={[styles.groupHeaderKicker, { color: groupAccent }]}
          >
            GROUP {item.number} / 3
          </Text>
          <View
            style={[
              styles.groupHeaderRule,
              { backgroundColor: `${groupAccent}35` },
            ]}
          />
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.groupHeaderTitle, { color: colors.foreground }]}
        >
          {item.title}
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.groupHeaderSubtitle, { color: colors.muted }]}
        >
          {item.subtitle}
        </Text>
      </View>
    </View>
  );
}

function CollapsibleSection({
  number,
  title,
  icon,
  children,
  initialOpen = false,
}: {
  number: string;
  title: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  children: React.ReactNode;
  initialOpen?: boolean;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(initialOpen);
  return (
    <View
      style={[
        styles.innerSection,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          shadowColor: colors.primary,
        },
      ]}
    >
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          styles.innerSectionHeader,
          pressed && styles.pressed,
        ]}
      >
        <View
          style={[
            styles.innerSectionIcon,
            { backgroundColor: `${colors.primary}14` },
          ]}
        >
          <MaterialIcons name={icon} size={18} color={colors.primary} />
        </View>
        <View style={styles.innerSectionTitleLine}>
          <View
            style={[
              styles.innerSectionNumberBadge,
              {
                backgroundColor: `${colors.primary}16`,
                borderColor: `${colors.primary}35`,
              },
            ]}
          >
            <Text
              allowFontScaling={false}
              style={[styles.innerSectionNumber, { color: colors.primary }]}
            >
              {number}
            </Text>
          </View>
          <Text
            allowFontScaling={false}
            style={[styles.innerSectionTitle, { color: colors.foreground }]}
          >
            {title}
          </Text>
        </View>
        <MaterialIcons
          name={open ? "expand-less" : "expand-more"}
          size={23}
          color={colors.primary}
        />
      </Pressable>
      {open && <View style={styles.innerSectionBody}>{children}</View>}
    </View>
  );
}

function ChoiceStrip<T extends string | number>({
  values,
  selected,
  onChange,
  label,
  swatch,
}: {
  values: readonly T[];
  selected: T;
  onChange: (value: T) => void;
  label?: (value: T) => string;
  swatch?: (value: T) => string;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.choiceStrip,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {values.map((value) => (
        <Pressable
          key={String(value)}
          onPress={() => onChange(value)}
          style={({ pressed }) => [
            styles.choice,
            selected === value && { backgroundColor: colors.primary },
            pressed && styles.pressed,
          ]}
        >
          {swatch && (
            <View
              style={[styles.choiceSwatch, { backgroundColor: swatch(value) }]}
            />
          )}
          <Text
            allowFontScaling={false}
            style={[
              styles.choiceText,
              { color: selected === value ? "#fff" : colors.muted },
            ]}
          >
            {label
              ? label(value)
              : String(value)
                  .replace("Use", "")
                  .replace("IPIfNonMatch", "If no match")
                  .replace("IPOnDemand", "On demand") || "Auto"}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function GhostSettingsCard() {
  const colors = useColors();
  const router = useRouter();
  const ghost = useGhostMode();
  const tone =
    ghost.level === "full"
      ? colors.success
      : ghost.level === "partial"
        ? colors.warning
        : colors.primary;
  return (
    <View
      style={{
        backgroundColor: ghost.enabled ? `${tone}0F` : colors.surface,
        borderColor: ghost.enabled ? `${tone}55` : colors.border,
        borderRadius: 22,
        borderWidth: 1,
        marginTop: 14,
        padding: 16,
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: `${tone}1F`,
            borderRadius: 14,
            height: 46,
            justifyContent: "center",
            width: 46,
          }}
        >
          <MaterialIcons name="visibility-off" size={23} color={tone} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            allowFontScaling={false}
            style={{
              color: colors.foreground,
              fontSize: 13,
              fontWeight: "900",
            }}
          >
            Ghost Mode
          </Text>
          <Text
            allowFontScaling={false}
            style={{
              color: tone,
              fontSize: 11,
              fontWeight: "800",
              marginTop: 2,
            }}
          >
            {ghost.level === "full"
              ? "Full protection"
              : ghost.level === "partial"
                ? "Partial · switch to Device VPN"
                : "Off"}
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
      <Text
        allowFontScaling={false}
        style={{
          color: colors.muted,
          fontSize: 11,
          fontWeight: "500",
          lineHeight: 17,
          marginTop: 12,
        }}
      >
        Leave no trail: every app through the tunnel, encrypted DNS that never
        touches your ISP, Kill Switch, and IPv6 and bypass leaks blocked. Your
        saved settings are not changed, so turning it off restores them.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/privacy" as never)}
        style={({ pressed }) => [
          {
            alignItems: "center",
            borderColor: colors.border,
            borderRadius: 14,
            borderWidth: 1,
            flexDirection: "row",
            gap: 8,
            marginTop: 12,
            paddingHorizontal: 14,
            paddingVertical: 11,
          },
          pressed && { opacity: 0.75 },
        ]}
      >
        <MaterialIcons name="fact-check" size={17} color={colors.primary} />
        <Text
          allowFontScaling={false}
          style={{
            color: colors.primary,
            flex: 1,
            fontSize: 11,
            fontWeight: "800",
          }}
        >
          Privacy check & details
        </Text>
        <MaterialIcons name="chevron-right" size={18} color={colors.primary} />
      </Pressable>
    </View>
  );
}

function ConnectionHealthSection({
  autoConnectionRecovery,
}: {
  autoConnectionRecovery: boolean;
}) {
  const colors = useColors();
  const { status } = useVpnRuntime();
  const router = useRouter();
  function formatRate(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1024 ** 5) return "—";
    return value > 1024 * 1024
      ? `${(value / (1024 * 1024)).toFixed(1)} MB/s`
      : value > 1024
        ? `${(value / 1024).toFixed(0)} KB/s`
        : `${Math.round(value)} B/s`;
  }

  const healthState =
    status.state === "connected"
      ? "Healthy tunnel"
      : status.state === "connecting"
        ? "Establishing tunnel"
        : status.state === "error"
          ? "Needs attention"
          : "Ready to connect";
  const healthColor =
    status.state === "connected"
      ? colors.success
      : status.state === "error"
        ? colors.error
        : colors.primary;
  return (
    <>
      <CollapsibleSection
        number="1"
        title="Connection Health Center"
        icon="monitor-heart"
      >
        <View
          style={[
            styles.healthCenter,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.healthCenterTop}>
            <View
              style={[
                styles.healthCenterIcon,
                { backgroundColor: `${healthColor}18` },
              ]}
            >
              <MaterialIcons
                name={
                  status.state === "connected"
                    ? "verified"
                    : status.state === "error"
                      ? "error-outline"
                      : "monitor-heart"
                }
                size={22}
                color={healthColor}
              />
            </View>
            <View style={styles.healthCenterCopy}>
              <Text
                allowFontScaling={false}
                style={[styles.healthCenterTitle, { color: colors.foreground }]}
              >
                Live tunnel intelligence
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.healthCenterSubtitle, { color: healthColor }]}
              >
                {healthState}
                {status.profileName ? ` · ${status.profileName}` : ""}
              </Text>
            </View>
            <View
              style={[styles.healthDot, { backgroundColor: healthColor }]}
            />
          </View>
          <View style={styles.healthMetrics}>
            <View
              style={[
                styles.healthMetric,
                { backgroundColor: `${colors.primary}09` },
              ]}
            >
              <Text
                allowFontScaling={false}
                style={[styles.healthMetricValue, { color: colors.foreground }]}
              >
                {formatRate(status.downloadRate)}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.healthMetricLabel, { color: colors.muted }]}
              >
                Download
              </Text>
            </View>
            <View
              style={[
                styles.healthMetric,
                { backgroundColor: `${colors.primary}09` },
              ]}
            >
              <Text
                allowFontScaling={false}
                style={[styles.healthMetricValue, { color: colors.foreground }]}
              >
                {formatRate(status.uploadRate)}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.healthMetricLabel, { color: colors.muted }]}
              >
                Upload
              </Text>
            </View>
            <View
              style={[
                styles.healthMetric,
                { backgroundColor: `${colors.primary}09` },
              ]}
            >
              <Text
                allowFontScaling={false}
                style={[styles.healthMetricValue, { color: colors.foreground }]}
              >
                {autoConnectionRecovery ? "Auto" : "Manual"}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.healthMetricLabel, { color: colors.muted }]}
              >
                Recovery
              </Text>
            </View>
          </View>
          <View style={[styles.healthGuard, { borderTopColor: colors.border }]}>
            <MaterialIcons name="shield" size={16} color={colors.primary} />
            <Text
              allowFontScaling={false}
              style={[styles.healthGuardText, { color: colors.muted }]}
            >
              The center monitors connection health without changing your
              selected profile or restarting the tunnel.
            </Text>
          </View>
          <Pressable
            onPress={() => router.push("/(tabs)/activity" as never)}
            style={({ pressed }) => [
              styles.healthAction,
              { backgroundColor: `${colors.primary}14` },
              pressed && styles.pressed,
            ]}
          >
            <MaterialIcons name="insights" size={16} color={colors.primary} />
            <Text
              allowFontScaling={false}
              style={[styles.healthActionText, { color: colors.primary }]}
            >
              Open connection activity
            </Text>
            <MaterialIcons
              name="arrow-forward"
              size={16}
              color={colors.primary}
            />
          </Pressable>
        </View>
      </CollapsibleSection>
    </>
  );
}

export default function SettingsScreen() {
  const colors = useColors();
  const tabContentPadding = useTabContentPadding();
  const systemScheme = useColorScheme() ?? "light";
  const { setColorScheme } = useThemeContext();
  const {
    settings,
    selectedProfile,
    updateSettings,
    requestBatteryOptimizationExemption,
  } = useVpn();
  const status = useVpnConnectionState();
  const router = useRouter();
  const params = useLocalSearchParams<{ group?: string }>();
  const [group, setGroup] = useState<SettingsGroup | null>("network");
  const { isNew, markSeen } = useFeatureDiscovery();
  const adaptiveLatencyIsNew = isNew(FEATURE_IDS.adaptiveLatency);
  const reliableUpdatesIsNew = isNew(FEATURE_IDS.reliableUpdates);

  useEffect(() => {
    const requestedGroup = Array.isArray(params.group)
      ? params.group[0]
      : params.group;
    if (
      requestedGroup === "network" ||
      requestedGroup === "transport" ||
      requestedGroup === "system"
    )
      setGroup(requestedGroup);
  }, [params.group]);
  const [notice, setNotice] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [pingUrlDraft, setPingUrlDraft] = useState(settings.pingUrl);
  const [pingStatusDraft, setPingStatusDraft] = useState(
    String(settings.pingExpectedStatus),
  );
  const [mtuDraft, setMtuDraft] = useState(String(settings.mtu));
  const [scheduleOnDraft, setScheduleOnDraft] = useState(
    minutesToClock(settings.vpnScheduleOnMinutes ?? 480),
  );
  const [scheduleOffDraft, setScheduleOffDraft] = useState(
    minutesToClock(settings.vpnScheduleOffMinutes ?? 1380),
  );
  const [dnsPoolDraft, setDnsPoolDraft] = useState(
    (settings.communityDnsServers?.length
      ? settings.communityDnsServers
      : COMMUNITY_DNS_POOL
    ).join("\n"),
  );
  useEffect(() => setPingUrlDraft(settings.pingUrl), [settings.pingUrl]);
  useEffect(
    () => setPingStatusDraft(String(settings.pingExpectedStatus)),
    [settings.pingExpectedStatus],
  );
  useEffect(() => setMtuDraft(String(settings.mtu)), [settings.mtu]);
  useEffect(
    () =>
      setScheduleOnDraft(minutesToClock(settings.vpnScheduleOnMinutes ?? 480)),
    [settings.vpnScheduleOnMinutes],
  );
  useEffect(
    () =>
      setScheduleOffDraft(
        minutesToClock(settings.vpnScheduleOffMinutes ?? 1380),
      ),
    [settings.vpnScheduleOffMinutes],
  );
  useEffect(
    () =>
      setDnsPoolDraft(
        (settings.communityDnsServers?.length
          ? settings.communityDnsServers
          : COMMUNITY_DNS_POOL
        ).join("\n"),
      ),
    [settings.communityDnsServers],
  );
  const savePingUrl = () => void safeUpdate({ pingUrl: pingUrlDraft });
  const savePingStatus = () =>
    void safeUpdate({ pingExpectedStatus: Number(pingStatusDraft) });
  const saveMtu = () => {
    const value = Number(mtuDraft.trim());
    if (!Number.isInteger(value) || value < 1280 || value > 9000) {
      setNotice({
        title: "Invalid MTU",
        message:
          "Enter an integer from 1280 to 9000. For most mobile networks, 1360–1500 is the practical range.",
      });
      setMtuDraft(String(settings.mtu));
      return;
    }
    void safeUpdate({ mtu: value });
  };
  const safeUpdate = async (patch: Partial<VpnSettings>) => {
    try {
      await updateSettings(patch);
    } catch (error) {
      setNotice({
        title: "Setting not applied",
        message:
          error instanceof Error
            ? error.message
            : "Android could not apply this setting.",
      });
    }
  };
  const saveSchedule = (kind: "on" | "off", value: string) => {
    const minutes = clockToMinutes(value);
    if (minutes === null) {
      setNotice({
        title: "Invalid schedule time",
        message: "Use 24-hour format HH:MM, for example 08:30 or 23:45.",
      });
      return;
    }
    void safeUpdate(
      kind === "on"
        ? { vpnScheduleOnMinutes: minutes }
        : { vpnScheduleOffMinutes: minutes },
    );
  };
  const toggleSchedule = async (enabled: boolean) => {
    if (enabled && Platform.OS === "android") {
      const exactAllowed = await BaryoVpnNative.canScheduleExactAlarmsAsync();
      if (!exactAllowed) {
        setNotice({
          title: "Allow exact alarms",
          message:
            "Android requires the Alarms & reminders permission for reliable VPN scheduling. Allow it in the system settings, then enable the schedule again.",
        });
        await BaryoVpnNative.openScheduleExactAlarmSettingsAsync();
        return;
      }
    }
    await safeUpdate({ vpnScheduleEnabled: enabled });
  };
  const changeTheme = (theme: "system" | "light" | "dark") => {
    setColorScheme(theme === "system" ? systemScheme : theme);
    void safeUpdate({ theme, appearanceThemeVersion: 1 });
  };
  const setMode = async (mode: VpnMode) => {
    await updateSettings({ mode });
  };
  const dnsOptions = ["UseIP", "UseIPv4", "UseIPv6", "UseSystem"] as const;
  const dnsTimeoutOptions = [1000, 1500, 2500, 4000, 8000] as const;
  const parseDnsPool = () =>
    Array.from(
      new Set(
        dnsPoolDraft
          .split(/[\s,;]+/)
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    );
  const applyCommunityDnsPool = () => {
    const servers = parseDnsPool();
    const invalid = servers.filter(
      (value) =>
        !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value) ||
        value.split(".").some((part) => Number(part) > 255),
    );
    if (invalid.length || servers.length < 2 || servers.length > 32) {
      setNotice({
        title: "Invalid DNS pool",
        message:
          "Enter 2–32 valid IPv4 addresses, one per line or separated by commas. Remove invalid or duplicate entries before saving.",
      });
      return;
    }
    void safeUpdate({
      dnsMode: "custom",
      dnsResolverPool: "community",
      communityDnsServers: servers,
      dnsServer: servers[0],
      backupDnsServer: servers[1],
    });
  };
  const clearCommunityDnsPool = () =>
    void safeUpdate({ dnsResolverPool: "none" });
  const toggleCommunityDnsPool = (enabled: boolean) =>
    void safeUpdate({
      dnsResolverPool: enabled ? "community" : "none",
      ...(enabled
        ? {
            dnsMode: "custom",
            dnsServer: parseDnsPool()[0] || COMMUNITY_DNS_POOL[0],
            backupDnsServer: parseDnsPool()[1] || COMMUNITY_DNS_POOL[1],
          }
        : {}),
    });
  const resetCommunityDnsPool = () => {
    setDnsPoolDraft(COMMUNITY_DNS_POOL.join("\n"));
    void safeUpdate({ communityDnsServers: [...COMMUNITY_DNS_POOL] });
  };
  const testCommunityDnsPool = async () => {
    const servers = parseDnsPool();
    if (servers.length < 1) {
      setNotice({
        title: "No DNS servers",
        message: "Add at least one IPv4 resolver before testing.",
      });
      return;
    }
    try {
      const raw = await BaryoVpnNative.testDnsResolversAsync(
        JSON.stringify(servers),
        2500,
      );
      const results = JSON.parse(raw) as {
        server: string;
        success: boolean;
        latencyMs?: number;
        error?: string;
      }[];
      const working = results.filter((item) => item.success);
      setNotice({
        title: "DNS test complete",
        message: `${working.length}/${results.length} resolver(s) answered a real DNS query for example.com. ${
          working
            .slice(0, 5)
            .map((item) => `${item.server} · ${item.latencyMs ?? 0}ms`)
            .join("\n") || "No resolver answered within the timeout."
        }`,
      });
    } catch (error) {
      setNotice({
        title: "DNS test unavailable",
        message:
          error instanceof Error
            ? error.message
            : "The Android DNS test could not run.",
      });
    }
  };
  const domainOptions = ["AsIs", "IPIfNonMatch", "IPOnDemand"] as const;
  const setNetworkProfile = async (networkProfile: NetworkProfile) => {
    await updateSettings({ networkProfile });
  };
  const toggleAndroidBypass = (enabled: boolean) => {
    if (!enabled) {
      void safeUpdate({ allowBypass: false });
      return;
    }
    if (settings.killSwitch) {
      setNotice({
        title: "Bypass unavailable with Kill Switch",
        message:
          "Disable Kill Switch first. Android cannot allow bypass traffic while Kill Switch is protecting the tunnel.",
      });
      return;
    }
    const message = settings.killSwitch
      ? "This lets selected Android apps and system components route outside the VPN. Android Kill Switch may override or conflict with this behavior. Continue only if you intentionally want bypass traffic."
      : "Apps that explicitly request Android VPN bypass can route outside the tunnel. Their traffic will not use Xray, DNS protection, or the VPN IP. The change applies on the next connection.";
    Alert.alert("Enable Android bypass?", message, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Enable bypass",
        style: "destructive",
        onPress: () =>
          void safeUpdate({ allowBypass: true, strictLeakProtection: false }),
      },
    ]);
  };
  const toggleWebRtcPrivacyGuard = (enabled: boolean) => {
    if (!enabled) {
      void safeUpdate({ webrtcPrivacyGuard: false });
      return;
    }
    if (settings.mode !== "vpn") {
      setNotice({
        title: "Device VPN mode required",
        message:
          "WebRTC Privacy Guard needs Device VPN mode. Local Proxy mode cannot guarantee protection for browser WebRTC traffic.",
      });
      return;
    }
    const reconnect =
      status.state === "connected" || status.state === "connecting"
        ? " Reconnect once to apply the guard to the running tunnel."
        : "";
    Alert.alert(
      "Enable WebRTC Privacy Guard?",
      "Baryo will force full-device VPN routing, block Android bypass and IPv6 escapes, enable the Kill Switch, and drop common UDP STUN/TURN probes. Voice and video calls may be affected." +
        reconnect,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Enable guard",
          onPress: () => void safeUpdate({ webrtcPrivacyGuard: true }),
        },
      ],
    );
  };
  const toggleIranMode = async (enabled: boolean) => {
    const iranKeys = [
      "accessStrategy",
      "networkProfile",
      "mtu",
      "dnsMode",
      "dnsQueryStrategy",
      "ipStackMode",
      "quicMode",
      "videoTransportMode",
      "enableUdp",
      "enableMux",
      "fakeDnsAutoRestore",
      "blockIpv6Leaks",
      "autoOptimize",
      "autoTuneNetwork",
      "autoTunEnabled",
      "autoReconnect",
      "autoNetworkSwitching",
      "autoConnectionRecovery",
      "autoDnsRecovery",
    ] as const;
    if (!enabled) {
      const backup = settings.iranNetworkAssistBackup;
      await updateSettings({
        ...(backup as Partial<VpnSettings> | undefined),
        iranNetworkAssist: false,
        iranNetworkAssistBackup: undefined,
      });
      return;
    }
    const backup = Object.fromEntries(
      iranKeys.map((key) => [key, settings[key]]),
    );
    await updateSettings({
      iranNetworkAssist: true,
      iranNetworkAssistBackup: backup,
      accessStrategy: "adaptive",
      networkProfile: "compatibility",
      mtu: 1400,
      dnsMode: "system",
      dnsQueryStrategy: "UseSystem",
      ipStackMode: "ipv4",
      quicMode: "force-tcp",
      videoTransportMode: "tcp",
      enableUdp: true,
      enableMux: false,
      fakeDnsAutoRestore: true,
      blockIpv6Leaks: true,
      autoOptimize: true,
      autoTuneNetwork: true,
      autoTunEnabled: true,
      autoReconnect: true,
      autoNetworkSwitching: true,
      autoConnectionRecovery: true,
      autoDnsRecovery: true,
    });
  };

  const applyPreset = async (preset: ConnectionPreset) => {
    const patch =
      preset === "compatibility"
        ? {
            networkProfile: "compatibility" as const,
            mtu: 1400,
            dnsQueryStrategy: "UseSystem" as const,
            ipStackMode: "auto" as const,
            quicMode: "force-tcp" as const,
            videoTransportMode: "tcp" as const,
            enableUdp: true,
            enableMux: false,
            fakeDnsAutoRestore: true,
            blockIpv6Leaks: true,
            fragmentPackets: "off" as const,
            autoOptimize: true,
            autoTuneNetwork: true,
            autoTunEnabled: true,
            autoReconnect: true,
          }
        : preset === "balanced"
          ? {
              networkProfile: "compatibility" as const,
              mtu: 1420,
              dnsQueryStrategy: "UseSystem" as const,
              ipStackMode: "auto" as const,
              quicMode: "auto" as const,
              videoTransportMode: "auto" as const,
              enableUdp: true,
              enableMux: true,
              muxConcurrency: 4,
              fakeDnsAutoRestore: true,
              blockIpv6Leaks: true,
              fragmentPackets: "off" as const,
              autoOptimize: true,
              autoTuneNetwork: true,
              autoTunEnabled: true,
              autoReconnect: true,
            }
          : {
              networkProfile: "full" as const,
              mtu: 1460,
              dnsQueryStrategy: "UseIP" as const,
              ipStackMode: "dual" as const,
              quicMode: "auto" as const,
              videoTransportMode: "both" as const,
              enableUdp: true,
              enableMux: true,
              muxConcurrency: 8,
              fakeDnsAutoRestore: true,
              blockIpv6Leaks: true,
              fragmentPackets: "off" as const,
              autoOptimize: true,
              autoTuneNetwork: true,
              autoTunEnabled: true,
              autoReconnect: true,
            };
    await updateSettings({ ...patch, connectionPreset: preset });
  };
  const connectionHealth = (
    <ConnectionHealthSection
      autoConnectionRecovery={settings.autoConnectionRecovery ?? false}
    />
  );
  const network = (
    <>
      <CollapsibleSection
        number="1"
        title="Iran Resilience Assist"
        icon="public"
        initialOpen
      >
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="public"
            title="Restricted-network profile"
            description="A reversible, conservative profile for unstable or filtered networks: IPv4-first, TCP-first, MTU tuning, DNS fallback and bounded recovery. It improves resilience but cannot guarantee access when the server or route itself is blocked."
            trailing={
              <Switch
                value={settings.iranNetworkAssist === true}
                onValueChange={(value) => void toggleIranMode(value)}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.iranNetworkAssist === true
                    ? colors.primary
                    : colors.surface
                }
              />
            }
            last
          />
        </View>
      </CollapsibleSection>
      <View
        style={[
          styles.securityNote,
          {
            backgroundColor: `${colors.primary}0D`,
            borderColor: `${colors.primary}28`,
          },
        ]}
      >
        <MaterialIcons name="alt-route" size={19} color={colors.primary} />
        <View style={styles.rowCopy}>
          <Text
            allowFontScaling={false}
            style={[styles.securityNoteTitle, { color: colors.foreground }]}
          >
            Built for difficult networks
          </Text>
          <Text
            allowFontScaling={false}
            style={[styles.securityNoteText, { color: colors.muted }]}
          >
            Uses IPv4-first routing, TCP-first media transport, conservative
            MTU, automatic network-change handling and bounded recovery. Add two
            or more working servers to the fallback chain for the best chance of
            recovery when one route is filtered.
          </Text>
          <Pressable
            disabled={!selectedProfile}
            onPress={() =>
              selectedProfile &&
              router.push({
                pathname: "/fallback-editor" as never,
                params: { id: selectedProfile.id },
              } as never)
            }
            style={({ pressed }) => [
              styles.healthAction,
              { backgroundColor: `${colors.primary}16` },
              !selectedProfile && { opacity: 0.45 },
              pressed && styles.pressed,
            ]}
          >
            <MaterialIcons
              name="account-tree"
              size={16}
              color={colors.primary}
            />
            <Text
              allowFontScaling={false}
              style={[styles.healthActionText, { color: colors.primary }]}
            >
              Configure fallback servers
            </Text>
            <MaterialIcons
              name="arrow-forward"
              size={16}
              color={colors.primary}
            />
          </Pressable>
        </View>
      </View>
      <CollapsibleSection
        number="2"
        title="HTTP reachability check"
        icon="http"
      >
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          The profile Test uses this real URL after Xray validation. The
          measured result is accepted only when the HTTP response matches the
          expected status code.
        </Text>
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.dnsRow}>
            <View
              style={[
                styles.rowIcon,
                { backgroundColor: `${colors.primary}14` },
              ]}
            >
              <MaterialIcons name="public" size={19} color={colors.primary} />
            </View>
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[styles.rowTitle, { color: colors.foreground }]}
              >
                Ping URL
              </Text>
              <TextInput
                value={pingUrlDraft}
                onChangeText={setPingUrlDraft}
                onBlur={savePingUrl}
                onSubmitEditing={savePingUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="done"
                placeholder="https://www.google.com/gen_204"
                placeholderTextColor={colors.muted}
                style={[
                  styles.dnsInput,
                  {
                    color: colors.foreground,
                    backgroundColor: `${colors.primary}0D`,
                    borderColor: colors.border,
                  },
                ]}
              />
              <Text
                allowFontScaling={false}
                style={[styles.inputLabel, { color: colors.muted }]}
              >
                Expected return code
              </Text>
              <TextInput
                value={pingStatusDraft}
                onChangeText={(value) =>
                  setPingStatusDraft(value.replace(/[^0-9]/g, "").slice(0, 3))
                }
                onBlur={savePingStatus}
                onSubmitEditing={savePingStatus}
                keyboardType="number-pad"
                returnKeyType="done"
                placeholder="204"
                placeholderTextColor={colors.muted}
                style={[
                  styles.dnsInput,
                  {
                    color: colors.foreground,
                    backgroundColor: `${colors.primary}0D`,
                    borderColor: colors.border,
                    maxWidth: 110,
                  },
                ]}
              />
              <Text
                allowFontScaling={false}
                style={[styles.rowDescription, { color: colors.muted }]}
              >
                Default: Google gen_204 and HTTP 204. Changes are saved locally
                and apply to the next Test.
              </Text>
            </View>
          </View>
        </View>
      </CollapsibleSection>
      <CollapsibleSection number="3" title="DNS & IP behavior" icon="dns">
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          System is often the safest choice on mobile networks because Xray
          adapts DNS answers to Android’s active gateways.
        </Text>
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={[styles.dnsRow, { borderBottomColor: colors.border }]}>
            <View
              style={[
                styles.rowIcon,
                { backgroundColor: `${colors.primary}14` },
              ]}
            >
              <MaterialIcons name="dns" size={19} color={colors.primary} />
            </View>
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[styles.rowTitle, { color: colors.foreground }]}
              >
                Resolvers
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.rowDescription, { color: colors.muted }]}
              >
                Used by Android TUN and Xray; the queries follow the selected
                proxy.
              </Text>
              <TextInput
                value={settings.dnsServer}
                onChangeText={(value) =>
                  void updateSettings({ dnsServer: value.trim() || "1.1.1.1" })
                }
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                placeholder="1.1.1.1"
                placeholderTextColor={colors.muted}
                style={[
                  styles.dnsInput,
                  {
                    color: colors.foreground,
                    backgroundColor: `${colors.primary}0D`,
                    borderColor: colors.border,
                  },
                ]}
              />
              <Text
                allowFontScaling={false}
                style={[styles.inputLabel, { color: colors.muted }]}
              >
                Fallback resolver
              </Text>
              <TextInput
                value={settings.backupDnsServer}
                onChangeText={(value) =>
                  void updateSettings({
                    backupDnsServer: value.trim() || "8.8.8.8",
                  })
                }
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                placeholder="8.8.8.8"
                placeholderTextColor={colors.muted}
                style={[
                  styles.dnsInput,
                  {
                    color: colors.foreground,
                    backgroundColor: `${colors.primary}0D`,
                    borderColor: colors.border,
                  },
                ]}
              />
            </View>
          </View>
          <View
            style={[
              styles.dnsTimeoutCard,
              {
                backgroundColor: `${colors.primary}08`,
                borderColor: `${colors.primary}28`,
              },
            ]}
          >
            <View style={styles.dnsTimeoutHeader}>
              <View
                style={[
                  styles.dnsTimeoutIcon,
                  { backgroundColor: `${colors.primary}18` },
                ]}
              >
                <MaterialIcons name="timer" size={19} color={colors.primary} />
              </View>
              <View style={styles.rowCopy}>
                <Text
                  allowFontScaling={false}
                  style={[styles.dnsTimeoutTitle, { color: colors.foreground }]}
                >
                  Resolver timeout
                </Text>
                <Text
                  allowFontScaling={false}
                  style={[styles.dnsTimeoutSubtitle, { color: colors.muted }]}
                >
                  How long each DNS resolver may wait before fallback.
                </Text>
              </View>
              <View
                style={[
                  styles.dnsTimeoutBadge,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text
                  allowFontScaling={false}
                  style={styles.dnsTimeoutBadgeText}
                >
                  {(settings.dnsTimeoutMs ?? 2500) / 1000}s
                </Text>
              </View>
            </View>
            <View style={styles.dnsTimeoutOptions}>
              {dnsTimeoutOptions.map((value) => {
                const active = (settings.dnsTimeoutMs ?? 2500) === value;
                return (
                  <Pressable
                    key={value}
                    onPress={() => void updateSettings({ dnsTimeoutMs: value })}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.dnsTimeoutOption,
                      {
                        backgroundColor: active
                          ? colors.primary
                          : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.dnsTimeoutOptionValue,
                        { color: active ? "#fff" : colors.foreground },
                      ]}
                    >
                      {value / 1000}s
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.dnsTimeoutOptionLabel,
                        { color: active ? "#FFFFFFCC" : colors.muted },
                      ]}
                    >
                      {value === 2500
                        ? "Balanced"
                        : value < 2500
                          ? "Fast"
                          : "Stable"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text
              allowFontScaling={false}
              style={[styles.dnsTimeoutFootnote, { color: colors.muted }]}
            >
              Default: 2.5s · Lower values fail over faster; higher values help
              slow mobile networks.
            </Text>
          </View>
          <View
            style={[
              styles.dnsProtectionSummary,
              {
                backgroundColor: `${colors.primary}0D`,
                borderColor: `${colors.primary}28`,
              },
            ]}
          >
            <MaterialIcons
              name="verified-user"
              size={17}
              color={colors.primary}
            />
            <Text
              allowFontScaling={false}
              style={[styles.dnsProtectionText, { color: colors.muted }]}
            >
              Protected path: encrypted resolver + fallback · cache + stale
              answers · parallel queries · DNS routed through the VPN · IPv6
              leak block {settings.blockIpv6Leaks ? "ON" : "OFF"}.
            </Text>
          </View>
          <SettingRow
            icon="cached"
            title="Smart DNS cache"
            description="Keeps optimistic cached answers briefly and refreshes them in the background."
            trailing={
              <Switch
                value={settings.enableDnsCache}
                onValueChange={(value) =>
                  void updateSettings({ enableDnsCache: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.enableDnsCache ? colors.primary : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="bolt"
            title="Parallel DNS"
            description="Races equivalent resolvers and uses the first valid answer; may use slightly more DNS traffic."
            trailing={
              <Switch
                value={settings.parallelDnsQueries}
                onValueChange={(value) =>
                  void updateSettings({ parallelDnsQueries: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.parallelDnsQueries ? colors.primary : colors.surface
                }
              />
            }
            last
          />
        </View>
        <View
          style={[
            styles.communityDnsCard,
            {
              backgroundColor: `${colors.primary}08`,
              borderColor: `${colors.primary}28`,
            },
          ]}
        >
          <View style={styles.dnsTimeoutHeader}>
            <View
              style={[
                styles.dnsTimeoutIcon,
                { backgroundColor: `${colors.primary}18` },
              ]}
            >
              <MaterialIcons
                name="auto-awesome"
                size={19}
                color={colors.primary}
              />
            </View>
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[styles.dnsTimeoutTitle, { color: colors.foreground }]}
              >
                Community resolver pool
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.dnsTimeoutSubtitle, { color: colors.muted }]}
              >
                Uses the supplied 14 IPv4 resolvers through Xray DNS. It may
                improve lookup reachability on some networks, but it cannot
                guarantee access to Gemini, Aether or any AI service.
              </Text>
            </View>
          </View>
          <View style={styles.communityDnsStatusRow}>
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[
                  styles.communityDnsStatus,
                  {
                    color:
                      settings.dnsResolverPool === "community"
                        ? colors.success
                        : colors.muted,
                  },
                ]}
              >
                {settings.dnsResolverPool === "community"
                  ? "Active — used by Xray DNS"
                  : "Inactive — not used by Xray"}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.communityDnsStatusHint, { color: colors.muted }]}
              >
                {settings.dnsResolverPool === "community"
                  ? "The saved resolver list applies after the next connection."
                  : "Your saved list is kept, but this pool has no effect."}
              </Text>
            </View>
            <Switch
              value={settings.dnsResolverPool === "community"}
              onValueChange={toggleCommunityDnsPool}
              trackColor={{ false: colors.border, true: `${colors.primary}80` }}
              thumbColor={
                settings.dnsResolverPool === "community"
                  ? colors.primary
                  : colors.surface
              }
            />
          </View>
          <TextInput
            value={dnsPoolDraft}
            onChangeText={setDnsPoolDraft}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="numbers-and-punctuation"
            placeholder="One IPv4 address per line"
            placeholderTextColor={colors.muted}
            style={[
              styles.communityDnsInput,
              {
                color: colors.foreground,
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          />
          <View style={styles.communityDnsActions}>
            <Pressable
              onPress={applyCommunityDnsPool}
              style={({ pressed }) => [
                styles.communityDnsButton,
                {
                  backgroundColor:
                    settings.dnsResolverPool === "community"
                      ? colors.primary
                      : colors.surface,
                  borderColor:
                    settings.dnsResolverPool === "community"
                      ? colors.primary
                      : colors.border,
                },
                pressed && styles.pressed,
              ]}
            >
              <MaterialIcons
                name="save"
                size={15}
                color={
                  settings.dnsResolverPool === "community"
                    ? "#fff"
                    : colors.primary
                }
              />
              <Text
                allowFontScaling={false}
                style={[
                  styles.communityDnsButtonText,
                  {
                    color:
                      settings.dnsResolverPool === "community"
                        ? "#fff"
                        : colors.foreground,
                  },
                ]}
              >
                Save pool
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void testCommunityDnsPool()}
              style={({ pressed }) => [
                styles.communityDnsButton,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && styles.pressed,
              ]}
            >
              <MaterialIcons
                name="network-check"
                size={15}
                color={colors.primary}
              />
              <Text
                allowFontScaling={false}
                style={[
                  styles.communityDnsButtonText,
                  { color: colors.foreground },
                ]}
              >
                Test live
              </Text>
            </Pressable>
            <Pressable
              onPress={resetCommunityDnsPool}
              style={({ pressed }) => [
                styles.communityDnsButton,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && styles.pressed,
              ]}
            >
              <Text
                allowFontScaling={false}
                style={[
                  styles.communityDnsButtonText,
                  { color: colors.foreground },
                ]}
              >
                Reset
              </Text>
            </Pressable>
            {settings.dnsResolverPool === "community" && (
              <Pressable
                onPress={clearCommunityDnsPool}
                style={({ pressed }) => [
                  styles.communityDnsButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.communityDnsButtonText,
                    { color: colors.foreground },
                  ]}
                >
                  Disable
                </Text>
              </Pressable>
            )}
          </View>
          <Text
            allowFontScaling={false}
            style={[styles.dnsTimeoutFootnote, { color: colors.muted }]}
          >
            Edit, remove or add IPv4 resolvers freely. “Test live” sends a real
            DNS query to each address; it does not test Gemini, Aether or AI
            access.
          </Text>
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          Resolver profiles
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Apply a known-good encrypted resolver setup, then fine-tune its mode
          and query strategy below.
        </Text>
        <View style={styles.choiceStrip}>
          {(
            [
              ["cloudflare", "Cloudflare"],
              ["google", "Google"],
              ["quad9", "Quad9"],
              ["adguard", "AdGuard"],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() =>
                void updateSettings(
                  key === "cloudflare"
                    ? {
                        dnsMode: "doh",
                        dohUrl: "https://cloudflare-dns.com/dns-query",
                        dnsServer: "1.1.1.1",
                        backupDnsServer: "1.0.0.1",
                      }
                    : key === "google"
                      ? {
                          dnsMode: "doh",
                          dohUrl: "https://dns.google/dns-query",
                          dnsServer: "8.8.8.8",
                          backupDnsServer: "8.8.4.4",
                        }
                      : key === "quad9"
                        ? {
                            dnsMode: "dot",
                            dotHost: "dns.quad9.net",
                            dotPort: 853,
                            dnsServer: "9.9.9.9",
                            backupDnsServer: "149.112.112.112",
                          }
                        : {
                            dnsMode: "doh",
                            dohUrl: "https://dns.adguard-dns.com/dns-query",
                            dnsServer: "94.140.14.14",
                            backupDnsServer: "94.140.15.15",
                          },
                )
              }
              style={({ pressed }) => [
                styles.choice,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  flexGrow: 1,
                },
                pressed && styles.pressed,
              ]}
            >
              <MaterialIcons name="bolt" size={15} color={colors.primary} />
              <Text
                allowFontScaling={false}
                style={[styles.choiceText, { color: colors.foreground }]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          DNS resolver mode
        </Text>
        <ChoiceStrip<DnsMode>
          values={["custom", "doh", "dot", "system"] as const}
          selected={settings.dnsMode}
          onChange={(value) => void updateSettings({ dnsMode: value })}
          label={(value) =>
            value === "doh"
              ? "DNS over HTTPS"
              : value === "dot"
                ? "DNS over TLS"
                : value === "system"
                  ? "System"
                  : "Custom DNS"
          }
        />
        {settings.dnsMode === "doh" && (
          <TextInput
            value={settings.dohUrl}
            onChangeText={(value) => void updateSettings({ dohUrl: value })}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://cloudflare-dns.com/dns-query"
            placeholderTextColor={colors.muted}
            style={[
              styles.dnsInput,
              {
                color: colors.foreground,
                backgroundColor: `${colors.primary}0D`,
                borderColor: colors.border,
              },
            ]}
          />
        )}
        {settings.dnsMode === "dot" && (
          <View style={styles.muxRow}>
            <TextInput
              value={settings.dotHost}
              onChangeText={(value) => void updateSettings({ dotHost: value })}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="cloudflare-dns.com"
              placeholderTextColor={colors.muted}
              style={[
                styles.dnsInput,
                {
                  flex: 1,
                  color: colors.foreground,
                  backgroundColor: `${colors.primary}0D`,
                  borderColor: colors.border,
                },
              ]}
            />
            <TextInput
              value={String(settings.dotPort)}
              onChangeText={(value) =>
                void updateSettings({
                  dotPort:
                    Number(value.replace(/[^0-9]/g, "").slice(0, 5)) || 853,
                })
              }
              keyboardType="number-pad"
              style={[
                styles.dnsInput,
                {
                  color: colors.foreground,
                  backgroundColor: `${colors.primary}0D`,
                  borderColor: colors.border,
                  width: 72,
                },
              ]}
            />
          </View>
        )}
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Encrypted modes prevent plain DNS lookups from leaving the tunnel.
          System mode follows Android’s active network; Custom mode uses the
          primary and fallback addresses above.
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          IP query strategy
        </Text>
        <ChoiceStrip<DnsQueryStrategy>
          values={dnsOptions}
          selected={settings.dnsQueryStrategy}
          onChange={(value) => void updateSettings({ dnsQueryStrategy: value })}
          label={(value) =>
            value === "UseSystem" ? "System" : value.replace("Use", "")
          }
        />
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          Routing strategy
        </Text>
        <ChoiceStrip<RoutingDomainStrategy>
          values={domainOptions}
          selected={settings.domainStrategy}
          onChange={(value) => void updateSettings({ domainStrategy: value })}
        />
      </CollapsibleSection>
      <CollapsibleSection number="4" title="Network compatibility" icon="tune">
        <View
          style={[
            styles.networkProfile,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {(["compatibility", "full"] as const).map((value) => (
            <Pressable
              key={value}
              onPress={() => void setNetworkProfile(value)}
              style={({ pressed }) => [
                styles.networkOption,
                settings.networkProfile === value && {
                  backgroundColor: colors.primary,
                },
                pressed && styles.pressed,
              ]}
            >
              <MaterialIcons
                name={value === "compatibility" ? "verified-user" : "public"}
                size={19}
                color={
                  settings.networkProfile === value ? "#fff" : colors.primary
                }
              />
              <View style={styles.rowCopy}>
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.networkTitle,
                    {
                      color:
                        settings.networkProfile === value
                          ? "#fff"
                          : colors.foreground,
                    },
                  ]}
                >
                  {value === "compatibility"
                    ? "Compatibility"
                    : "Full dual-stack"}
                </Text>
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.networkDescription,
                    {
                      color:
                        settings.networkProfile === value
                          ? "#ffffffCC"
                          : colors.muted,
                    },
                  ]}
                >
                  {value === "compatibility"
                    ? "IPv4-first, capped MTU and protected IPv6 handling."
                    : "Uses your chosen IP strategy and full IPv6 routing."}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          IP stack
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Choose which address families Android captures. Auto keeps the safe
          IPv4-first behavior; Dual enables both when the server and network
          support them.
        </Text>
        <ChoiceStrip<IpStackMode>
          values={["auto", "ipv4", "ipv6", "dual"] as const}
          selected={settings.ipStackMode ?? (settings.ipv6 ? "auto" : "ipv4")}
          onChange={(value) =>
            void updateSettings({ ipStackMode: value, ipv6: value !== "ipv4" })
          }
          label={(value) =>
            value === "auto"
              ? "Auto"
              : value === "ipv4"
                ? "IPv4 only"
                : value === "ipv6"
                  ? "IPv6 only"
                  : "IPv4 + IPv6"
          }
        />
        <View
          style={[
            styles.group,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              marginTop: 10,
            },
          ]}
        >
          <SettingRow
            icon="language"
            title="IPv6 traffic"
            description={
              settings.ipStackMode === "ipv4" || settings.ipv6 === false
                ? "Disabled and blocked to prevent IPv6 leaks."
                : "Captured in the TUN and routed according to the selected IP stack."
            }
            trailing={
              <Switch
                value={settings.ipStackMode !== "ipv4" && settings.ipv6}
                onValueChange={(value) =>
                  void updateSettings({
                    ipv6: value,
                    ipStackMode: value ? "auto" : "ipv4",
                  })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={settings.ipv6 ? colors.primary : colors.surface}
              />
            }
          />
          <SettingRow
            icon="public"
            title="IPv4 traffic"
            description={
              settings.ipStackMode === "ipv6"
                ? "Disabled; use IPv6-only only on a verified IPv6 network."
                : "Captured and routed through the tunnel."
            }
            trailing={
              <Switch
                value={settings.ipStackMode !== "ipv6"}
                onValueChange={(value) =>
                  void updateSettings({ ipStackMode: value ? "auto" : "ipv6" })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.ipStackMode !== "ipv6"
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="gpp-bad"
            title="Prevent IPv6 leaks"
            description="Adds an explicit IPv6 block rule when IPv6 cannot be routed safely."
            trailing={
              <Switch
                value={settings.blockIpv6Leaks}
                onValueChange={(value) =>
                  void updateSettings({ blockIpv6Leaks: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.blockIpv6Leaks ? colors.primary : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="lan"
            title="Local network direct"
            description="Sends private LAN ranges directly so routers, printers and casting stay reachable. Enabling it turns off strict leak protection for these routes."
            trailing={
              <Switch
                value={settings.bypassPrivateNetworks}
                onValueChange={(value) =>
                  void updateSettings({
                    bypassPrivateNetworks: value,
                    ...(value ? { strictLeakProtection: false } : {}),
                  })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.bypassPrivateNetworks
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="travel-explore"
            title="Traffic sniffing"
            description="Reads HTTP/TLS/QUIC metadata for routing; it does not decrypt content."
            trailing={
              <Switch
                value={settings.enableSniffing}
                onValueChange={(value) =>
                  void updateSettings({ enableSniffing: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.enableSniffing ? colors.primary : colors.surface
                }
              />
            }
          />
          {settings.enableSniffing && (
            <>
              <Text
                allowFontScaling={false}
                style={[
                  styles.choiceLabel,
                  styles.insetChoiceLabel,
                  { color: colors.foreground },
                ]}
              >
                Sniffing mode
              </Text>
              <View style={styles.insetControl}>
                <ChoiceStrip<SniffingMode>
                  values={["route-only", "full", "off"] as const}
                  selected={settings.sniffingMode}
                  onChange={(value) =>
                    void updateSettings({ sniffingMode: value })
                  }
                  label={(value) =>
                    value === "route-only"
                      ? "Route only"
                      : value === "full"
                        ? "Full"
                        : "Off"
                  }
                />
              </View>
            </>
          )}
          <SettingRow
            icon="travel-explore"
            title="FakeDNS"
            description="Maps domains to a controlled fake-IP pool; use only with sniffing fakedns restoration."
            trailing={
              <Switch
                value={settings.enableFakeDns}
                onValueChange={(value) => {
                  if (value)
                    Alert.alert(
                      "Enable FakeDNS?",
                      "FakeDNS can leave temporary local DNS cache entries after disconnect. Enable only when needed.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Enable",
                          onPress: () =>
                            void updateSettings({ enableFakeDns: true }),
                        },
                      ],
                    );
                  else void updateSettings({ enableFakeDns: false });
                }}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.enableFakeDns ? colors.primary : colors.surface
                }
              />
            }
          />
          {settings.enableFakeDns && (
            <SettingRow
              icon="alt-route"
              title="Automatic FakeDNS restore"
              description="Keeps fake IPv4/IPv6 answers inside Xray and restores the original domain through the proxy."
              trailing={
                <Switch
                  value={settings.fakeDnsAutoRestore ?? true}
                  onValueChange={(value) =>
                    void updateSettings({ fakeDnsAutoRestore: value })
                  }
                  trackColor={{
                    false: colors.border,
                    true: `${colors.primary}80`,
                  }}
                  thumbColor={
                    (settings.fakeDnsAutoRestore ?? true)
                      ? colors.primary
                      : colors.surface
                  }
                />
              }
            />
          )}
          {settings.enableFakeDns && (
            <>
              <Text
                allowFontScaling={false}
                style={[styles.choiceLabel, { color: colors.foreground }]}
              >
                FakeDNS pool size
              </Text>
              <ChoiceStrip<8192 | 16384 | 32768>
                values={[8192, 16384, 32768] as const}
                selected={settings.fakeDnsPoolSize}
                onChange={(value) =>
                  void updateSettings({ fakeDnsPoolSize: value })
                }
                label={(value) => `${value / 1024}K entries`}
              />
            </>
          )}
          <View style={{ height: 13 }} />
        </View>
      </CollapsibleSection>
    </>
  );

  const tlsGuidance = (
    <>
      <CollapsibleSection
        number="1"
        title="TLS posture"
        icon="verified-user"
        initialOpen
      >
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.securityNote}>
            <MaterialIcons
              name={settings.validateCertificates ? "verified-user" : "warning"}
              size={20}
              color={
                settings.validateCertificates ? colors.success : colors.error
              }
            />
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[
                  styles.securityNoteTitle,
                  {
                    color: settings.validateCertificates
                      ? colors.success
                      : colors.error,
                  },
                ]}
              >
                {settings.validateCertificates
                  ? "Strict certificate security"
                  : "Certificate validation is disabled"}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.securityNoteText, { color: colors.muted }]}
              >
                {settings.validateCertificates
                  ? "Invalid, expired or untrusted certificates are rejected. TLS 1.3 is preferred when the server supports it."
                  : "Only use this for a server you control or a known legacy endpoint. It weakens protection against interception."}
              </Text>
            </View>
          </View>
          <Text
            allowFontScaling={false}
            style={[
              styles.choiceLabel,
              styles.insetChoiceLabel,
              { color: colors.foreground },
            ]}
          >
            TLS profile
          </Text>
          <View style={styles.insetControl}>
            <ChoiceStrip<"strict" | "compatibility">
              values={["strict", "compatibility"] as const}
              selected={
                settings.validateCertificates &&
                settings.tlsMinVersion === "1.3"
                  ? "strict"
                  : "compatibility"
              }
              onChange={(value) =>
                void safeUpdate(
                  value === "strict"
                    ? { validateCertificates: true, tlsMinVersion: "1.3" }
                    : { validateCertificates: true, tlsMinVersion: "1.2" },
                )
              }
              label={(value) =>
                value === "strict"
                  ? "Strict · TLS 1.3"
                  : "Compatibility · TLS 1.2+"
              }
            />
          </View>
          <Text
            allowFontScaling={false}
            style={[
              styles.rowDescription,
              styles.insetDescription,
              { color: colors.muted },
            ]}
          >
            The profile applies to the next connection. Certificate validation
            remains enabled in both presets; the compatibility option only
            lowers the minimum TLS version to 1.2.
          </Text>
        </View>
      </CollapsibleSection>
    </>
  );

  const transport = (
    <>
      <CollapsibleSection
        number="2"
        title="TLS & certificate validation"
        icon="security"
      >
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Secure defaults validate the server certificate. Disable validation
          only for a profile you fully trust and understand.
        </Text>
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="verified-user"
            title="Certificate validation"
            description={
              settings.validateCertificates
                ? "Rejects invalid or untrusted server certificates."
                : "WARNING: invalid certificates may be accepted."
            }
            trailing={
              <Switch
                value={settings.validateCertificates}
                onValueChange={(value) =>
                  void updateSettings({ validateCertificates: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.validateCertificates
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <Text
            allowFontScaling={false}
            style={[
              styles.choiceLabel,
              styles.insetChoiceLabel,
              { color: colors.foreground },
            ]}
          >
            Minimum TLS version
          </Text>
          <View style={styles.insetControl}>
            <ChoiceStrip<TlsMinVersion>
              values={["1.2", "1.3"] as const}
              selected={settings.tlsMinVersion}
              onChange={(value) =>
                void updateSettings({ tlsMinVersion: value })
              }
            />
          </View>
        </View>
      </CollapsibleSection>
      <CollapsibleSection number="3" title="Video & UDP" icon="ondemand-video">
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Video Turbo Safe keeps Auto video TCP-first for stable YouTube and
          Instagram playback. UDP/QUIC is available only when selected
          explicitly, while the server transport remains unchanged. Google Play
          remains TCP-first.
        </Text>
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="speed"
            title="Quick Speed / Auto TUN"
            description={
              settings.autoOptimize
                ? "Active: applies a safe MTU, disables unsafe Mux combinations and keeps TCP-first video fallback."
                : "Disabled: uses manual MTU, Mux and transport values exactly as configured."
            }
            trailing={
              <Switch
                value={settings.autoOptimize}
                onValueChange={(value) =>
                  void safeUpdate({
                    autoOptimize: value,
                    autoTunEnabled: value,
                  })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.autoOptimize ? colors.primary : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="bolt"
            title="Video Turbo Safe · Always on"
            description="Uses cached and parallel DNS plus opportunistic QUIC for YouTube and Instagram, while keeping a safe HTTPS retry path. It never changes credentials or disables certificate checks."
            trailing={
              <Switch
                value={true}
                disabled
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={colors.primary}
              />
            }
          />
          <Text
            allowFontScaling={false}
            style={[
              styles.choiceLabel,
              styles.insetChoiceLabel,
              { color: colors.foreground },
            ]}
          >
            Video transport policy
          </Text>
          <Text
            allowFontScaling={false}
            style={[
              styles.groupHint,
              styles.insetHint,
              { color: colors.muted },
            ]}
          >
            Controls YouTube, Instagram and CDN video delivery. TCP is the most
            compatible; UDP enables QUIC/HTTP3; Both keeps UDP available while
            preserving TCP fallback.
          </Text>
          <View style={styles.insetControl}>
            <ChoiceStrip<VideoTransportMode>
              values={["auto", "tcp", "udp", "both"] as const}
              selected={
                settings.videoTransportMode ??
                (settings.quicMode === "force-tcp" ? "tcp" : "auto")
              }
              onChange={(value) =>
                void updateSettings({
                  videoTransportMode: value,
                  quicMode: value === "tcp" ? "force-tcp" : "auto",
                  enableUdp: value !== "tcp" || settings.enableUdp,
                })
              }
              label={(value) =>
                value === "auto"
                  ? "Auto"
                  : value === "tcp"
                    ? "TCP"
                    : value === "udp"
                      ? "UDP / QUIC"
                      : "TCP + UDP"
              }
            />
          </View>
          <SettingRow
            icon="movie"
            title="UDP traffic"
            description={
              settings.enableUdp
                ? "Enabled for QUIC, calls, games and supported apps."
                : "Disabled globally; all UDP is blocked and video falls back to TCP."
            }
            trailing={
              <Switch
                value={settings.enableUdp}
                onValueChange={(value) =>
                  void updateSettings({
                    enableUdp: value,
                    videoTransportMode: value
                      ? (settings.videoTransportMode ?? "auto")
                      : "tcp",
                  })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.enableUdp ? colors.primary : colors.surface
                }
              />
            }
            last
          />
        </View>
      </CollapsibleSection>
      <CollapsibleSection number="4" title="Web Turbo Mode" icon="language">
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          A dedicated web-browsing profile: faster DNS warm-up and parallel
          lookups for pages, assets and multiple open tabs. It never forces Mux
          and does not change Instagram or YouTube video transport.
        </Text>
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="language"
            title="Web Turbo · Dedicated browsing"
            description={
              settings.webTurboMode === "off"
                ? "Off: uses your normal DNS and Mux settings."
                : settings.webTurboMode === "maximum"
                  ? "Maximum: prioritizes fast page startup and many simultaneous tab connections."
                  : "Balanced: accelerates page startup while keeping a conservative connection profile."
            }
            trailing={
              <Switch
                value={settings.webTurboMode !== "off"}
                onValueChange={(value) =>
                  void safeUpdate({ webTurboMode: value ? "balanced" : "off" })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.webTurboMode !== "off"
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <Text
            allowFontScaling={false}
            style={[
              styles.choiceLabel,
              styles.insetChoiceLabel,
              { color: colors.foreground },
            ]}
          >
            Web performance profile
          </Text>
          <View style={styles.insetControl}>
            <ChoiceStrip<"off" | "balanced" | "maximum">
              values={["off", "balanced", "maximum"] as const}
              selected={settings.webTurboMode ?? "balanced"}
              onChange={(value) => void safeUpdate({ webTurboMode: value })}
              label={(value) =>
                value === "off"
                  ? "Off"
                  : value === "balanced"
                    ? "Balanced"
                    : "Maximum"
              }
            />
          </View>
          <Text
            allowFontScaling={false}
            style={[styles.insetHint, { color: colors.muted }]}
          >
            Balanced is recommended. Maximum increases resolver and connection
            scheduling aggressiveness without changing the server transport or
            forcing Mux. Mux remains an explicit advanced setting; certificate
            validation and leak protection are never disabled.
          </Text>
        </View>
      </CollapsibleSection>
      <CollapsibleSection
        number="5"
        title="Transport Safety Guard"
        icon="verified-user"
      >
        <Text style={[styles.groupHint, { color: colors.muted }]}>
          Checks Mux, QUIC and Fragment compatibility before each connection.
          Corrections apply only to that session and never overwrite your saved
          settings.
        </Text>
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="verified-user"
            title="Protect transport stability"
            description={
              settings.transportSafetyGuard === false
                ? "Off: advanced combinations are used exactly as configured."
                : "On: incompatible combinations use a conservative connection-only fallback."
            }
            trailing={
              <Switch
                value={settings.transportSafetyGuard !== false}
                onValueChange={(value) =>
                  void safeUpdate({ transportSafetyGuard: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.transportSafetyGuard !== false
                    ? colors.primary
                    : colors.surface
                }
              />
            }
            last
          />
        </View>
      </CollapsibleSection>
      <CollapsibleSection number="6" title="Fragment" icon="content-cut">
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Only affects Xray Freedom direct TCP dialing. It is for compatibility
          with restrictive networks, not a speed boost.
        </Text>
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text
            allowFontScaling={false}
            style={[
              styles.choiceLabel,
              { color: colors.foreground, marginHorizontal: 13 },
            ]}
          >
            Mode
          </Text>
          <ChoiceStrip<FragmentPackets>
            values={["off", "tlshello", "1-3"] as const}
            selected={settings.fragmentPackets}
            onChange={(value) =>
              void updateSettings({ fragmentPackets: value })
            }
            label={(value) =>
              value === "off"
                ? "Off"
                : value === "tlshello"
                  ? "TLS hello"
                  : "1–3 writes"
            }
          />
          {settings.fragmentPackets !== "off" && (
            <>
              <Text
                allowFontScaling={false}
                style={[
                  styles.choiceLabel,
                  styles.insetChoiceLabel,
                  { color: colors.foreground },
                ]}
              >
                Fragment profile
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.insetHint, { color: colors.muted }]}
              >
                Presets use Xray-supported TLS hello or 1–3 write fragmentation.
                They do not add fake padding or alter encrypted payloads.
              </Text>
              <View style={styles.insetControl}>
                <ChoiceStrip<FragmentProfile>
                  values={["custom", "compatibility", "restrictive"] as const}
                  selected={settings.fragmentProfile ?? "custom"}
                  onChange={(value) => {
                    const preset =
                      value === "restrictive"
                        ? {
                            fragmentPackets: "tlshello" as const,
                            fragmentLength: "40-80",
                            fragmentInterval: "10-20",
                          }
                        : value === "compatibility"
                          ? {
                              fragmentPackets: "1-3" as const,
                              fragmentLength: "100-200",
                              fragmentInterval: "10-20",
                            }
                          : {};
                    void updateSettings({ fragmentProfile: value, ...preset });
                  }}
                  label={(value) =>
                    value === "custom"
                      ? "Custom"
                      : value === "compatibility"
                        ? "Compatibility"
                        : "Restrictive"
                  }
                />
              </View>
              <View style={styles.muxRow}>
                <View style={styles.rowCopy}>
                  <Text
                    allowFontScaling={false}
                    style={[styles.rowTitle, { color: colors.foreground }]}
                  >
                    Length range
                  </Text>
                  <Text
                    allowFontScaling={false}
                    style={[styles.rowDescription, { color: colors.muted }]}
                  >
                    Bytes, such as 100-200.
                  </Text>
                </View>
                <TextInput
                  value={settings.fragmentLength}
                  onChangeText={(value) =>
                    void updateSettings({
                      fragmentLength: value.replace(/[^0-9-]/g, ""),
                    })
                  }
                  keyboardType="numbers-and-punctuation"
                  style={[
                    styles.dnsInput,
                    {
                      color: colors.foreground,
                      borderColor: colors.border,
                      backgroundColor: `${colors.primary}0D`,
                      minWidth: 92,
                    },
                  ]}
                />
              </View>
              <View style={styles.muxRow}>
                <View style={styles.rowCopy}>
                  <Text
                    allowFontScaling={false}
                    style={[styles.rowTitle, { color: colors.foreground }]}
                  >
                    Interval range
                  </Text>
                  <Text
                    allowFontScaling={false}
                    style={[styles.rowDescription, { color: colors.muted }]}
                  >
                    Milliseconds, such as 10-20.
                  </Text>
                </View>
                <TextInput
                  value={settings.fragmentInterval}
                  onChangeText={(value) =>
                    void updateSettings({
                      fragmentInterval: value.replace(/[^0-9-]/g, ""),
                    })
                  }
                  keyboardType="numbers-and-punctuation"
                  style={[
                    styles.dnsInput,
                    {
                      color: colors.foreground,
                      borderColor: colors.border,
                      backgroundColor: `${colors.primary}0D`,
                      minWidth: 92,
                    },
                  ]}
                />
              </View>
            </>
          )}
        </View>
      </CollapsibleSection>
      <CollapsibleSection number="7" title="Connection tuning" icon="tune">
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          TUN MTU
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          MTU controls packet size inside the VPN. Auto Tuning safely caps it
          for unstable networks; turn Auto Tuning off to apply your manual value
          exactly.
        </Text>
        <ChoiceStrip<number>
          values={[1280, 1360, 1400, 1420, 1460, 1500] as const}
          selected={settings.mtu}
          onChange={(value) => {
            setMtuDraft(String(value));
            void updateSettings({ mtu: value });
          }}
        />
        <View style={styles.dnsRow}>
          <View style={styles.rowCopy}>
            <Text
              allowFontScaling={false}
              style={[styles.rowTitle, { color: colors.foreground }]}
            >
              Advanced manual MTU
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.rowDescription, { color: colors.muted }]}
            >
              1280–9000; 1360–1500 is recommended for most mobile connections.
            </Text>
          </View>
          <TextInput
            value={mtuDraft}
            onChangeText={(value) => setMtuDraft(value.replace(/[^0-9]/g, ""))}
            onBlur={saveMtu}
            onSubmitEditing={saveMtu}
            keyboardType="number-pad"
            returnKeyType="done"
            style={[
              styles.dnsInput,
              {
                color: colors.foreground,
                borderColor: colors.border,
                backgroundColor: `${colors.primary}0D`,
                minWidth: 84,
              },
            ]}
          />
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          Idle connection window
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          How long Xray retains an inactive app connection. It affects reuse and
          battery, not your server’s bandwidth.
        </Text>
        <ChoiceStrip<ConnectionIdleSeconds>
          values={[120, 300, 600] as const}
          selected={settings.connectionIdleSeconds}
          onChange={(value) =>
            void updateSettings({ connectionIdleSeconds: value })
          }
          label={(value) => `${value}s`}
        />
        <View
          style={[
            styles.group,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              marginTop: 10,
            },
          ]}
        >
          <SettingRow
            icon="hub"
            title="Xray Mux"
            description="Shares TCP streams to reduce repeated handshakes; it may not improve downloads or video."
            trailing={
              <Switch
                value={settings.enableMux}
                onValueChange={(value) =>
                  void updateSettings({ enableMux: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.enableMux ? colors.primary : colors.surface
                }
              />
            }
          />
          {settings.enableMux && (
            <View style={[styles.muxRow, { borderTopColor: colors.border }]}>
              <View style={styles.rowCopy}>
                <Text
                  allowFontScaling={false}
                  style={[styles.rowTitle, { color: colors.foreground }]}
                >
                  Mux concurrency
                </Text>
                <Text
                  allowFontScaling={false}
                  style={[styles.rowDescription, { color: colors.muted }]}
                >
                  Maximum TCP sub-connections per Mux connection.
                </Text>
              </View>
              <View style={styles.muxControl}>
                <Pressable
                  onPress={() =>
                    void updateSettings({
                      muxConcurrency: Math.max(1, settings.muxConcurrency - 1),
                    })
                  }
                  style={[styles.muxButton, { borderColor: colors.border }]}
                >
                  <MaterialIcons
                    name="remove"
                    size={18}
                    color={colors.foreground}
                  />
                </Pressable>
                <Text
                  allowFontScaling={false}
                  style={[styles.muxValue, { color: colors.foreground }]}
                >
                  {settings.muxConcurrency}
                </Text>
                <Pressable
                  onPress={() =>
                    void updateSettings({
                      muxConcurrency: Math.min(
                        128,
                        settings.muxConcurrency + 1,
                      ),
                    })
                  }
                  style={[styles.muxButton, { borderColor: colors.border }]}
                >
                  <MaterialIcons
                    name="add"
                    size={18}
                    color={colors.foreground}
                  />
                </Pressable>
              </View>
            </View>
          )}
        </View>
      </CollapsibleSection>
    </>
  );

  const accentControls = (
    <>
      <CollapsibleSection number="2" title="Theme & accent" icon="palette">
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Choose a polished accent applied consistently across the entire app.
          Midnight Aurora combines deep-night blue with a soft violet glow for a
          distinct, calm look that stays readable in both light and dark mode.
          Retro Sunset adds a vivid pink-coral identity with warm contrast.
          Fusion combines green, blue, red, yellow, orange and brown accents
          while keeping a calm teal anchor for readable controls.
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          Theme mode
        </Text>
        <View style={styles.themeChoiceBlock}>
          <ChoiceStrip<"system" | "light" | "dark">
            values={["system", "light", "dark"] as const}
            selected={settings.theme}
            onChange={changeTheme}
            label={(value) => value[0].toUpperCase() + value.slice(1)}
          />
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          Accent color
        </Text>
        <View style={styles.fusionPreview}>
          {FusionSpectrum.map((color) => (
            <View
              key={color}
              style={[styles.fusionSwatch, { backgroundColor: color }]}
            />
          ))}
        </View>
        <ChoiceStrip<AccentTheme>
          values={
            [
              "retro",
              "yellow",
              "blue",
              "purple",
              "aurora",
              "fusion",
              "red",
              "orange",
            ] as const
          }
          selected={settings.accentTheme ?? "purple"}
          onChange={(value) => void safeUpdate({ accentTheme: value })}
          swatch={(value) =>
            accentColor(
              value,
              settings.theme === "system" ? systemScheme : settings.theme,
            )
          }
          label={(value) =>
            value === "fusion"
              ? "Fusion spectrum"
              : value === "retro"
                ? "Retro Sunset"
                : value === "aurora"
                  ? "Midnight Aurora"
                  : value[0].toUpperCase() + value.slice(1)
          }
        />
      </CollapsibleSection>
    </>
  );

  const system = (
    <>
      <CollapsibleSection
        number="3"
        title="Appearance & connection"
        icon="settings"
        initialOpen
      >
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="tune"
            title="Connection mode"
            description={
              settings.mode === "vpn"
                ? "VPN mode routes device traffic through Android TUN."
                : "Proxy mode opens local SOCKS on 127.0.0.1:10808."
            }
            trailing={
              <Pressable
                onPress={() =>
                  void setMode(settings.mode === "vpn" ? "proxy" : "vpn")
                }
                style={({ pressed }) => [
                  styles.pill,
                  { backgroundColor: `${colors.primary}16` },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  allowFontScaling={false}
                  style={[styles.pillText, { color: colors.primary }]}
                >
                  {settings.mode.toUpperCase()}
                </Text>
              </Pressable>
            }
          />
          <SettingRow
            icon="play-circle"
            title="Auto Start on Config Select"
            description={
              settings.autoStartOnConfigSelect
                ? "Selecting a different server starts it automatically. Stop remains manual."
                : "OFF · selecting a server only changes the selection; press Start yourself."
            }
            trailing={
              <Switch
                value={settings.autoStartOnConfigSelect ?? false}
                onValueChange={(value) =>
                  void safeUpdate({ autoStartOnConfigSelect: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.autoStartOnConfigSelect
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="restart-alt"
            title="Auto reconnect"
            description="Uses gradual 2–32 second retries after an unexpected core failure."
            trailing={
              <Switch
                value={settings.autoReconnect}
                onValueChange={(value) =>
                  void updateSettings({ autoReconnect: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.autoReconnect ? colors.primary : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="network-check"
            title="Adaptive latency"
            badge={adaptiveLatencyIsNew ? "NEW" : undefined}
            description={
              settings.autoPingEnabled
                ? "ON · measures latency once when a VPN connection starts. It never repeats while connected."
                : "OFF · latency is measured only when you tap Test."
            }
            trailing={
              <Switch
                value={settings.autoPingEnabled ?? false}
                onValueChange={(value) => {
                  markSeen(FEATURE_IDS.adaptiveLatency);
                  void safeUpdate({ autoPingEnabled: value });
                }}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.autoPingEnabled ? colors.primary : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="shield"
            title="Kill Switch"
            description={
              settings.killSwitch
                ? "Blocks device traffic when the VPN core stops; disable it to allow normal traffic again."
                : "Keeps normal Android traffic when the VPN core is stopped."
            }
            trailing={
              <Switch
                value={settings.killSwitch}
                onValueChange={(value) =>
                  void updateSettings({ killSwitch: value })
                }
                trackColor={{ false: colors.border, true: `${colors.error}90` }}
                thumbColor={settings.killSwitch ? colors.error : colors.surface}
              />
            }
            last
          />
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.choiceLabel, { color: colors.foreground }]}
        >
          Open app on
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Choose the tab shown after a full app relaunch. Proxy is available
          only while Proxy mode is active.
        </Text>
        <ChoiceStrip<StartupDestination>
          values={
            settings.mode === "proxy"
              ? (["home", "servers", "proxy", "activity", "settings"] as const)
              : (["home", "servers", "activity", "settings"] as const)
          }
          selected={effectiveStartupDestination(
            settings.startupDestination,
            settings.mode,
          )}
          onChange={(value) => void safeUpdate({ startupDestination: value })}
          label={(value) => value[0].toUpperCase() + value.slice(1)}
        />
      </CollapsibleSection>
      <CollapsibleSection number="4" title="VPN Scheduler" icon="schedule">
        <View
          style={[
            styles.schedulerHero,
            {
              backgroundColor: `${colors.primary}0D`,
              borderColor: `${colors.primary}35`,
            },
          ]}
        >
          <View style={styles.schedulerHeroTop}>
            <View
              style={[
                styles.schedulerIcon,
                { backgroundColor: `${colors.primary}18` },
              ]}
            >
              <MaterialIcons name="schedule" size={22} color={colors.primary} />
            </View>
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[styles.schedulerTitle, { color: colors.foreground }]}
              >
                Daily protection window
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.rowDescription, { color: colors.muted }]}
              >
                VPN starts and stops automatically every day using the device
                timezone and Android exact alarms.
              </Text>
            </View>
            <Switch
              value={settings.vpnScheduleEnabled === true}
              onValueChange={(value) => void toggleSchedule(value)}
              trackColor={{ false: colors.border, true: `${colors.primary}80` }}
              thumbColor={
                settings.vpnScheduleEnabled ? colors.primary : colors.muted
              }
            />
          </View>
          <View
            style={[styles.schedulerStatus, { borderTopColor: colors.border }]}
          >
            <MaterialIcons
              name={
                settings.vpnScheduleEnabled
                  ? "schedule"
                  : "pause-circle-outline"
              }
              size={16}
              color={
                settings.vpnScheduleEnabled ? colors.success : colors.muted
              }
            />
            <Text
              allowFontScaling={false}
              style={[
                styles.schedulerStatusText,
                {
                  color: settings.vpnScheduleEnabled
                    ? colors.success
                    : colors.muted,
                },
              ]}
            >
              {settings.vpnScheduleEnabled
                ? `Active · VPN on ${minutesToClock(settings.vpnScheduleOnMinutes ?? 480)}–${minutesToClock(settings.vpnScheduleOffMinutes ?? 1380)}`
                : "Inactive · VPN follows manual Start/Stop"}
            </Text>
          </View>
        </View>
        <View
          style={[
            styles.schedulerTimes,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.schedulerTimeRow}>
            <View
              style={[
                styles.schedulerTimeIcon,
                { backgroundColor: `${colors.success}16` },
              ]}
            >
              <MaterialIcons
                name="play-arrow"
                size={19}
                color={colors.success}
              />
            </View>
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[styles.rowTitle, { color: colors.foreground }]}
              >
                VPN turns on
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.rowDescription, { color: colors.muted }]}
              >
                Start of the daily protected window
              </Text>
            </View>
            <TextInput
              value={scheduleOnDraft}
              editable
              onChangeText={setScheduleOnDraft}
              onBlur={() => saveSchedule("on", scheduleOnDraft)}
              onSubmitEditing={() => saveSchedule("on", scheduleOnDraft)}
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              style={[
                styles.schedulerInput,
                {
                  color: colors.foreground,
                  backgroundColor: `${colors.primary}10`,
                  borderColor: colors.border,
                },
              ]}
              placeholder="08:00"
              placeholderTextColor={colors.muted}
            />
          </View>
          <View
            style={[styles.schedulerTimeRow, { borderTopColor: colors.border }]}
          >
            <View
              style={[
                styles.schedulerTimeIcon,
                { backgroundColor: `${colors.warning}18` },
              ]}
            >
              <MaterialIcons name="stop" size={19} color={colors.warning} />
            </View>
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[styles.rowTitle, { color: colors.foreground }]}
              >
                VPN turns off
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.rowDescription, { color: colors.muted }]}
              >
                End of the daily protected window
              </Text>
            </View>
            <TextInput
              value={scheduleOffDraft}
              editable
              onChangeText={setScheduleOffDraft}
              onBlur={() => saveSchedule("off", scheduleOffDraft)}
              onSubmitEditing={() => saveSchedule("off", scheduleOffDraft)}
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              style={[
                styles.schedulerInput,
                {
                  color: colors.foreground,
                  backgroundColor: `${colors.primary}10`,
                  borderColor: colors.border,
                },
              ]}
              placeholder="23:00"
              placeholderTextColor={colors.muted}
            />
          </View>
        </View>
        <View
          style={[
            styles.schedulerWarning,
            {
              backgroundColor: `${colors.primary}10`,
              borderColor: `${colors.primary}35`,
            },
          ]}
        >
          <MaterialIcons name="verified" size={18} color={colors.primary} />
          <Text
            allowFontScaling={false}
            style={[styles.schedulerWarningText, { color: colors.error }]}
          >
            Exact alarms are used for reliable daily boundaries. If Android
            revokes the permission, the schedule will stop arming until it is
            granted again.
          </Text>
        </View>
        <Text
          allowFontScaling={false}
          style={[styles.schedulerHint, { color: colors.muted }]}
        >
          24-hour format. If the off time is earlier than the on time, the
          window correctly crosses midnight. Changes apply immediately to the
          current window and future alarms use the device timezone.
        </Text>
      </CollapsibleSection>
      <CollapsibleSection number="5" title="Routing controls" icon="alt-route">
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="apps"
            title="Per-app VPN routing"
            description={
              settings.appRoutingMode === "all"
                ? "All apps use the tunnel. Open to choose an allowlist or exclusions."
                : `${settings.appPackages.length} app${settings.appPackages.length === 1 ? "" : "s"} selected · applies on next connection.`
            }
            trailing={
              <Pressable
                onPress={() => router.push("/app-routing" as never)}
                accessibilityRole="button"
                accessibilityLabel="Open Per-app VPN routing"
              >
                <MaterialIcons
                  name="chevron-right"
                  size={24}
                  color={colors.primary}
                />
              </Pressable>
            }
            last
          />
        </View>
      </CollapsibleSection>
      <CollapsibleSection number="6" title="Android protections" icon="shield">
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="privacy-tip"
            title="WebRTC Privacy Guard"
            description={
              settings.webrtcPrivacyGuard
                ? "Active · full-device VPN routing, IPv6 and Android bypass protection, Kill Switch and common STUN/TURN blocking are enabled. Reconnect to apply changes."
                : "Reduces WebRTC IP leaks by enforcing Device VPN routing and blocking common UDP STUN/TURN probes. Voice/video calls may be affected."
            }
            trailing={
              <Switch
                value={settings.webrtcPrivacyGuard === true}
                onValueChange={toggleWebRtcPrivacyGuard}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.webrtcPrivacyGuard ? colors.primary : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="speed"
            title="Anti-Lag · Uninterrupted Traffic"
            description={
              (settings.antiLagMode ?? true)
                ? "Protects live traffic: recovery is conservative and never restarts the core or rebuilds TUN during an active transfer."
                : "Standard recovery behavior is enabled. Automatic recovery may repair the connection when needed."
            }
            trailing={
              <Switch
                value={settings.antiLagMode ?? true}
                onValueChange={(value) =>
                  void safeUpdate({ antiLagMode: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  (settings.antiLagMode ?? true)
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="security-update-good"
            title="Stability Guard · Traffic Continuity"
            description={
              (settings.stabilityGuard ?? true)
                ? "Advanced protection: stages core and DNS repairs, defers disruptive recovery during active transfers, then resumes automatically when traffic settles."
                : "Disabled. Recovery follows the individual Auto Connection and Auto DNS switches without transfer-aware deferral."
            }
            trailing={
              <Switch
                value={settings.stabilityGuard ?? true}
                onValueChange={(value) =>
                  void safeUpdate({ stabilityGuard: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  (settings.stabilityGuard ?? true)
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="battery-saver"
            title="Battery Saver · Cool Runtime"
            description={
              (settings.batterySaverMode ?? true)
                ? "Recommended: reduces native traffic metrics, network checks and health wakeups while keeping the VPN tunnel and leak protection active."
                : "Maximum diagnostics mode: live counters and recovery checks run more often and may use more CPU and battery."
            }
            trailing={
              <Switch
                value={settings.batterySaverMode ?? true}
                onValueChange={(value) =>
                  void safeUpdate({ batterySaverMode: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.success}80`,
                }}
                thumbColor={
                  (settings.batterySaverMode ?? true)
                    ? colors.success
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="dns"
            title="Auto DNS Recovery"
            description={
              (settings.autoDnsRecovery ?? true)
                ? "Automatically detects and repairs DNS failures without restarting the VPN or TUN."
                : "Disabled. DNS behavior remains unchanged and uses your selected resolver settings."
            }
            trailing={
              <Switch
                value={settings.autoDnsRecovery ?? true}
                onValueChange={(value) =>
                  void safeUpdate({ autoDnsRecovery: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  (settings.autoDnsRecovery ?? true)
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="health-and-safety"
            title="Auto Connection Recovery"
            description={
              (settings.autoConnectionRecovery ?? true)
                ? "Automatically detects and recovers broken VPN connections without changing your server or routing preferences."
                : "Disabled. The existing manual/recovery behavior is preserved."
            }
            trailing={
              <Switch
                value={settings.autoConnectionRecovery ?? true}
                onValueChange={(value) =>
                  void safeUpdate({ autoConnectionRecovery: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  (settings.autoConnectionRecovery ?? true)
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="swap-vert"
            title="Auto Network Switching"
            description={
              (settings.autoNetworkSwitching ?? true)
                ? "Automatically adapts the VPN when Wi‑Fi, mobile data, 4G/5G or the default network changes. The existing TUN is kept when it still works."
                : "Disabled. Network changes use the previous manual/recovery behavior."
            }
            trailing={
              <Switch
                value={settings.autoNetworkSwitching ?? true}
                onValueChange={(value) =>
                  void safeUpdate({ autoNetworkSwitching: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  (settings.autoNetworkSwitching ?? true)
                    ? colors.primary
                    : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="power-settings-new"
            title="Start on boot"
            description={
              selectedProfile
                ? settings.startOnBoot
                  ? "Enabled for the selected profile. Some manufacturers also require Auto-start and unrestricted battery settings."
                  : "Starts the selected profile after boot when Android permits background VPN startup."
                : "Choose a saved default server before enabling this."
            }
            trailing={
              <Switch
                disabled={!selectedProfile}
                value={settings.startOnBoot}
                onValueChange={(value) =>
                  void safeUpdate({ startOnBoot: value })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.startOnBoot ? colors.primary : colors.surface
                }
              />
            }
          />
          <SettingRow
            icon="battery-charging-full"
            title="Background reliability"
            description="Opens Android approval for background reliability; Xiaomi, Huawei, Samsung and other vendors may also require their own Auto-start permission."
            trailing={
              <Pressable
                onPress={() =>
                  Alert.alert(
                    "Allow background reliability?",
                    "Android will show its own approval screen. This is optional and remains under Android’s control.",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Continue",
                        onPress: () =>
                          void requestBatteryOptimizationExemption(),
                      },
                    ],
                  )
                }
              >
                <MaterialIcons
                  name="open-in-new"
                  size={20}
                  color={colors.primary}
                />
              </Pressable>
            }
          />
          <SettingRow
            icon="open-in-new"
            title="Allow Android bypass"
            description={
              settings.allowBypass
                ? "Enabled · apps that explicitly request bypass can leave the VPN tunnel. Applies on next connection."
                : "Strict tunnel mode · Android apps stay inside the VPN unless you enable this explicitly."
            }
            trailing={
              <Switch
                value={settings.allowBypass}
                onValueChange={toggleAndroidBypass}
                accessibilityLabel="Allow Android bypass"
                trackColor={{ false: colors.border, true: colors.error + "90" }}
                thumbColor={
                  settings.allowBypass ? colors.error : colors.surface
                }
              />
            }
          />
          <View
            style={[
              styles.securityNote,
              {
                backgroundColor: settings.allowBypass
                  ? colors.error + "12"
                  : colors.primary + "0D",
                borderColor: settings.allowBypass
                  ? colors.error + "45"
                  : colors.border,
              },
            ]}
          >
            <MaterialIcons
              name={settings.allowBypass ? "warning" : "verified-user"}
              size={18}
              color={settings.allowBypass ? colors.error : colors.primary}
            />
            <View style={styles.rowCopy}>
              <Text
                allowFontScaling={false}
                style={[
                  styles.securityNoteTitle,
                  {
                    color: settings.allowBypass
                      ? colors.error
                      : colors.foreground,
                  },
                ]}
              >
                {settings.allowBypass
                  ? "Tunnel exceptions are active"
                  : "Strict routing is active"}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.securityNoteText, { color: colors.muted }]}
              >
                {settings.allowBypass
                  ? "Bypassed traffic can expose the device network address and is not protected by Xray. Disable this for banking, public Wi-Fi, or Kill Switch use."
                  : "For maximum privacy, Android bypass is disabled and all supported application traffic remains subject to the VPN policy."}
              </Text>
            </View>
          </View>
          <SettingRow
            icon="lock"
            title="Encrypted profile backup"
            description="Export or restore standard profiles and settings with a password-protected file."
            trailing={
              <Pressable
                onPress={() => router.push("/backup" as never)}
                accessibilityRole="button"
                accessibilityLabel="Open encrypted profile backup"
              >
                <MaterialIcons
                  name="chevron-right"
                  size={24}
                  color={colors.primary}
                />
              </Pressable>
            }
          />
          <SettingRow
            icon="phone-android"
            title="Device Compatibility"
            description="Check VPN approval, notifications, battery policy and Start on boot readiness for this phone."
            trailing={
              <Pressable
                onPress={() => router.push("/device-compatibility" as never)}
                accessibilityRole="button"
                accessibilityLabel="Open Device Compatibility"
              >
                <MaterialIcons
                  name="chevron-right"
                  size={24}
                  color={colors.primary}
                />
              </Pressable>
            }
          />
          <SettingRow
            icon="system-update"
            title="Updates"
            badge={reliableUpdatesIsNew ? "NEW" : undefined}
            description="Check releases, review APK security details and control download and installation timing."
            trailing={
              <Pressable
                onPress={() => {
                  markSeen(FEATURE_IDS.reliableUpdates);
                  router.push("/update" as never);
                }}
                accessibilityRole="button"
                accessibilityLabel="Open Updates"
              >
                <MaterialIcons
                  name="chevron-right"
                  size={24}
                  color={colors.primary}
                />
              </Pressable>
            }
            last
          />
        </View>
      </CollapsibleSection>
    </>
  );

  const presets = (
    <>
      <CollapsibleSection
        number="7"
        title="Automatic optimization"
        icon="auto-fix-high"
      >
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="auto-fix-high"
            title="Safe Auto Tuning"
            description="Automatically caps MTU, keeps TCP fallback for unstable HTTP/3 paths, disables unsafe mux combinations and preserves full-device routing. Disable only for manual diagnostics."
            trailing={
              <Switch
                value={
                  settings.autoOptimize && (settings.autoTuneNetwork ?? true)
                }
                onValueChange={(value) =>
                  void safeUpdate({
                    autoOptimize: value,
                    autoTuneNetwork: value,
                    autoTunEnabled: value,
                  })
                }
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  settings.autoOptimize && (settings.autoTuneNetwork ?? true)
                    ? colors.primary
                    : colors.surface
                }
              />
            }
            last
          />
        </View>
      </CollapsibleSection>
      <CollapsibleSection number="8" title="Connection preset" icon="tune">
        <Text
          allowFontScaling={false}
          style={[styles.groupHint, { color: colors.muted }]}
        >
          Each preset changes real DNS, MTU, IP stack, UDP/QUIC, Mux, leak
          protection and reconnect values for the next connection. All presets
          use Device VPN mode when selected on the System tab.
        </Text>
        <ChoiceStrip<ConnectionPreset>
          values={["compatibility", "balanced", "performance"] as const}
          selected={settings.connectionPreset}
          onChange={(value) => void applyPreset(value)}
          label={(value) =>
            value === "compatibility"
              ? "Compatibility"
              : value[0].toUpperCase() + value.slice(1)
          }
        />
      </CollapsibleSection>
    </>
  );
  const saniyor = (
    <>
      <CollapsibleSection
        number="9"
        title="Saniyor intelligence"
        icon="smart-toy"
      >
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="smart-toy"
            title="Saniyor Smart Repair Center"
            description="Run local diagnostics, inspect runtime health and review safe repair guidance."
            trailing={
              <Pressable
                onPress={() => router.push("/saniyor" as never)}
                accessibilityRole="button"
                accessibilityLabel="Open Saniyor Smart Repair Center"
              >
                <MaterialIcons
                  name="chevron-right"
                  size={24}
                  color={colors.primary}
                />
              </Pressable>
            }
            last
          />
        </View>
      </CollapsibleSection>
    </>
  );
  const about = (
    <>
      <CollapsibleSection
        number="10"
        title="About Baryo VPN"
        icon="info-outline"
      >
        <View
          style={[
            styles.group,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SettingRow
            icon="info"
            title="Product, privacy & copyright"
            description="Read about profile management, native VPN controls, local data handling, updates and copyright details."
            trailing={
              <Pressable
                onPress={() => router.push("/about" as never)}
                accessibilityRole="button"
                accessibilityLabel="Open About Baryo VPN"
              >
                <MaterialIcons
                  name="chevron-right"
                  size={24}
                  color={colors.primary}
                />
              </Pressable>
            }
            last
          />
        </View>
      </CollapsibleSection>
    </>
  );

  return (
    <ScreenContainer
      edges={["top", "bottom", "left", "right"]}
      className="flex-1"
    >
      <ScrollView
        style={[styles.scroll, { backgroundColor: colors.background }]}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabContentPadding },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.hero,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View
            pointerEvents="none"
            style={[
              styles.heroGlow,
              styles.heroGlowA,
              { backgroundColor: `${colors.primary}28` },
            ]}
          />
          <View
            pointerEvents="none"
            style={[
              styles.heroGlow,
              styles.heroGlowB,
              { backgroundColor: `${colors.success}18` },
            ]}
          />
          <View style={styles.heroTopline}>
            <View
              style={[styles.heroIcon, { backgroundColor: colors.primary }]}
            >
              <MaterialIcons name="tune" size={22} color="#fff" />
            </View>
            <View style={styles.heroIdentity}>
              <Text
                allowFontScaling={false}
                style={[styles.eyebrow, { color: colors.primary }]}
              >
                BARYO · CONTROL CENTER
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.title, { color: colors.foreground }]}
              >
                Settings
              </Text>
            </View>
            <View
              style={[
                styles.livePill,
                {
                  backgroundColor: `${colors.success}18`,
                  borderColor: `${colors.success}38`,
                },
              ]}
            >
              <View
                style={[styles.liveDot, { backgroundColor: colors.success }]}
              />
              <Text
                allowFontScaling={false}
                style={[styles.liveText, { color: colors.success }]}
              >
                LOCAL
              </Text>
            </View>
          </View>
          <Text
            allowFontScaling={false}
            style={[styles.subtitle, { color: colors.muted }]}
          >
            Fine-tune routing, transport and recovery from one calm workspace.
          </Text>
          <View style={styles.heroStats}>
            <View
              style={[
                styles.heroStat,
                styles.heroStatCard,
                {
                  backgroundColor: `${colors.primary}08`,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text
                allowFontScaling={false}
                style={[styles.heroStatValue, { color: colors.foreground }]}
              >
                {selectedProfile ? selectedProfile.name : "No profile"}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.heroStatLabel, { color: colors.muted }]}
              >
                ACTIVE PROFILE
              </Text>
            </View>
            <View
              style={[styles.heroDivider, { backgroundColor: colors.border }]}
            />
            <View
              style={[
                styles.heroStat,
                styles.heroStatCard,
                {
                  backgroundColor: `${colors.primary}08`,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text
                allowFontScaling={false}
                style={[styles.heroStatValue, { color: colors.foreground }]}
              >
                {settings.mode === "vpn" ? "Device VPN" : "Proxy"}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.heroStatLabel, { color: colors.muted }]}
              >
                OPERATING MODE
              </Text>
            </View>
          </View>
        </View>
        <GhostSettingsCard />
        <GroupTabs
          selected={group ?? "network"}
          onChange={(value) => setGroup(value)}
          showSystemNew={adaptiveLatencyIsNew}
        />
        <View style={styles.selectedPrimaryCard}>
          <GroupHeader group={group ?? "network"} />
          <View style={styles.primaryCardBody}>
            {group === "transport" && (
              <>
                {tlsGuidance}
                {transport}
              </>
            )}
            {group === "system" && (
              <>
                {connectionHealth}
                {accentControls}
                {system}
                {presets}
                {saniyor}
                {about}
              </>
            )}
            {(group ?? "network") === "network" && network}
          </View>
        </View>
        <View
          style={[styles.privacy, { backgroundColor: `${colors.primary}10` }]}
        >
          <MaterialIcons
            name="verified-user"
            size={20}
            color={colors.primary}
          />
          <Text
            allowFontScaling={false}
            style={[styles.privacyText, { color: colors.muted }]}
          >
            Baryo VPN never sends configuration, subscription URLs, usage or
            logs to an external service. Subscription downloads occur only when
            you tap Refresh.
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
                { backgroundColor: `${colors.warning}18` },
              ]}
            >
              <MaterialIcons
                name="info-outline"
                size={25}
                color={colors.warning}
              />
            </View>
            <Text
              allowFontScaling={false}
              style={[styles.noticeTitle, { color: colors.foreground }]}
            >
              {notice?.title}
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.noticeBody, { color: colors.muted }]}
            >
              {notice?.message}
            </Text>
            <Pressable
              onPress={() => setNotice(null)}
              style={[styles.noticeButton, { backgroundColor: colors.primary }]}
            >
              <Text allowFontScaling={false} style={styles.noticeButtonText}>
                Done
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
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
  noticeTitle: { fontSize: 15, fontWeight: "900", textAlign: "center" },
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
  noticeButtonText: { color: "#fff", fontSize: 12, fontWeight: "900" },
  scroll: { flex: 1 },
  content: { padding: 18, paddingBottom: 148 },
  hero: {
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 16,
    overflow: "hidden",
    padding: 17,
  },
  heroGlow: { borderRadius: 999, position: "absolute" },
  heroGlowA: { height: 170, right: -55, top: -92, width: 170 },
  heroGlowB: { bottom: -110, height: 190, left: -80, width: 190 },
  heroTopline: { alignItems: "center", flexDirection: "row", gap: 11 },
  heroIcon: {
    alignItems: "center",
    borderRadius: 15,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  heroIdentity: { flex: 1, minWidth: 0 },
  livePill: {
    alignItems: "center",
    borderRadius: 99,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  liveDot: { borderRadius: 4, height: 7, width: 7 },
  liveText: { fontSize: 11, fontWeight: "900", letterSpacing: 0.6 },
  heroStats: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    marginTop: 16,
    paddingTop: 13,
  },
  heroStat: { flex: 1, minWidth: 0 },
  heroStatCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  heroStatValue: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "900",
    lineHeight: 15,
  },
  heroStatLabel: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1,
    marginTop: 4,
  },
  heroDivider: {
    height: 27,
    marginHorizontal: 13,
    width: StyleSheet.hairlineWidth,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1.1,
    marginBottom: 4,
  },
  title: { fontSize: 19, fontWeight: "900", letterSpacing: -0.7 },
  subtitle: { fontSize: 12, fontWeight: "600", lineHeight: 18, marginTop: 6 },
  groupTabs: {
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 6,
    marginTop: 4,
    padding: 6,
  },
  groupTab: {
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 62,
    minWidth: 0,
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  groupTabIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 36,
    justifyContent: "center",
    marginBottom: 4,
    width: 36,
  },
  groupTabNumber: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  groupTabText: { flexShrink: 1, fontSize: 11, fontWeight: "900" },
  tabNewBadge: {
    backgroundColor: "#D92D4C",
    borderRadius: 4,
    marginTop: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  tabNewBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  accordionList: { gap: 10, marginTop: 4 },
  accordionContent: {
    borderLeftWidth: 2,
    marginLeft: 16,
    paddingLeft: 14,
  },
  groupHeader: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
    marginTop: 14,
    padding: 15,
  },
  groupHeaderIcon: {
    alignItems: "center",
    borderRadius: 13,
    flexShrink: 0,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  groupHeaderTopline: { alignItems: "center", flexDirection: "row", gap: 9 },
  groupHeaderRule: { flex: 1, height: StyleSheet.hairlineWidth },
  groupHeaderKicker: { fontSize: 10, fontWeight: "900", letterSpacing: 0.8 },
  groupHeaderTitle: { fontSize: 14, fontWeight: "800", marginTop: 2 },
  groupHeaderSubtitle: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 2,
  },
  primaryCards: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 16,
    marginTop: 4,
  },
  primaryCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 24,
    overflow: "hidden",
  },
  selectedPrimaryCard: {
    borderRadius: 24,
    marginTop: 10,
    overflow: "hidden",
    width: "100%",
  },
  primaryCardBody: {
    // Keep the content aligned with the group header. The previous left rail
    // plus inset made the whole settings surface look shifted to the right.
    marginTop: 2,
    paddingHorizontal: 0,
  },
  innerSection: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 12,
    overflow: "hidden",
  },
  innerSectionHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  innerSectionIcon: {
    alignItems: "center",
    borderRadius: 10,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  innerSectionTitleLine: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 7,
    minWidth: 0,
  },
  innerSectionNumberBadge: {
    alignItems: "center",
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    height: 23,
    justifyContent: "center",
    width: 23,
  },
  innerSectionNumber: {
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  innerSectionTitle: { flex: 1, fontSize: 11, fontWeight: "800" },
  innerSectionBody: { paddingBottom: 3, paddingHorizontal: 8 },
  schedulerHero: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
    padding: 12,
  },
  schedulerHeroTop: { alignItems: "center", flexDirection: "row", gap: 10 },
  schedulerIcon: {
    alignItems: "center",
    borderRadius: 13,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  schedulerTitle: { fontSize: 12, fontWeight: "900", marginBottom: 2 },
  schedulerStatus: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 7,
    marginTop: 12,
    paddingTop: 10,
  },
  schedulerStatusText: { fontSize: 11, fontWeight: "800" },
  schedulerTimes: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 10,
    overflow: "hidden",
  },
  schedulerTimeRow: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    minHeight: 70,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  schedulerTimeIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  schedulerInput: {
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 12,
    fontWeight: "900",
    minWidth: 76,
    paddingHorizontal: 9,
    paddingVertical: 8,
    textAlign: "center",
  },
  schedulerWarning: {
    alignItems: "flex-start",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    padding: 11,
  },
  schedulerWarningText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "900",
    lineHeight: 15,
  },
  schedulerHint: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 9,
  },
  healthCenter: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    padding: 14,
  },
  healthCenterTop: { alignItems: "center", flexDirection: "row", gap: 10 },
  healthCenterIcon: {
    alignItems: "center",
    borderRadius: 13,
    flexShrink: 0,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  healthCenterCopy: { flex: 1, minWidth: 0 },
  healthCenterTitle: { fontSize: 12, fontWeight: "900" },
  healthCenterSubtitle: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "800",
    marginTop: 3,
  },
  healthDot: { borderRadius: 5, flexShrink: 0, height: 10, width: 10 },
  healthMetrics: { flexDirection: "row", gap: 8, marginTop: 13 },
  healthMetric: {
    borderRadius: 12,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 9,
    paddingVertical: 9,
  },
  healthMetricValue: { fontSize: 11, fontWeight: "900" },
  healthMetricLabel: { fontSize: 9, fontWeight: "800", marginTop: 3 },
  healthGuard: {
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 7,
    marginTop: 13,
    paddingTop: 11,
  },
  healthGuardText: {
    flex: 1,
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
    minWidth: 0,
  },
  healthAction: {
    alignItems: "center",
    borderRadius: 11,
    flexDirection: "row",
    gap: 7,
    marginTop: 11,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  healthActionText: { flex: 1, fontSize: 11, fontWeight: "900" },
  section: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: -0.2,
    marginBottom: 10,
    marginTop: 24,
    paddingHorizontal: 2,
  },
  groupHint: {
    fontSize: 9,
    fontWeight: "500",
    lineHeight: 13,
    marginBottom: 9,
    paddingHorizontal: 2,
  },
  iranAssistCard: {
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 14,
  },
  iranAssistIcon: {
    alignItems: "center",
    borderRadius: 13,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  iranAssistCopy: { flex: 1, minWidth: 0 },
  iranAssistTitle: { fontSize: 12, fontWeight: "900", textAlign: "right" },
  iranAssistBody: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 16,
    marginTop: 5,
    textAlign: "right",
  },
  iranAssistButton: {
    alignItems: "center",
    alignSelf: "flex-end",
    borderRadius: 11,
    flexDirection: "row",
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  iranAssistButtonText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  group: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 14,
    overflow: "hidden",
  },
  row: { alignItems: "flex-start", flexDirection: "row", gap: 9, padding: 11 },
  rowCopy: { flex: 1, minWidth: 0 },
  dnsRow: {
    alignItems: "flex-start",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    padding: 13,
  },
  rowIcon: {
    alignItems: "center",
    borderRadius: 12,
    flexShrink: 0,
    height: 35,
    justifyContent: "center",
    width: 35,
  },
  rowTitleLine: {
    alignItems: "center",
    flexDirection: "row",
    gap: 7,
  },
  rowTitle: { flexShrink: 1, fontSize: 11, fontWeight: "700", lineHeight: 14 },
  newBadge: {
    backgroundColor: "#D92D4C",
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  newBadgeText: {
    color: "#FFFFFF",
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  rowDescription: {
    flexShrink: 1,
    fontSize: 9,
    fontWeight: "500",
    lineHeight: 12,
    marginTop: 3,
  },
  dnsInput: {
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 9,
    minWidth: 0,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  inputLabel: { fontSize: 10, fontWeight: "800", marginTop: 11 },
  pill: {
    borderRadius: 9,
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  pillText: { fontSize: 9, fontWeight: "900" },
  networkProfile: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
    overflow: "hidden",
    padding: 6,
  },
  networkOption: {
    alignItems: "flex-start",
    borderRadius: 14,
    flexDirection: "row",
    gap: 10,
    minHeight: 70,
    padding: 12,
  },
  networkTitle: { fontSize: 12, fontWeight: "900" },
  networkDescription: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
    marginTop: 3,
  },
  choiceLabel: {
    fontSize: 11,
    fontWeight: "800",
    marginBottom: 8,
    marginTop: 17,
    paddingHorizontal: 3,
  },
  insetChoiceLabel: { marginHorizontal: 13, paddingHorizontal: 0 },
  insetHint: {
    fontSize: 9,
    lineHeight: 13,
    marginHorizontal: 13,
    paddingHorizontal: 0,
  },
  insetDescription: { marginBottom: 13, marginHorizontal: 13 },
  insetControl: { marginHorizontal: 13 },
  choiceStrip: {
    alignItems: "stretch",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    marginBottom: 9,
    overflow: "hidden",
    padding: 5,
  },
  themeChoiceBlock: {
    marginBottom: 4,
  },
  fusionPreview: {
    borderRadius: 10,
    flexDirection: "row",
    height: 10,
    marginBottom: 8,
    marginTop: 2,
    overflow: "hidden",
  },
  fusionSwatch: { flex: 1 },
  choice: {
    alignItems: "center",
    borderRadius: 9,
    flex: 1,
    flexBasis: 64,
    justifyContent: "center",
    minHeight: 38,
    minWidth: 0,
    paddingHorizontal: 5,
    paddingVertical: 5,
  },
  choiceSwatch: {
    borderColor: "rgba(255,255,255,0.35)",
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    height: 9,
    marginBottom: 3,
    width: 9,
  },
  choiceText: {
    flexShrink: 1,
    fontSize: 9,
    fontWeight: "800",
    lineHeight: 12,
    textAlign: "center",
    width: "100%",
  },
  muxRow: {
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
    justifyContent: "space-between",
    padding: 13,
  },
  muxControl: {
    alignItems: "center",
    flexDirection: "row",
    flexShrink: 0,
    gap: 10,
  },
  muxButton: {
    alignItems: "center",
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    height: 31,
    justifyContent: "center",
    width: 31,
  },
  muxValue: {
    fontSize: 12,
    fontWeight: "900",
    minWidth: 22,
    textAlign: "center",
  },
  privacy: {
    alignItems: "flex-start",
    borderRadius: 18,
    flexDirection: "row",
    gap: 10,
    marginTop: 22,
    padding: 14,
  },
  privacyText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 17,
    minWidth: 0,
  },
  dnsTimeoutCard: {
    borderRadius: 17,
    borderWidth: 1,
    marginHorizontal: 13,
    marginBottom: 12,
    padding: 12,
  },
  dnsTimeoutHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  dnsTimeoutIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  dnsTimeoutTitle: { fontSize: 12, fontWeight: "900" },
  dnsTimeoutSubtitle: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
    marginTop: 2,
  },
  dnsTimeoutBadge: {
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  dnsTimeoutBadgeText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  dnsTimeoutOptions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 12,
  },
  dnsTimeoutOption: {
    borderRadius: 11,
    borderWidth: 1,
    flexBasis: "29%",
    flexGrow: 1,
    minWidth: 76,
    paddingHorizontal: 8,
    paddingVertical: 9,
  },
  dnsTimeoutOptionValue: {
    fontSize: 11,
    fontWeight: "900",
    textAlign: "center",
  },
  dnsTimeoutOptionLabel: {
    fontSize: 9,
    fontWeight: "700",
    marginTop: 2,
    textAlign: "center",
  },
  dnsTimeoutFootnote: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 14,
    marginTop: 10,
  },
  dnsProtectionSummary: {
    alignItems: "flex-start",
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    marginHorizontal: 13,
    marginBottom: 12,
    padding: 10,
  },
  dnsProtectionText: {
    flex: 1,
    fontSize: 10,
    fontWeight: "700",
    lineHeight: 15,
  },
  communityDnsCard: {
    borderRadius: 17,
    borderWidth: 1,
    marginBottom: 12,
    padding: 12,
  },
  communityDnsInput: {
    borderRadius: 11,
    borderWidth: 1,
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 17,
    marginTop: 12,
    minHeight: 106,
    padding: 10,
    textAlignVertical: "top",
  },
  communityDnsStatusRow: {
    alignItems: "center",
    flexDirection: "row",
    marginTop: 12,
  },
  communityDnsStatus: { fontSize: 11, fontWeight: "900" },
  communityDnsStatusHint: { fontSize: 10, fontWeight: "600", marginTop: 2 },
  communityDnsActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 11,
  },
  communityDnsButton: {
    alignItems: "center",
    borderRadius: 11,
    borderWidth: 1,
    flexGrow: 1,
    minWidth: 108,
    justifyContent: "center",
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  communityDnsButtonText: {
    fontSize: 10,
    fontWeight: "900",
    textAlign: "center",
  },
  securityNote: {
    alignItems: "flex-start",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 9,
    margin: 10,
    padding: 11,
  },
  securityNoteTitle: { fontSize: 11, fontWeight: "900" },
  securityNoteText: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
