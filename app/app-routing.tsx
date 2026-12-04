import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import type { ListRenderItemInfo } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";
import type { AppRoutingMode, InstalledApp } from "@/lib/vpn/types";
import { useVpn } from "@/lib/vpn/VpnProvider";
import {
  appRoutingDescription,
  filterInstalledApps,
  indexInstalledApps,
  normalizeAppPackages,
  type IndexedInstalledApp,
} from "@/lib/vpn/app-routing";

const modes: { id: AppRoutingMode; title: string; detail: string }[] = [
  {
    id: "all",
    title: "All apps",
    detail: "Every app uses the Android VPN tunnel.",
  },
  {
    id: "allowlist",
    title: "Only selected apps",
    detail: "Only the selected apps use the tunnel.",
  },
  {
    id: "denylist",
    title: "Exclude selected apps",
    detail: "Selected apps use the normal network.",
  },
];

type InstalledAppRowProps = {
  item: IndexedInstalledApp;
  selected: boolean;
  sectionTitle?: string;
  sectionCount?: number;
  colors: ReturnType<typeof useColors>;
  disabled: boolean;
  onToggle: (packageName: string) => void;
};

const InstalledAppRow = memo(function InstalledAppRow({
  item,
  selected,
  sectionTitle,
  sectionCount,
  colors,
  disabled,
  onToggle,
}: InstalledAppRowProps) {
  return (
    <View>
      {sectionTitle && (
        <View style={styles.listSectionHeader}>
          <Text
            style={[
              styles.listSectionTitle,
              { color: selected ? colors.success : colors.muted },
            ]}
          >
            {sectionTitle}
          </Text>
          <Text style={[styles.listSectionCount, { color: colors.muted }]}>
            {sectionCount}
          </Text>
        </View>
      )}
      <View style={[styles.appRow, { borderBottomColor: colors.border }]}>
        <View
          style={[
            styles.appIcon,
            {
              backgroundColor: selected
                ? `${colors.success}18`
                : `${colors.primary}14`,
            },
          ]}
        >
          <Text
            style={[
              styles.appIconText,
              { color: selected ? colors.success : colors.primary },
            ]}
          >
            {item.label.slice(0, 1).toUpperCase()}
          </Text>
        </View>
        <View style={styles.modeCopy}>
          <Text
            style={[styles.modeTitle, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
          <Text
            style={[styles.modeDetail, { color: colors.muted }]}
            numberOfLines={1}
          >
            {item.packageName}
          </Text>
        </View>
        <Switch
          accessibilityLabel={`Route ${item.label} through the VPN`}
          value={selected}
          disabled={disabled}
          onValueChange={() => onToggle(item.packageName)}
          trackColor={{
            false: colors.border,
            true: `${colors.success}80`,
          }}
          thumbColor={selected ? colors.success : colors.surface}
        />
      </View>
    </View>
  );
});

export default function AppRoutingScreen() {
  const colors = useColors();
  const router = useRouter();
  const { settings, updateSettings } = useVpn();
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const normalizedPackages = useMemo(
    () => normalizeAppPackages(settings.appPackages),
    [settings.appPackages],
  );
  const selected = useMemo(
    () => new Set(normalizedPackages),
    [normalizedPackages],
  );
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "user" | "system">("all");
  const indexedApps = useMemo(() => indexInstalledApps(apps), [apps]);
  const { items: renderedApps, selectedCount: renderedSelectedCount } = useMemo(
    () => filterInstalledApps(indexedApps, filter, query, selected),
    [filter, indexedApps, query, selected],
  );

  const applySettings = useCallback(
    async (patch: Parameters<typeof updateSettings>[0]) => {
      if (saving) return;
      setSaving(true);
      try {
        await updateSettings(patch);
      } finally {
        setSaving(false);
      }
    },
    [saving, updateSettings],
  );

  useEffect(() => {
    let active = true;
    void BaryoVpnNative.getInstalledAppsAsync()
      .then((next: InstalledApp[]) => {
        if (active) setApps(next);
      })
      .catch((error: unknown) => {
        if (active)
          setLoadError(
            error instanceof Error
              ? error.message
              : "Installed apps are unavailable in this build.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const setMode = async (mode: AppRoutingMode) => {
    // An empty denylist is valid and means all apps use the tunnel. Do not
    // block this harmless policy change with a modal alert.
    if (mode === "allowlist" && normalizedPackages.length === 0) return;
    await applySettings({
      appRoutingMode: mode,
      appPackages: normalizedPackages,
      // App Trigger requires an allowlist. Switching to Exclude or All must be
      // one atomic, non-interactive operation.
      ...(mode === "allowlist" ? {} : { appTriggerEnabled: false }),
    });
  };

  const toggleApp = useCallback(
    async (packageName: string) => {
      const next = selected.has(packageName)
        ? settings.appPackages.filter((item) => item !== packageName)
        : [...settings.appPackages, packageName];
      const normalized = normalizeAppPackages(next);
      await applySettings(
        normalized.length === 0 && settings.appRoutingMode === "allowlist"
          ? { appPackages: [], appRoutingMode: "all", appTriggerEnabled: false }
          : { appPackages: normalized },
      );
    },
    [applySettings, selected, settings.appPackages, settings.appRoutingMode],
  );

  const setAllApps = async (selectAll: boolean) => {
    const next = selectAll ? apps.map((app) => app.packageName) : [];
    if (!selectAll && settings.appRoutingMode === "allowlist") {
      await applySettings({
        appPackages: [],
        appRoutingMode: "all",
        appTriggerEnabled: false,
      });
      return;
    }
    await applySettings({ appPackages: normalizeAppPackages(next) });
  };

  const setAppTrigger = async (enabled: boolean) => {
    try {
      if (enabled && normalizedPackages.length === 0) {
        Alert.alert(
          "Select apps first",
          "Choose at least one app that should trigger the VPN.",
        );
        return;
      }
      await applySettings({
        appTriggerEnabled: enabled,
        ...(enabled ? { appRoutingMode: "allowlist" as const } : {}),
      });
    } catch (error) {
      Alert.alert(
        "App Trigger could not be changed",
        error instanceof Error
          ? error.message
          : "Select a saved server and try again.",
      );
    }
  };

  const renderInstalledApp = useCallback(
    ({ item, index }: ListRenderItemInfo<IndexedInstalledApp>) => {
      const isSelected = selected.has(item.packageName);
      const showSelectedHeader = index === 0 && renderedSelectedCount > 0;
      const showUnselectedHeader =
        index === renderedSelectedCount &&
        renderedSelectedCount < renderedApps.length;
      const sectionTitle = showSelectedHeader
        ? "Selected apps"
        : showUnselectedHeader
          ? "Not selected"
          : undefined;
      const sectionCount = showSelectedHeader
        ? renderedSelectedCount
        : showUnselectedHeader
          ? renderedApps.length - renderedSelectedCount
          : undefined;

      return (
        <InstalledAppRow
          item={item}
          selected={isSelected}
          sectionTitle={sectionTitle}
          sectionCount={sectionCount}
          colors={colors}
          disabled={saving}
          onToggle={toggleApp}
        />
      );
    },
    [
      colors,
      renderedApps.length,
      renderedSelectedCount,
      saving,
      selected,
      toggleApp,
    ],
  );

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]}>
      <FlatList
        style={styles.pageScroll}
        data={loading || loadError ? [] : renderedApps}
        keyExtractor={(item) => item.packageName}
        contentContainerStyle={styles.container}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        updateCellsBatchingPeriod={40}
        windowSize={7}
        removeClippedSubviews
        showsVerticalScrollIndicator
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <Pressable
                onPress={() => router.back()}
                style={({ pressed }) => [
                  styles.back,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.backText, { color: colors.primary }]}>
                  ‹
                </Text>
              </Pressable>
              <View style={styles.headerCopy}>
                <Text style={[styles.eyebrow, { color: colors.primary }]}>
                  VPN ROUTING
                </Text>
                <Text style={[styles.title, { color: colors.foreground }]}>
                  App routing
                </Text>
                <Text style={[styles.subtitle, { color: colors.muted }]}>
                  Choose which installed apps use the real Android TUN
                  interface. Changes apply on the next connection.
                </Text>
              </View>
            </View>
            {settings.ghostMode === true && (
              <View
                style={[
                  styles.notice,
                  { backgroundColor: `${colors.warning}18`, marginBottom: 10 },
                ]}
              >
                <Text style={[styles.noticeText, { color: colors.foreground }]}>
                  Ghost Mode is on, so every app is routed through the VPN and
                  these choices are ignored until you turn Ghost Mode off. Your
                  selection is kept.
                </Text>
              </View>
            )}
            <View
              style={[
                styles.notice,
                { backgroundColor: `${colors.primary}10` },
              ]}
            >
              <Text style={[styles.noticeText, { color: colors.muted }]}>
                {appRoutingDescription(
                  settings.appRoutingMode,
                  normalizedPackages.length,
                )}{" "}
                Changes apply on the next VPN connection; only one routing
                policy is active at a time.
              </Text>
            </View>
            <View
              style={[
                styles.triggerCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: settings.appTriggerEnabled
                    ? `${colors.success}70`
                    : colors.border,
                },
              ]}
            >
              <View style={styles.triggerHeader}>
                <View
                  style={[
                    styles.triggerIcon,
                    {
                      backgroundColor: settings.appTriggerEnabled
                        ? `${colors.success}18`
                        : `${colors.primary}14`,
                    },
                  ]}
                >
                  <MaterialIcons
                    name="bolt"
                    size={22}
                    color={
                      settings.appTriggerEnabled
                        ? colors.success
                        : colors.primary
                    }
                  />
                </View>
                <View style={styles.modeCopy}>
                  <Text
                    style={[
                      styles.triggerEyebrow,
                      {
                        color: settings.appTriggerEnabled
                          ? colors.success
                          : colors.primary,
                      },
                    ]}
                  >
                    {settings.appTriggerEnabled
                      ? "ON-DEMAND ACTIVE"
                      : "SMART ON-DEMAND"}
                  </Text>
                  <Text
                    style={[styles.triggerTitle, { color: colors.foreground }]}
                  >
                    Auto-connect for selected apps
                  </Text>
                  <Text style={[styles.triggerBody, { color: colors.muted }]}>
                    The VPN starts when a selected app enters the foreground and
                    pauses after you leave it. Android shows its VPN key only
                    while the tunnel is active.
                  </Text>
                </View>
                <Switch
                  value={settings.appTriggerEnabled === true}
                  onValueChange={(value) => void setAppTrigger(value)}
                  trackColor={{
                    false: colors.border,
                    true: `${colors.success}80`,
                  }}
                  thumbColor={
                    settings.appTriggerEnabled ? colors.success : colors.surface
                  }
                />
              </View>
              <View
                style={[
                  styles.triggerFooter,
                  { borderTopColor: colors.border },
                ]}
              >
                <MaterialIcons name="security" size={15} color={colors.muted} />
                <Text
                  style={[styles.triggerFooterText, { color: colors.muted }]}
                >
                  {normalizedPackages.length} selected app
                  {normalizedPackages.length === 1 ? "" : "s"} ·{" "}
                  {settings.appTriggerEnabled
                    ? `pauses after ${settings.appTriggerGraceSeconds ?? 15}s`
                    : "requires Usage Access permission"}
                </Text>
              </View>
              <Pressable
                onPress={() => void BaryoVpnNative.openAppUsageSettingsAsync()}
                style={({ pressed }) => [
                  styles.usageButton,
                  { borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name="settings"
                  size={16}
                  color={colors.primary}
                />
                <Text
                  style={[styles.usageButtonText, { color: colors.primary }]}
                >
                  Open Usage Access settings
                </Text>
                <MaterialIcons
                  name="chevron-right"
                  size={18}
                  color={colors.primary}
                />
              </Pressable>
            </View>
            <Text style={[styles.section, { color: colors.foreground }]}>
              Routing policy
            </Text>
            <View
              style={[
                styles.modeCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {modes.map((mode) => (
                <Pressable
                  key={mode.id}
                  onPress={() => void setMode(mode.id)}
                  disabled={saving}
                  style={({ pressed }) => [
                    styles.modeRow,
                    settings.appRoutingMode === mode.id && {
                      backgroundColor: `${colors.primary}14`,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <View
                    style={[
                      styles.radio,
                      {
                        borderColor:
                          settings.appRoutingMode === mode.id
                            ? colors.primary
                            : colors.border,
                      },
                    ]}
                  >
                    {settings.appRoutingMode === mode.id && (
                      <View
                        style={[
                          styles.radioDot,
                          { backgroundColor: colors.primary },
                        ]}
                      />
                    )}
                  </View>
                  <View style={styles.modeCopy}>
                    <Text
                      style={[styles.modeTitle, { color: colors.foreground }]}
                    >
                      {mode.title}
                    </Text>
                    <Text style={[styles.modeDetail, { color: colors.muted }]}>
                      {mode.detail}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
            <Text style={[styles.section, { color: colors.foreground }]}>
              Installed apps{" "}
              <Text style={{ color: colors.muted }}>
                ({renderedApps.length} matches · {normalizedPackages.length}{" "}
                selected)
              </Text>
            </Text>
            {!loading && !loadError && (
              <>
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search app name or package"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.search,
                    {
                      color: colors.foreground,
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.filters,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                    },
                  ]}
                >
                  {(["all", "user", "system"] as const).map((value) => (
                    <Pressable
                      key={value}
                      onPress={() => setFilter(value)}
                      style={({ pressed }) => [
                        styles.filter,
                        filter === value && { backgroundColor: colors.primary },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterText,
                          { color: filter === value ? "#fff" : colors.muted },
                        ]}
                      >
                        {value === "all"
                          ? "All"
                          : value === "user"
                            ? "User apps"
                            : "System apps"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.bulkActions}>
                  <Pressable
                    onPress={() => void setAllApps(true)}
                    style={({ pressed }) => [
                      styles.bulkButton,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.surface,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons
                      name="done-all"
                      size={16}
                      color={colors.primary}
                    />
                    <Text
                      style={[styles.bulkButtonText, { color: colors.primary }]}
                    >
                      Select all
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void setAllApps(false)}
                    style={({ pressed }) => [
                      styles.bulkButton,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.surface,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <MaterialIcons
                      name="remove-done"
                      size={16}
                      color={colors.muted}
                    />
                    <Text
                      style={[styles.bulkButtonText, { color: colors.muted }]}
                    >
                      Clear all
                    </Text>
                  </Pressable>
                </View>
              </>
            )}
            {loading ? (
              <View style={styles.loading}>
                <ActivityIndicator color={colors.primary} />
                <Text style={[styles.modeDetail, { color: colors.muted }]}>
                  Reading installed packages…
                </Text>
              </View>
            ) : loadError ? (
              <View style={[styles.error, { borderColor: colors.border }]}>
                <Text style={[styles.modeTitle, { color: colors.foreground }]}>
                  App list unavailable
                </Text>
                <Text style={[styles.modeDetail, { color: colors.muted }]}>
                  {loadError}
                </Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={renderInstalledApp}
        ListEmptyComponent={
          loading || loadError ? null : (
            <View style={styles.listEmpty}>
              <Text style={[styles.modeTitle, { color: colors.foreground }]}>
                No apps match these filters
              </Text>
              <Text style={[styles.modeDetail, { color: colors.muted }]}>
                Try another search or app category.
              </Text>
            </View>
          )
        }
        ListFooterComponent={<View style={styles.listFooter} />}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  triggerCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 16,
    overflow: "hidden",
  },
  triggerHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 11,
    padding: 14,
  },
  triggerIcon: {
    alignItems: "center",
    borderRadius: 14,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  triggerEyebrow: { fontSize: 9, fontWeight: "900", letterSpacing: 1.1 },
  triggerTitle: { fontSize: 12, fontWeight: "900", marginTop: 3 },
  triggerBody: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  triggerFooter: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  triggerFooterText: { flex: 1, fontSize: 10, fontWeight: "700" },
  usageButton: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 7,
    padding: 12,
  },
  usageButtonText: { flex: 1, fontSize: 11, fontWeight: "900" },
  pageScroll: { flex: 1 },
  container: { padding: 20, paddingBottom: 42 },
  header: { alignItems: "flex-start", flexDirection: "row", gap: 10 },
  back: {
    alignItems: "center",
    height: 36,
    justifyContent: "center",
    width: 28,
  },
  backText: { fontSize: 25, fontWeight: "300", lineHeight: 33 },
  headerCopy: { flex: 1 },
  eyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.4 },
  title: { fontSize: 20, fontWeight: "900", letterSpacing: -0.8, marginTop: 3 },
  subtitle: { fontSize: 11, fontWeight: "600", lineHeight: 16, marginTop: 7 },
  notice: { borderRadius: 14, marginTop: 16, padding: 12 },
  noticeText: { fontSize: 11, fontWeight: "600", lineHeight: 15 },
  section: { fontSize: 14, fontWeight: "900", marginBottom: 10, marginTop: 24 },
  modeCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  modeRow: { alignItems: "center", flexDirection: "row", gap: 11, padding: 13 },
  modeCopy: { flex: 1 },
  modeTitle: { fontSize: 12, fontWeight: "800" },
  modeDetail: { fontSize: 11, fontWeight: "600", lineHeight: 15, marginTop: 3 },
  radio: {
    alignItems: "center",
    borderRadius: 10,
    borderWidth: 2,
    height: 20,
    justifyContent: "center",
    width: 20,
  },
  radioDot: { borderRadius: 5, height: 10, width: 10 },
  loading: { alignItems: "center", flexDirection: "row", gap: 10, padding: 20 },
  error: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  listEmpty: {
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  listFooter: { height: 24 },
  bulkActions: { flexDirection: "row", gap: 8, marginBottom: 10 },
  bulkButton: {
    alignItems: "center",
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    paddingVertical: 10,
  },
  bulkButtonText: { fontSize: 11, fontWeight: "900" },
  listSectionHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 7,
    paddingTop: 10,
  },
  listSectionTitle: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  listSectionCount: { fontSize: 10, fontWeight: "800" },
  appRow: {
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    paddingVertical: 11,
  },
  appIcon: {
    alignItems: "center",
    borderRadius: 11,
    height: 35,
    justifyContent: "center",
    width: 35,
  },
  appIconText: { fontSize: 14, fontWeight: "900" },
  search: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 12,
    marginBottom: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  filters: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 4,
    marginBottom: 10,
    padding: 4,
  },
  filter: {
    alignItems: "center",
    borderRadius: 9,
    flex: 1,
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  filterText: { fontSize: 10, fontWeight: "900" },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
