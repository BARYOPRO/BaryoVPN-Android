import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
import { useColors } from "@/hooks/use-colors";
import { useVpn } from "@/lib/vpn/VpnProvider";
import { getSubscriptionUrl } from "@/lib/vpn/store";
import {
  isSubscriptionUrlCandidate,
  suggestUniqueSubscriptionName,
} from "@/lib/vpn/subscriptions";
import type { SubscriptionParseResult } from "@/lib/vpn/types";

export default function SubscriptionScreen() {
  const colors = useColors();
  const { id, scannedUrl, scannedName, returnTab } = useLocalSearchParams<{
    id?: string;
    scannedUrl?: string;
    scannedName?: string;
    returnTab?: string;
  }>();
  const {
    subscriptions,
    settings,
    refreshingSubscriptionId,
    addSubscription,
    refreshSubscription,
    renameSubscription,
    updateSubscriptionPolicy,
    updateSubscriptionSource,
    updateSettings,
  } = useVpn();
  const existing = subscriptions.find((source) => source.id === id);
  const existingId = existing?.id;
  const existingName = existing?.name;
  const [name, setName] = useState(existingName ?? scannedName ?? "");
  const [url, setUrl] = useState("");
  const [wifiOnlyRefresh, setWifiOnlyRefresh] = useState(
    existing?.wifiOnlyRefresh === true,
  );
  const [allowFallback, setAllowFallback] = useState(
    existing?.allowFallback !== false,
  );
  const [includeInRecommendations, setIncludeInRecommendations] = useState(
    existing?.includeInRecommendations !== false,
  );
  const [scheduleEnabled, setScheduleEnabled] = useState(
    Boolean(settings.subscriptionRefreshEnabled),
  );
  const [scheduleInterval, setScheduleInterval] = useState<15 | 60 | 360 | 720>(
    settings.subscriptionRefreshIntervalMinutes ?? 60,
  );
  const [scheduleWifiOnly, setScheduleWifiOnly] = useState(
    settings.subscriptionRefreshWifiOnly === true,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{
    title: string;
    message: string;
    result?: SubscriptionParseResult;
  } | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [stage, setStage] = useState("");
  const updatingNow = Boolean(
    existing && refreshingSubscriptionId === existing.id,
  );

  useEffect(() => {
    let active = true;
    setName(existingName ?? scannedName ?? "");
    setWifiOnlyRefresh(existing?.wifiOnlyRefresh === true);
    setAllowFallback(existing?.allowFallback !== false);
    setIncludeInRecommendations(existing?.includeInRecommendations !== false);
    setScheduleEnabled(Boolean(settings.subscriptionRefreshEnabled));
    setScheduleInterval(settings.subscriptionRefreshIntervalMinutes ?? 60);
    setScheduleWifiOnly(settings.subscriptionRefreshWifiOnly === true);
    if (existingId)
      void getSubscriptionUrl(existingId).then((savedUrl) => {
        if (active) setUrl(savedUrl ?? "");
      });
    else setUrl(scannedUrl ?? "");
    return () => {
      active = false;
    };
  }, [
    existingId,
    existingName,
    existing?.wifiOnlyRefresh,
    existing?.allowFallback,
    existing?.includeInRecommendations,
    scannedName,
    scannedUrl,
    settings.subscriptionRefreshEnabled,
    settings.subscriptionRefreshIntervalMinutes,
    settings.subscriptionRefreshWifiOnly,
  ]);

  const pasteSubscriptionUrl = async () => {
    try {
      const clipboard = (await Clipboard.getStringAsync()).trim();
      if (!clipboard) {
        setError("Clipboard is empty. Copy the subscription link first.");
        return;
      }
      setUrl(clipboard);
      setError("");
      await Haptics.selectionAsync();
    } catch {
      setError("The subscription link could not be read from the clipboard.");
    }
  };
  const clearSubscriptionUrl = () => {
    setUrl("");
    setError("");
  };
  const copySubscriptionUrl = async () => {
    const value = url.trim();
    if (!value) {
      setError("Enter a subscription link before copying it.");
      return;
    }
    try {
      await Clipboard.setStringAsync(value);
      setError("");
      setStage("Subscription link copied to clipboard.");
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setError("The subscription link could not be copied.");
    }
  };
  const suggestName = () => {
    let hostname: string | undefined;
    try {
      hostname = new URL(url.trim()).hostname;
    } catch {
      hostname = undefined;
    }
    setName(
      suggestUniqueSubscriptionName(
        subscriptions.map((source) => source.name),
        hostname,
      ),
    );
    setError("");
  };
  let parsedSubscriptionUrl: URL | null = null;
  try {
    if (url.trim()) parsedSubscriptionUrl = new URL(url.trim());
  } catch {
    parsedSubscriptionUrl = null;
  }

  const save = async () => {
    try {
      setBusy(true);
      setError("");
      setStage("Checking the subscription…");
      if (!name.trim())
        throw new Error("Choose a name for this subscription group.");
      if (!isSubscriptionUrlCandidate(url.trim()))
        throw new Error(
          "Enter a valid HTTPS subscription URL. A single server link belongs in Manual import.",
        );
      if (existing) {
        if (url.trim()) {
          setStage("Saving the source…");
          await updateSubscriptionSource(existing.id, name, url);
        } else await renameSubscription(existing.id, name);
        await updateSubscriptionPolicy(existing.id, {
          wifiOnlyRefresh,
          allowFallback,
          includeInRecommendations,
        });
        setStage("Saving refresh schedule…");
        await updateSettings({
          subscriptionRefreshEnabled: scheduleEnabled,
          subscriptionRefreshIntervalMinutes: scheduleInterval,
          subscriptionRefreshWifiOnly: scheduleWifiOnly,
        });
        if (url.trim()) {
          setStage("Downloading and validating profiles…");
          const result = await refreshSubscription(existing.id);
          setNotice({
            title: "Subscription updated",
            message: `${result.importedCount} profiles imported · ${result.skippedCount} skipped. ${result.diff.added} added · ${result.diff.changed} changed · ${result.diff.removed} removed · ${result.diff.retainedMissing ?? 0} retained because the provider response was partial. Supported profiles are kept locally instead of being deleted.`,
            result,
          });
          return;
        }
      } else {
        if (!url.trim()) throw new Error("Paste the subscription URL.");
        setStage("Downloading and validating profiles…");
        const added = await addSubscription(name, url);
        await updateSubscriptionPolicy(added.id, {
          wifiOnlyRefresh,
          allowFallback,
          includeInRecommendations,
        });
        setStage("Saving refresh schedule…");
        await updateSettings({
          subscriptionRefreshEnabled: scheduleEnabled,
          subscriptionRefreshIntervalMinutes: scheduleInterval,
          subscriptionRefreshWifiOnly: scheduleWifiOnly,
        });
        setNotice({
          title: "Subscription added",
          message: `${added.result.importedCount} profiles imported · ${added.result.skippedCount} profiles skipped. Imported profiles are not connection-tested.`,
          result: added.result,
        });
        return;
      }
      setStage("Saved successfully.");
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(
        existing
          ? ({
              pathname: "/servers" as never,
              params: { tab: returnTab || existing.id },
            } as never)
          : "/servers",
      );
    } catch (reason) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(
        reason instanceof Error
          ? reason.message
          : "Subscription could not be saved.",
      );
    } finally {
      setBusy(false);
      setStage("");
    }
  };
  const updateNow = async () => {
    if (!existing || updatingNow) return;
    try {
      setError("");
      setStage("Downloading and validating profiles…");
      const result = await refreshSubscription(existing.id);
      setNotice({
        title: "Subscription updated",
        message: `${result.importedCount} profiles imported · ${result.diff.added} added · ${result.diff.changed} changed · ${result.diff.removed} removed · ${result.diff.retainedMissing ?? 0} retained from a partial provider response · ${result.skippedCount} skipped.`,
        result,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (reason) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(
        reason instanceof Error
          ? reason.message
          : "Subscription could not be updated.",
      );
    } finally {
      setStage("");
    }
  };

  if (id && !existing)
    return (
      <ScreenContainer className="flex-1">
        <View style={styles.missing}>
          <Text style={[styles.missingText, { color: colors.foreground }]}>
            Subscription not found.
          </Text>
          <Pressable onPress={() => router.back()}>
            <Text style={[styles.backText, { color: colors.primary }]}>
              Go back
            </Text>
          </Pressable>
        </View>
      </ScreenContainer>
    );
  return (
    <ScreenContainer
      edges={["top", "bottom", "left", "right"]}
      className="flex-1"
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Pressable
              onPress={() => router.back()}
              style={[
                styles.back,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              accessibilityLabel="Close subscription screen"
            >
              <MaterialIcons name="close" size={22} color={colors.foreground} />
            </Pressable>
            <View style={styles.headerCopy}>
              <Text style={[styles.eyebrow, { color: colors.primary }]}>
                PROFILES & SOURCES
              </Text>
              <Text style={[styles.title, { color: colors.foreground }]}>
                {existing ? "Edit subscription" : "Add subscription"}
              </Text>
              <Text style={[styles.subtitle, { color: colors.muted }]}>
                Import a source once, then manage its dynamic profiles from
                Servers.
              </Text>
            </View>
            <View
              style={[
                styles.headerBadge,
                { backgroundColor: `${colors.primary}12` },
              ]}
            >
              <MaterialIcons
                name={existing ? "edit" : "link"}
                size={18}
                color={colors.primary}
              />
            </View>
          </View>
          <View
            style={[
              styles.info,
              {
                backgroundColor: `${colors.primary}10`,
                borderColor: `${colors.primary}28`,
              },
            ]}
          >
            <MaterialIcons
              name="privacy-tip"
              size={22}
              color={colors.primary}
            />
            <Text style={[styles.infoText, { color: colors.muted }]}>
              URLs and downloaded payloads remain encrypted on this device.
              Background refresh never starts a VPN tunnel.
            </Text>
          </View>
          {existing && (
            <>
              <Text style={[styles.label, { color: colors.foreground }]}>
                Subscription health
              </Text>
              <View
                style={[
                  styles.healthCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.healthHeader}>
                  <View
                    style={[
                      styles.healthIcon,
                      {
                        backgroundColor: `${existing.lastError ? colors.warning : colors.success}18`,
                      },
                    ]}
                  >
                    <MaterialIcons
                      name={existing.lastError ? "warning-amber" : "verified"}
                      size={20}
                      color={
                        existing.lastError ? colors.warning : colors.success
                      }
                    />
                  </View>
                  <View style={styles.flex}>
                    <Text
                      style={[styles.rowTitle, { color: colors.foreground }]}
                    >
                      {existing.lastError
                        ? "Attention needed"
                        : "Snapshot healthy"}
                    </Text>
                    <Text
                      style={[styles.rowDescription, { color: colors.muted }]}
                    >
                      {existing.lastError
                        ? existing.lastError
                        : "The last successful snapshot is preserved locally."}
                    </Text>
                  </View>
                </View>
                {existing.lastImportResult && (
                  <View style={styles.healthGrid}>
                    {[
                      ["Imported", existing.lastImportResult.importedCount],
                      ["Skipped", existing.lastImportResult.skippedCount],
                      ["Duplicates", existing.lastImportResult.duplicateCount],
                      [
                        "Unsupported",
                        existing.lastImportResult.unsupportedCount,
                      ],
                    ].map(([label, value]) => (
                      <View key={String(label)} style={styles.healthMetric}>
                        <Text
                          style={[
                            styles.healthValue,
                            { color: colors.foreground },
                          ]}
                        >
                          {String(value)}
                        </Text>
                        <Text
                          style={[styles.healthLabel, { color: colors.muted }]}
                        >
                          {String(label)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
                {existing.quota && (
                  <Text style={[styles.helper, { color: colors.muted }]}>
                    Quota: {Math.round(existing.quota.downloadBytes / 1048576)}{" "}
                    MB downloaded · refreshed{" "}
                    {new Date(existing.quota.refreshedAt).toLocaleString()}
                  </Text>
                )}
              </View>
            </>
          )}
          <View
            style={[
              styles.syncPanel,
              {
                backgroundColor: `${colors.primary}0D`,
                borderColor: `${colors.primary}30`,
              },
            ]}
          >
            <View style={styles.syncPanelTop}>
              <View
                style={[
                  styles.syncPanelIcon,
                  { backgroundColor: `${colors.primary}18` },
                ]}
              >
                <MaterialIcons
                  name={updatingNow ? "sync" : "cloud-sync"}
                  size={21}
                  color={colors.primary}
                />
              </View>
              <View style={styles.flex}>
                <Text
                  style={[styles.syncPanelTitle, { color: colors.foreground }]}
                >
                  {updatingNow
                    ? "Updating profiles…"
                    : existing
                      ? "Subscription sync center"
                      : "Ready to import"}
                </Text>
                <Text style={[styles.syncPanelText, { color: colors.muted }]}>
                  {updatingNow
                    ? "Downloading, validating and safely replacing the local snapshot."
                    : existing
                      ? "Refresh the provider now without leaving this screen."
                      : "The first download will validate profiles before saving them."}
                </Text>
              </View>
            </View>
            {existing && (
              <Pressable
                onPress={() => void updateNow()}
                disabled={updatingNow || busy}
                style={({ pressed }) => [
                  styles.syncButton,
                  { backgroundColor: colors.primary },
                  (pressed || updatingNow) && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name={updatingNow ? "hourglass-top" : "refresh"}
                  size={18}
                  color="#fff"
                />
                <Text style={styles.syncButtonText}>
                  {updatingNow ? "Updating…" : "Update now"}
                </Text>
              </Pressable>
            )}
          </View>
          <View style={styles.sectionHeading}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              Group name
            </Text>
            <Pressable
              onPress={suggestName}
              style={({ pressed }) => [
                styles.textAction,
                { backgroundColor: `${colors.primary}12` },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Generate a subscription name"
            >
              <MaterialIcons
                name="auto-awesome"
                size={14}
                color={colors.primary}
              />
              <Text style={[styles.textActionLabel, { color: colors.primary }]}>
                Auto-name
              </Text>
            </Pressable>
          </View>
          <TextInput
            value={name}
            onChangeText={(value) => {
              setName(value);
              setError("");
            }}
            autoCapitalize="sentences"
            placeholder="e.g. Work servers"
            placeholderTextColor={colors.muted}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
          />
          <Text style={[styles.label, { color: colors.foreground }]}>
            Subscription URL
          </Text>
          {!existing && (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: "/qr-scanner" as never,
                  params: { mode: "subscription" },
                } as never)
              }
              style={[
                styles.scan,
                {
                  backgroundColor: `${colors.primary}10`,
                  borderColor: `${colors.primary}35`,
                },
              ]}
              accessibilityLabel="Scan subscription QR code"
            >
              <MaterialIcons
                name="qr-code-scanner"
                size={20}
                color={colors.primary}
              />
              <View style={styles.scanCopy}>
                <Text style={[styles.scanTitle, { color: colors.foreground }]}>
                  Scan subscription QR
                </Text>
                <Text style={[styles.scanText, { color: colors.muted }]}>
                  Reads an HTTPS subscription URL and fills it here.
                </Text>
              </View>
              <MaterialIcons
                name="chevron-right"
                size={22}
                color={colors.primary}
              />
            </Pressable>
          )}
          <View
            style={[
              styles.urlBox,
              {
                backgroundColor: colors.surface,
                borderColor: error ? colors.error : colors.border,
              },
            ]}
          >
            <TextInput
              value={url}
              onChangeText={(value) => {
                setUrl(value);
                setError("");
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              placeholder={
                existing
                  ? "Saved subscription URL"
                  : "https://provider.example/subscription"
              }
              placeholderTextColor={colors.muted}
              style={[
                styles.input,
                styles.urlInput,
                { color: colors.foreground },
              ]}
            />
            <View style={styles.urlActions}>
              <Pressable
                onPress={() => void pasteSubscriptionUrl()}
                style={({ pressed }) => [
                  styles.urlAction,
                  {
                    backgroundColor: `${colors.primary}12`,
                    borderColor: `${colors.primary}28`,
                  },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Paste subscription link"
              >
                <MaterialIcons
                  name="content-paste"
                  size={17}
                  color={colors.primary}
                />
                <Text style={[styles.urlActionText, { color: colors.primary }]}>
                  Paste link
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void copySubscriptionUrl()}
                disabled={!url.trim()}
                style={({ pressed }) => [
                  styles.urlAction,
                  {
                    backgroundColor: url.trim()
                      ? `${colors.success}12`
                      : "transparent",
                    borderColor: url.trim()
                      ? `${colors.success}28`
                      : colors.border,
                    opacity: url.trim() ? 1 : 0.5,
                  },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Copy subscription link"
              >
                <MaterialIcons
                  name="content-copy"
                  size={16}
                  color={url.trim() ? colors.success : colors.muted}
                />
                <Text
                  style={[
                    styles.urlActionText,
                    { color: url.trim() ? colors.success : colors.muted },
                  ]}
                >
                  Copy link
                </Text>
              </Pressable>
              {url ? (
                <Pressable
                  onPress={clearSubscriptionUrl}
                  style={({ pressed }) => [
                    styles.urlAction,
                    { borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Clear subscription link"
                >
                  <MaterialIcons name="close" size={17} color={colors.muted} />
                  <Text style={[styles.urlActionText, { color: colors.muted }]}>
                    Clear
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          {url.trim() ? (
            <View
              style={[
                styles.urlPreview,
                {
                  backgroundColor: `${parsedSubscriptionUrl ? colors.success : colors.warning}10`,
                  borderColor: `${parsedSubscriptionUrl ? colors.success : colors.warning}32`,
                },
              ]}
            >
              <View
                style={[
                  styles.urlPreviewIcon,
                  {
                    backgroundColor: `${parsedSubscriptionUrl ? colors.success : colors.warning}18`,
                  },
                ]}
              >
                <MaterialIcons
                  name={parsedSubscriptionUrl ? "verified-user" : "link-off"}
                  size={17}
                  color={
                    parsedSubscriptionUrl ? colors.success : colors.warning
                  }
                />
              </View>
              <View style={styles.flex}>
                <Text
                  style={[styles.urlPreviewTitle, { color: colors.foreground }]}
                >
                  {parsedSubscriptionUrl ? "Link ready" : "Link needs checking"}
                </Text>
                <Text
                  style={[styles.urlPreviewText, { color: colors.muted }]}
                  numberOfLines={1}
                >
                  {parsedSubscriptionUrl
                    ? `${parsedSubscriptionUrl.protocol.replace(":", "").toUpperCase()} · ${parsedSubscriptionUrl.hostname}`
                    : "Use a complete HTTPS subscription URL."}
                </Text>
              </View>
              {parsedSubscriptionUrl?.protocol === "https:" ? (
                <View
                  style={[
                    styles.securePill,
                    { backgroundColor: `${colors.success}18` },
                  ]}
                >
                  <MaterialIcons name="lock" size={12} color={colors.success} />
                  <Text
                    style={[styles.securePillText, { color: colors.success }]}
                  >
                    HTTPS
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {existing && (
            <Text style={[styles.helper, { color: colors.muted }]}>
              The saved URL is read from encrypted storage only when you open
              this editor.
            </Text>
          )}
          <Text style={[styles.label, { color: colors.foreground }]}>
            Subscription controls
          </Text>
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                  Refresh on Wi‑Fi only
                </Text>
                <Text style={[styles.rowDescription, { color: colors.muted }]}>
                  Protects mobile data during manual and scheduled refresh.
                </Text>
              </View>
              <Switch
                value={wifiOnlyRefresh}
                onValueChange={setWifiOnlyRefresh}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={wifiOnlyRefresh ? colors.primary : colors.surface}
              />
            </View>
            <View
              style={[
                styles.row,
                {
                  borderTopColor: colors.border,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                  Allow fallback use
                </Text>
                <Text style={[styles.rowDescription, { color: colors.muted }]}>
                  Allows these profiles to be used in an explicit fallback
                  chain.
                </Text>
              </View>
              <Switch
                value={allowFallback}
                onValueChange={setAllowFallback}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={allowFallback ? colors.primary : colors.surface}
              />
            </View>
            <View
              style={[
                styles.row,
                {
                  borderTopColor: colors.border,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                  Smart recommendations
                </Text>
                <Text style={[styles.rowDescription, { color: colors.muted }]}>
                  Include healthy profiles from this source in suggestions.
                </Text>
              </View>
              <Switch
                value={includeInRecommendations}
                onValueChange={setIncludeInRecommendations}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={
                  includeInRecommendations ? colors.primary : colors.surface
                }
              />
            </View>
          </View>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Scheduled refresh
          </Text>
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                  Refresh subscriptions in background
                </Text>
                <Text style={[styles.rowDescription, { color: colors.muted }]}>
                  Opt-in Android WorkManager task. Android may delay it for
                  battery or system conditions.
                </Text>
              </View>
              <Switch
                value={scheduleEnabled}
                onValueChange={setScheduleEnabled}
                trackColor={{
                  false: colors.border,
                  true: `${colors.primary}80`,
                }}
                thumbColor={scheduleEnabled ? colors.primary : colors.surface}
              />
            </View>
            {scheduleEnabled && (
              <>
                <View
                  style={[
                    styles.row,
                    {
                      borderTopColor: colors.border,
                      borderTopWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <View style={styles.flex}>
                    <Text
                      style={[styles.rowTitle, { color: colors.foreground }]}
                    >
                      Wi‑Fi only
                    </Text>
                    <Text
                      style={[styles.rowDescription, { color: colors.muted }]}
                    >
                      Uses unmetered Wi‑Fi only; disable to allow any connected
                      network.
                    </Text>
                  </View>
                  <Switch
                    value={scheduleWifiOnly}
                    onValueChange={setScheduleWifiOnly}
                    trackColor={{
                      false: colors.border,
                      true: `${colors.primary}80`,
                    }}
                    thumbColor={
                      scheduleWifiOnly ? colors.primary : colors.surface
                    }
                  />
                </View>
                <View style={styles.interval}>
                  <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                    Minimum interval
                  </Text>
                  <View style={styles.choices}>
                    {([15, 60, 360, 720] as const).map((minutes) => (
                      <Pressable
                        key={minutes}
                        onPress={() => setScheduleInterval(minutes)}
                        style={[
                          styles.choice,
                          {
                            borderColor:
                              scheduleInterval === minutes
                                ? colors.primary
                                : colors.border,
                            backgroundColor:
                              scheduleInterval === minutes
                                ? `${colors.primary}16`
                                : "transparent",
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.choiceText,
                            {
                              color:
                                scheduleInterval === minutes
                                  ? colors.primary
                                  : colors.muted,
                            },
                          ]}
                        >
                          {minutes < 60 ? `${minutes}m` : `${minutes / 60}h`}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </>
            )}
          </View>
          {error ? (
            <View
              style={[styles.error, { backgroundColor: `${colors.error}14` }]}
            >
              <MaterialIcons
                name="error-outline"
                size={18}
                color={colors.error}
              />
              <Text style={[styles.errorText, { color: colors.error }]}>
                {error}
              </Text>
            </View>
          ) : null}
          {stage ? (
            <Text style={[styles.stage, { color: colors.primary }]}>
              {stage}
            </Text>
          ) : null}
          <Pressable
            onPress={() => void save()}
            disabled={busy}
            style={({ pressed }) => [
              styles.save,
              { backgroundColor: colors.primary },
              busy && { opacity: 0.5 },
              pressed && styles.pressed,
            ]}
          >
            {busy ? (
              <>
                <ActivityIndicator color="#fff" />
                <Text style={styles.saveText}>Working…</Text>
              </>
            ) : (
              <>
                <MaterialIcons
                  name={existing ? "save" : "add-link"}
                  size={20}
                  color="#fff"
                />
                <Text style={styles.saveText}>
                  {existing ? "Save changes" : "Download & add profiles"}
                </Text>
              </>
            )}
          </Pressable>
          <Text style={[styles.privacy, { color: colors.muted }]}>
            Supported formats include URI lists, Base64 URI lists, Xray JSON and
            supported Clash/Mihomo proxies. Background refresh never starts a
            VPN tunnel.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <Modal
        visible={Boolean(notice)}
        transparent
        animationType="fade"
        onRequestClose={() => setNotice(null)}
      >
        <Pressable onPress={() => setNotice(null)} style={styles.overlay}>
          <Pressable
            onPress={(event) => event.stopPropagation()}
            style={[
              styles.notice,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <MaterialIcons name="sync" size={28} color={colors.primary} />
            <Text style={[styles.noticeTitle, { color: colors.foreground }]}>
              {notice?.title}
            </Text>
            <Text style={[styles.noticeText, { color: colors.muted }]}>
              {notice?.message}
            </Text>
            {notice?.result?.skippedCount ? (
              <Pressable
                onPress={() => setShowSkipped((value) => !value)}
                style={[styles.reasonToggle, { borderColor: colors.border }]}
              >
                <Text
                  style={[styles.reasonToggleText, { color: colors.primary }]}
                >
                  {showSkipped ? "Hide skip reasons" : "View skip reasons"}
                </Text>
                <MaterialIcons
                  name={showSkipped ? "expand-less" : "expand-more"}
                  size={18}
                  color={colors.primary}
                />
              </Pressable>
            ) : null}
            {showSkipped && notice?.result ? (
              <ScrollView style={styles.reasonList}>
                {notice.result.skippedReasons.map((item) => (
                  <View
                    key={`${item.index}-${item.reason}`}
                    style={[
                      styles.reasonRow,
                      { borderTopColor: colors.border },
                    ]}
                  >
                    <Text
                      style={[styles.reasonLabel, { color: colors.foreground }]}
                    >
                      #{item.index} · {item.reason}
                    </Text>
                    <Text
                      style={[styles.reasonDetail, { color: colors.muted }]}
                    >
                      {item.detail}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            ) : null}
            <Pressable
              onPress={() =>
                router.replace(
                  existing
                    ? ({
                        pathname: "/servers" as never,
                        params: { tab: existing.id },
                      } as never)
                    : "/servers",
                )
              }
              style={[styles.done, { backgroundColor: colors.primary }]}
            >
              <Text style={styles.doneText}>View servers</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { padding: 16, paddingBottom: 34 },
  header: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 12,
    marginBottom: 18,
    paddingTop: 4,
  },
  back: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  title: { fontSize: 18, fontWeight: "900", letterSpacing: -0.5 },
  subtitle: { fontSize: 11, fontWeight: "600", lineHeight: 17, marginTop: 5 },
  info: {
    alignItems: "flex-start",
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    marginBottom: 2,
    padding: 14,
  },
  infoText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 17,
    minWidth: 0,
  },
  label: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.1,
    marginBottom: 8,
    marginTop: 21,
  },
  sectionHeading: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  textAction: {
    alignItems: "center",
    borderRadius: 10,
    flexDirection: "row",
    gap: 5,
    marginTop: 13,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  textActionLabel: { fontSize: 10, fontWeight: "900" },
  scan: {
    alignItems: "center",
    borderRadius: 17,
    borderWidth: 1,
    flexDirection: "row",
    gap: 11,
    marginBottom: 10,
    padding: 13,
  },
  scanCopy: { flex: 1, minWidth: 0 },
  scanTitle: { fontSize: 12, fontWeight: "900" },
  scanText: { fontSize: 11, fontWeight: "600", lineHeight: 15, marginTop: 2 },
  input: {
    borderRadius: 14,
    fontSize: 13,
    fontWeight: "600",
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  urlBox: { borderRadius: 17, borderWidth: 1, overflow: "hidden" },
  urlInput: {
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace" }),
    fontSize: 11,
    lineHeight: 17,
    minHeight: 74,
    paddingBottom: 8,
    paddingTop: 12,
  },
  urlActions: {
    borderTopColor: "#E5E7EB",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 8,
    padding: 9,
  },
  urlAction: {
    alignItems: "center",
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  urlActionText: { fontSize: 11, fontWeight: "900" },
  urlPreview: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 9,
    marginTop: 9,
    padding: 10,
  },
  urlPreviewIcon: {
    alignItems: "center",
    borderRadius: 10,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  urlPreviewTitle: { fontSize: 11, fontWeight: "900" },
  urlPreviewText: { fontSize: 10, fontWeight: "700", marginTop: 2 },
  securePill: {
    alignItems: "center",
    borderRadius: 8,
    flexDirection: "row",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 5,
  },
  securePillText: { fontSize: 9, fontWeight: "900" },
  helper: { fontSize: 11, fontWeight: "600", lineHeight: 15, marginTop: 7 },
  card: {
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  syncPanel: { borderRadius: 19, borderWidth: 1, marginTop: 14, padding: 13 },
  syncPanelTop: { alignItems: "flex-start", flexDirection: "row", gap: 10 },
  syncPanelIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  syncPanelTitle: { fontSize: 12, fontWeight: "900" },
  syncPanelText: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  syncButton: {
    alignItems: "center",
    borderRadius: 12,
    flexDirection: "row",
    gap: 7,
    justifyContent: "center",
    marginTop: 12,
    minHeight: 44,
    paddingHorizontal: 13,
  },
  syncButtonText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  healthCard: {
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    padding: 13,
  },
  healthHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  healthIcon: {
    alignItems: "center",
    borderRadius: 12,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  healthGrid: {
    borderTopColor: "#E5E7EB",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
  },
  healthMetric: { flex: 1 },
  healthValue: { fontSize: 15, fontWeight: "900" },
  healthLabel: { fontSize: 10, fontWeight: "800", marginTop: 2 },
  row: { alignItems: "flex-start", flexDirection: "row", gap: 10, padding: 13 },
  rowTitle: { fontSize: 12, fontWeight: "800" },
  rowDescription: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  interval: { gap: 9, padding: 13 },
  choices: { flexDirection: "row", gap: 7 },
  choice: {
    alignItems: "center",
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    minWidth: 0,
    paddingVertical: 9,
  },
  choiceText: { fontSize: 11, fontWeight: "900" },
  error: {
    alignItems: "flex-start",
    borderRadius: 14,
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
    padding: 11,
  },
  errorText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 16,
    minWidth: 0,
  },
  save: {
    alignItems: "center",
    borderRadius: 16,
    elevation: 3,
    flexDirection: "row",
    gap: 9,
    justifyContent: "center",
    marginTop: 22,
    minHeight: 54,
    shadowColor: "#5B21B6",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
  },
  saveText: { color: "#fff", fontSize: 12, fontWeight: "900" },
  stage: {
    fontSize: 11,
    fontWeight: "800",
    marginTop: 15,
    textAlign: "center",
  },
  privacy: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 16,
    marginTop: 16,
    textAlign: "center",
  },
  missing: { alignItems: "center", flex: 1, justifyContent: "center" },
  missingText: { fontSize: 14, fontWeight: "800" },
  backText: { fontSize: 12, fontWeight: "800", marginTop: 12 },
  overlay: {
    alignItems: "center",
    backgroundColor: "#00000088",
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  notice: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 390,
    padding: 22,
    width: "100%",
  },
  noticeTitle: {
    fontSize: 15,
    fontWeight: "900",
    marginTop: 9,
    textAlign: "center",
  },
  noticeText: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 7,
    textAlign: "center",
  },
  done: {
    alignItems: "center",
    borderRadius: 12,
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  doneText: { color: "#fff", fontSize: 12, fontWeight: "900" },
  reasonToggle: {
    alignItems: "center",
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  reasonToggleText: { fontSize: 11, fontWeight: "900" },
  reasonList: { marginTop: 6, maxHeight: 180, width: "100%" },
  reasonRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  reasonLabel: { fontSize: 11, fontWeight: "900" },
  reasonDetail: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 2,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 4,
  },
  headerBadge: {
    alignItems: "center",
    borderRadius: 14,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  pressed: { opacity: 0.76, transform: [{ scale: 0.98 }] },
});
