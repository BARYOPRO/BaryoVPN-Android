import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import {
  isSubscriptionUrlCandidate,
  SubscriptionPayloadError,
} from "@/lib/vpn/subscriptions";
import { parseImportPayload } from "@/lib/vpn/outline";
import type { SubscriptionParseResult } from "@/lib/vpn/types";
import { useVpn } from "@/lib/vpn/VpnProvider";
import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";

const MAX_IMPORT_SIZE = 2 * 1024 * 1024;

function safeHaptic(type: Haptics.NotificationFeedbackType) {
  void Haptics.notificationAsync(type).catch(() => undefined);
}

export default function ImportScreen() {
  const colors = useColors();
  const { importProfiles } = useVpn();
  const { source, tab } = useLocalSearchParams<{
    source?: string;
    tab?: string;
  }>();
  const handledSource = useRef<string | null>(null);
  const processingInput = useRef(false);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [subscriptionHint, setSubscriptionHint] = useState(false);
  const [stage, setStage] = useState("");
  const [result, setResult] = useState<SubscriptionParseResult | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [activeTab, setActiveTab] = useState<"manual" | "subscription">(
    tab === "subscription" ? "subscription" : "manual",
  );

  useEffect(() => {
    if (tab === "subscription" || tab === "manual") setActiveTab(tab);
  }, [tab]);

  const explainImportError = (reason: unknown) => {
    if (reason instanceof Error) {
      if (/unsupported|invalid|parse|format/i.test(reason.message))
        return `${reason.message} Check that you pasted a complete server link or valid Xray JSON.`;
      return reason.message;
    }
    return "The configuration could not be imported. Check the link or JSON and try again.";
  };

  const saveInput = async (value: string) => {
    if (processingInput.current) return;
    processingInput.current = true;
    try {
      setBusy(true);
      setError("");
      setSubscriptionHint(false);
      setResult(null);
      setShowSkipped(false);
      const trimmed = value.trim();
      if (isSubscriptionUrlCandidate(trimmed)) {
        setError(
          "This looks like a Subscription URL, not a manual server configuration. Open Add subscription to refresh and manage all profiles from this link.",
        );
        setSubscriptionHint(true);
        return;
      }
      setStage("Reading and deduplicating configurations…");
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const parsed = await parseImportPayload(value);
      if (!parsed.profiles.length)
        throw new Error("No supported server configurations were found.");
      setStage(
        `${parsed.importedCount} configuration${parsed.importedCount === 1 ? "" : "s"} found. Saving securely…`,
      );
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      await importProfiles(parsed.profiles);
      setResult(parsed);
      safeHaptic(Haptics.NotificationFeedbackType.Success);
    } catch (reason) {
      safeHaptic(Haptics.NotificationFeedbackType.Error);
      if (reason instanceof SubscriptionPayloadError) setResult(reason.result);
      setError(explainImportError(reason));
    } finally {
      processingInput.current = false;
      setBusy(false);
      setStage("");
    }
  };

  useEffect(() => {
    if (!source || handledSource.current === source) return;
    handledSource.current = source;
    let active = true;
    void (async () => {
      try {
        const incoming = String(source);
        const value = /^(?:content|file):\/\//i.test(incoming)
          ? await FileSystem.readAsStringAsync(incoming, {
              encoding: FileSystem.EncodingType.UTF8,
            })
          : incoming;
        if (!active) return;
        setRaw(value);
        await saveInput(value);
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? `Could not open this configuration: ${reason.message}`
              : "Could not open this configuration file.",
          );
      }
    })();
    return () => {
      active = false;
    };
    // The Android intent is consumed once; saveInput is recreated by renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  useEffect(() => {
    let active = true;
    void BaryoVpnNative.getIncomingConfigAsync()
      .then((incoming: { value: string; mimeType?: string | null } | null) => {
        if (!active || !incoming?.value) return;
        setRaw(incoming.value);
        return saveInput(incoming.value);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error
              ? `Could not open this configuration: ${reason.message}`
              : "Could not open this configuration file.",
          );
      });
    return () => {
      active = false;
    };
    // Native intent payload is consumed once when Import mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paste = async () => {
    const value = await Clipboard.getStringAsync();
    if (!value.trim())
      return setError(
        "Your clipboard does not contain a configuration link or JSON.",
      );
    setRaw(value);
    await saveInput(value);
  };

  const chooseConfigFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "application/json",
          "text/json",
          "text/plain",
          "application/octet-stream",
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) {
        setError("Android did not return a readable configuration file.");
        return;
      }
      if (asset.size && asset.size > MAX_IMPORT_SIZE)
        return setError(
          "The configuration file is too large. Limit imports to 2 MB.",
        );
      const content = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      setRaw(content);
      await saveInput(content);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not read the selected file. Check that it is a valid text or JSON configuration.",
      );
    }
  };

  return (
    <ScreenContainer
      edges={["top", "bottom", "left", "right"]}
      className="flex-1"
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Pressable
              onPress={() => router.back()}
              style={({ pressed }) => [
                styles.back,
                { backgroundColor: colors.surface, borderColor: colors.border },
                pressed && styles.pressed,
              ]}
              accessibilityLabel="Close add server"
            >
              <MaterialIcons name="close" size={22} color={colors.foreground} />
            </Pressable>
            <View style={styles.headerCopy}>
              <Text style={[styles.eyebrow, { color: colors.primary }]}>
                SERVER WORKSPACE
              </Text>
              <Text style={[styles.title, { color: colors.foreground }]}>
                Add a server
              </Text>
              <Text style={[styles.subtitle, { color: colors.muted }]}>
                Import a manual profile or connect a subscription.
              </Text>
            </View>
            <View
              style={[
                styles.headerBadge,
                { backgroundColor: `${colors.primary}14` },
              ]}
            >
              <MaterialIcons name="dns" size={20} color={colors.primary} />
            </View>
          </View>
          <View
            style={[
              styles.tabs,
              {
                backgroundColor: `${colors.primary}0A`,
                borderColor: `${colors.primary}22`,
              },
            ]}
          >
            <Pressable
              onPress={() => setActiveTab("manual")}
              style={[
                styles.tab,
                activeTab === "manual" && { backgroundColor: colors.primary },
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === "manual" }}
            >
              <MaterialIcons
                name="tune"
                size={17}
                color={activeTab === "manual" ? "#fff" : colors.muted}
              />
              <Text
                style={[
                  styles.tabText,
                  { color: activeTab === "manual" ? "#fff" : colors.muted },
                ]}
              >
                Manual
              </Text>
              <Text
                style={[
                  styles.tabHint,
                  {
                    color: activeTab === "manual" ? "#FFFFFFB8" : colors.muted,
                  },
                ]}
              >
                One server
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setActiveTab("subscription")}
              style={[
                styles.tab,
                activeTab === "subscription" && {
                  backgroundColor: colors.primary,
                },
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === "subscription" }}
            >
              <MaterialIcons
                name="link"
                size={17}
                color={activeTab === "subscription" ? "#fff" : colors.muted}
              />
              <Text
                style={[
                  styles.tabText,
                  {
                    color: activeTab === "subscription" ? "#fff" : colors.muted,
                  },
                ]}
              >
                Subscription
              </Text>
              <Text
                style={[
                  styles.tabHint,
                  {
                    color:
                      activeTab === "subscription" ? "#FFFFFFB8" : colors.muted,
                  },
                ]}
              >
                Auto refresh
              </Text>
            </Pressable>
          </View>
          {activeTab === "manual" ? (
            <>
              <View
                style={[
                  styles.hero,
                  {
                    backgroundColor: `${colors.primary}10`,
                    borderColor: `${colors.primary}2A`,
                  },
                ]}
              >
                <View
                  style={[
                    styles.heroIcon,
                    { backgroundColor: `${colors.primary}18` },
                  ]}
                >
                  <MaterialIcons
                    name="shield"
                    size={30}
                    color={colors.primary}
                  />
                </View>
                <Text style={[styles.heroTitle, { color: colors.foreground }]}>
                  Bring your own configuration
                </Text>
                <Text style={[styles.heroBody, { color: colors.muted }]}>
                  VLESS + XHTTP, VMess, Trojan, Hysteria2, Shadowsocks, Outline
                  ssconf, SOCKS5, HTTP and supported Xray outbound JSON. Dynamic
                  Outline keys are loaded securely and refreshed before
                  connecting.
                </Text>
              </View>
              <View style={styles.actionGrid}>
                <Pressable
                  onPress={() => void paste()}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.actionCompact,
                    { backgroundColor: colors.primary },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialIcons name="content-paste" size={22} color="#fff" />
                  <Text style={styles.actionCompactText}>Clipboard</Text>
                </Pressable>
                <Pressable
                  onPress={() => void chooseConfigFile()}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.actionCompact,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderWidth: 1,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialIcons
                    name="upload-file"
                    size={22}
                    color={colors.foreground}
                  />
                  <Text
                    style={[
                      styles.actionCompactText,
                      { color: colors.foreground },
                    ]}
                  >
                    Config file
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => router.push("/qr-scanner" as never)}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.actionCompact,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.primary,
                      borderWidth: 1,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialIcons
                    name="qr-code-scanner"
                    size={22}
                    color={colors.primary}
                  />
                  <Text
                    style={[
                      styles.actionCompactText,
                      { color: colors.primary },
                    ]}
                  >
                    Scan QR
                  </Text>
                </Pressable>
              </View>
              <Text style={[styles.label, { color: colors.foreground }]}>
                Paste manually
              </Text>
              <TextInput
                value={raw}
                onChangeText={(text) => {
                  setRaw(text);
                  setError("");
                }}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="vless://…, hysteria2://…, ss://…, ssconf://… or Xray JSON"
                placeholderTextColor={colors.muted}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surface,
                    borderColor: error ? colors.error : colors.border,
                    color: colors.foreground,
                  },
                ]}
                textAlignVertical="top"
              />
              {error ? (
                <View
                  style={[
                    styles.error,
                    { backgroundColor: `${colors.error}14` },
                  ]}
                >
                  <MaterialIcons
                    name={subscriptionHint ? "link" : "error-outline"}
                    size={18}
                    color={colors.error}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.errorText, { color: colors.error }]}>
                      {error}
                    </Text>
                    {subscriptionHint && (
                      <Pressable
                        onPress={() => setActiveTab("subscription")}
                        style={[
                          styles.subscriptionAction,
                          { backgroundColor: colors.primary },
                        ]}
                      >
                        <Text style={styles.subscriptionActionText}>
                          Use Subscription tab
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ) : null}
              {result ? (
                <View
                  style={[
                    styles.result,
                    {
                      backgroundColor: `${result.importedCount ? colors.success : colors.error}14`,
                      borderColor: `${result.importedCount ? colors.success : colors.error}36`,
                    },
                  ]}
                >
                  <View style={styles.resultHeader}>
                    <MaterialIcons
                      name={
                        result.importedCount
                          ? "check-circle-outline"
                          : "error-outline"
                      }
                      size={20}
                      color={
                        result.importedCount ? colors.success : colors.error
                      }
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.resultTitle,
                          { color: colors.foreground },
                        ]}
                      >
                        {result.importedCount} profile
                        {result.importedCount === 1 ? "" : "s"} imported
                      </Text>
                      <Text
                        style={[styles.resultBody, { color: colors.muted }]}
                      >
                        {result.skippedCount} profile
                        {result.skippedCount === 1 ? "" : "s"} skipped ·
                        Imported · Not tested
                      </Text>
                    </View>
                  </View>
                  {result.skippedCount ? (
                    <Pressable
                      onPress={() => setShowSkipped((value) => !value)}
                      style={[
                        styles.reasonToggle,
                        { borderColor: colors.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.reasonToggleText,
                          { color: colors.primary },
                        ]}
                      >
                        {showSkipped
                          ? "Hide skip reasons"
                          : "View skip reasons"}
                      </Text>
                      <MaterialIcons
                        name={showSkipped ? "expand-less" : "expand-more"}
                        size={19}
                        color={colors.primary}
                      />
                    </Pressable>
                  ) : null}
                  {showSkipped ? (
                    <View style={styles.reasonList}>
                      {result.skippedReasons.map((item) => (
                        <View
                          key={`${item.index}-${item.reason}`}
                          style={[
                            styles.reasonRow,
                            { borderTopColor: colors.border },
                          ]}
                        >
                          <Text
                            style={[
                              styles.reasonLabel,
                              { color: colors.foreground },
                            ]}
                          >
                            #{item.index} · {item.reason}
                          </Text>
                          <Text
                            style={[
                              styles.reasonDetail,
                              { color: colors.muted },
                            ]}
                          >
                            {item.detail}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  {result.importedCount ? (
                    <Pressable
                      onPress={() => router.replace("/servers")}
                      style={[
                        styles.viewServers,
                        { backgroundColor: colors.primary },
                      ]}
                    >
                      <MaterialIcons name="dns" size={17} color="#fff" />
                      <Text style={styles.viewServersText}>
                        View imported profiles
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              {stage ? (
                <View
                  style={[
                    styles.stage,
                    { backgroundColor: `${colors.primary}12` },
                  ]}
                >
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.stageText, { color: colors.primary }]}>
                    {stage}
                  </Text>
                </View>
              ) : null}
              <Pressable
                onPress={() => void saveInput(raw)}
                disabled={busy || !raw.trim()}
                style={({ pressed }) => [
                  styles.primary,
                  styles.fullWidthAction,
                  { backgroundColor: colors.primary },
                  (busy || !raw.trim()) && { opacity: 0.45 },
                  pressed && styles.pressed,
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <MaterialIcons name="add-link" size={20} color="#fff" />
                    <Text style={styles.primaryText}>
                      Parse & save securely
                    </Text>
                  </>
                )}
              </Pressable>
              <Text style={[styles.footnote, { color: colors.muted }]}>
                Passwords, UUIDs and keys are stored encrypted on Android. They
                are not sent to Baryo or any external service.
              </Text>
            </>
          ) : (
            <View
              style={[
                styles.subscriptionPanel,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text
                style={[styles.subscriptionEyebrow, { color: colors.primary }]}
              >
                SYNC CENTER
              </Text>
              <View
                style={[
                  styles.subscriptionOrb,
                  { backgroundColor: `${colors.primary}16` },
                ]}
              >
                <MaterialIcons
                  name="cloud-sync"
                  size={32}
                  color={colors.primary}
                />
              </View>
              <Text
                style={[styles.subscriptionTitle, { color: colors.foreground }]}
              >
                Keep your server list fresh
              </Text>
              <Text style={[styles.subscriptionBody, { color: colors.muted }]}>
                Add an HTTPS subscription once. BaryoVPN will validate its
                profiles, keep the snapshot on this device and let you refresh
                it whenever you need.
              </Text>
              <View style={styles.subscriptionFeatures}>
                <View style={styles.subscriptionFeature}>
                  <MaterialIcons name="sync" size={18} color={colors.primary} />
                  <Text
                    style={[
                      styles.subscriptionFeatureText,
                      { color: colors.foreground },
                    ]}
                  >
                    One-tap refresh
                  </Text>
                </View>
                <View style={styles.subscriptionFeature}>
                  <MaterialIcons
                    name="security"
                    size={18}
                    color={colors.primary}
                  />
                  <Text
                    style={[
                      styles.subscriptionFeatureText,
                      { color: colors.foreground },
                    ]}
                  >
                    Encrypted locally
                  </Text>
                </View>
                <View style={styles.subscriptionFeature}>
                  <MaterialIcons name="tune" size={18} color={colors.primary} />
                  <Text
                    style={[
                      styles.subscriptionFeatureText,
                      { color: colors.foreground },
                    ]}
                  >
                    Policy controls
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={() => router.push("/subscription" as never)}
                style={({ pressed }) => [
                  styles.primary,
                  styles.fullWidthAction,
                  { backgroundColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialIcons name="add-link" size={20} color="#fff" />
                <Text style={styles.primaryText}>Add subscription</Text>
              </Pressable>
              <Pressable
                onPress={() => setActiveTab("manual")}
                style={({ pressed }) => [
                  styles.secondaryAction,
                  { borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.secondaryActionText,
                    { color: colors.foreground },
                  ]}
                >
                  Back to Manual import
                </Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20 },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 13,
    marginBottom: 23,
  },
  back: {
    alignItems: "center",
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  title: { fontSize: 18, fontWeight: "900" },
  subtitle: { fontSize: 11, fontWeight: "600", marginTop: 3 },
  hero: { alignItems: "center", borderRadius: 23, borderWidth: 1, padding: 22 },
  heroIcon: {
    alignItems: "center",
    borderRadius: 18,
    height: 58,
    justifyContent: "center",
    width: 58,
  },
  heroTitle: { fontSize: 15, fontWeight: "900", marginTop: 14 },
  heroBody: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 6,
    textAlign: "center",
  },
  actions: { gap: 10, marginTop: 14 },
  action: {
    alignItems: "center",
    borderRadius: 15,
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
    minHeight: 51,
    paddingHorizontal: 15,
  },
  actionText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  label: { fontSize: 12, fontWeight: "800", marginBottom: 8, marginTop: 24 },
  input: {
    borderRadius: 17,
    borderWidth: 1,
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace" }),
    fontSize: 11,
    lineHeight: 17,
    minHeight: 150,
    padding: 14,
  },
  error: {
    alignItems: "flex-start",
    borderRadius: 14,
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
    padding: 11,
  },
  errorText: { fontSize: 11, fontWeight: "700", lineHeight: 16 },
  subscriptionAction: {
    alignSelf: "flex-start",
    borderRadius: 9,
    marginTop: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  subscriptionActionText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  result: {
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 12,
    overflow: "hidden",
    padding: 12,
  },
  resultHeader: { alignItems: "flex-start", flexDirection: "row", gap: 9 },
  resultTitle: { fontSize: 12, fontWeight: "900" },
  resultBody: { fontSize: 11, fontWeight: "700", lineHeight: 15, marginTop: 3 },
  reasonToggle: {
    alignItems: "center",
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  reasonToggleText: { fontSize: 11, fontWeight: "900" },
  reasonList: { marginTop: 7 },
  reasonRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  reasonLabel: { fontSize: 11, fontWeight: "900" },
  reasonDetail: {
    fontSize: 10,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 2,
  },
  viewServers: {
    alignItems: "center",
    borderRadius: 10,
    flexDirection: "row",
    gap: 7,
    justifyContent: "center",
    marginTop: 11,
    paddingVertical: 10,
  },
  viewServersText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  primary: {
    alignItems: "center",
    borderRadius: 15,
    flexDirection: "row",
    gap: 9,
    justifyContent: "center",
    marginTop: 18,
    minHeight: 52,
  },
  primaryText: {
    color: "#fff",
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "900",
    textAlign: "center",
  },
  stage: {
    alignItems: "center",
    borderRadius: 12,
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    padding: 11,
  },
  stageText: { flex: 1, fontSize: 11, fontWeight: "800" },
  footnote: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginHorizontal: 10,
    marginTop: 15,
    textAlign: "center",
  },
  headerCopy: { flex: 1 },
  eyebrow: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.4,
    marginBottom: 3,
  },
  headerBadge: {
    alignItems: "center",
    borderRadius: 14,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  tabs: {
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    marginBottom: 14,
    padding: 5,
  },
  tab: {
    alignItems: "center",
    borderRadius: 12,
    flex: 1,
    minHeight: 58,
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  tabText: { fontSize: 12, fontWeight: "900", marginTop: 2 },
  tabHint: { fontSize: 10, fontWeight: "700", marginTop: 1 },
  actionGrid: { flexDirection: "row", gap: 9, marginTop: 14 },
  actionCompact: {
    alignItems: "center",
    borderRadius: 15,
    flex: 1,
    gap: 6,
    justifyContent: "center",
    minHeight: 70,
    paddingHorizontal: 6,
  },
  actionCompactText: {
    color: "#fff",
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "900",
    textAlign: "center",
  },
  subscriptionPanel: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: 1,
    marginTop: 7,
    padding: 20,
  },
  subscriptionEyebrow: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 12,
  },
  fullWidthAction: {
    alignSelf: "stretch",
    paddingHorizontal: 16,
    width: "100%",
  },
  subscriptionOrb: {
    alignItems: "center",
    borderRadius: 20,
    height: 68,
    justifyContent: "center",
    width: 68,
  },
  subscriptionTitle: {
    fontSize: 18,
    fontWeight: "900",
    marginTop: 15,
    textAlign: "center",
  },
  subscriptionBody: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 7,
    textAlign: "center",
  },
  subscriptionFeatures: { alignSelf: "stretch", gap: 10, marginTop: 20 },
  subscriptionFeature: { alignItems: "center", flexDirection: "row", gap: 10 },
  subscriptionFeatureText: { fontSize: 11, fontWeight: "800" },
  secondaryAction: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 10,
    minHeight: 46,
    justifyContent: "center",
    width: "100%",
  },
  secondaryActionText: { fontSize: 11, fontWeight: "900" },
  pressed: { opacity: 0.74, transform: [{ scale: 0.98 }] },
});
