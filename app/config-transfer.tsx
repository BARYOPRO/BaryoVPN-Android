import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { useVpn } from "@/lib/vpn/VpnProvider";
import { baryoVpnTransferRequiresPassword } from "@/lib/vpn/backup";

type ResultState = { tone: "success" | "error" | "info"; title: string; message: string };

export default function ConfigTransferScreen() {
  const colors = useColors();
  const { exportConfigTransfer, importConfigTransfer } = useVpn();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [pendingEncoded, setPendingEncoded] = useState<string | null>(null);
  const [passwordPromptOpen, setPasswordPromptOpen] = useState(false);
  const [result, setResult] = useState<ResultState | null>(null);

  const showError = (title: string, error: unknown) => setResult({
    tone: "error",
    title,
    message: error instanceof Error ? error.message : "The operation could not be completed.",
  });

  const runExport = async () => {
    const trimmedPassword = password.trim();
    if (trimmedPassword.length > 0 && trimmedPassword.length < 8) {
      setResult({ tone: "error", title: "Password is too short", message: "Leave the password empty for a normal .baryovpn file, or use at least 8 characters for encryption." });
      return;
    }
    try {
      setBusy("export");
      const encoded = await exportConfigTransfer(trimmedPassword || undefined);
      const uri = `${FileSystem.cacheDirectory}baryo-config-${Date.now()}.baryovpn`;
      await FileSystem.writeAsStringAsync(uri, encoded);
      if (!(await Sharing.isAvailableAsync())) throw new Error("Android sharing is unavailable on this device.");
      await Sharing.shareAsync(uri, { dialogTitle: "Export BaryoVPN configuration", mimeType: "application/octet-stream", UTI: "public.data" });
    } catch (error) {
      showError("Export failed", error);
    } finally {
      setBusy(null);
    }
  };

  const applyImport = async (encoded: string, suppliedPassword = password) => {
    try {
      setBusy("import");
      const count = await importConfigTransfer(encoded, suppliedPassword.trim() || undefined);
      setResult({ tone: "success", title: "Import complete", message: `${count} configuration${count === 1 ? "" : "s"} imported successfully. Profiles and subscriptions are now available without restarting the app.` });
    } catch (error) {
      showError("Import failed", error);
    } finally {
      setBusy(null);
      setPendingEncoded(null);
    }
  };

  const runImport = async () => {
    try {
      setBusy("import");
      const picked = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      if (!asset.name.toLowerCase().endsWith(".baryovpn")) throw new Error("Choose a .baryovpn configuration file.");
      const encoded = (await FileSystem.readAsStringAsync(asset.uri)).trim();
      setBusy(null);
      if (baryoVpnTransferRequiresPassword(encoded) && !password.trim()) {
        setPendingEncoded(encoded);
        setPasswordPromptOpen(true);
        return;
      }
      await applyImport(encoded);
    } catch (error) {
      setBusy(null);
      showError("Import failed", error);
    }
  };

  const closeResult = () => {
    const shouldGoBack = result?.tone === "success";
    setResult(null);
    if (shouldGoBack) router.back();
  };

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]} className="flex-1">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close configuration transfer" onPress={() => router.back()} style={({ pressed }) => [styles.close, { backgroundColor: colors.surface, borderColor: colors.border }, pressed && styles.pressed]}>
            <MaterialIcons name="arrow-back" size={20} color={colors.foreground} />
          </Pressable>
          <View style={styles.headerCopy}><Text style={[styles.eyebrow, { color: colors.primary }]}>SECURE TRANSFER</Text><Text style={[styles.title, { color: colors.foreground }]}>Config exchange</Text></View>
          <View style={styles.headerSpacer} />
        </View>
        <View style={[styles.hero, { backgroundColor: `${colors.primary}10`, borderColor: `${colors.primary}35` }]}>
          <View style={[styles.heroIcon, { backgroundColor: `${colors.primary}18` }]}><MaterialIcons name="swap-vert" size={27} color={colors.primary} /></View>
          <View style={styles.heroCopy}><Text style={[styles.heroTitle, { color: colors.foreground }]}>BaryoVPN package</Text><Text style={[styles.heroBody, { color: colors.muted }]}>Only server configurations and subscription sources are included. App settings, appearance and diagnostics are never included.</Text></View>
        </View>
        <View style={[styles.securityCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialIcons name="verified-user" size={20} color={colors.success} /><View style={styles.securityCopy}><Text style={[styles.securityTitle, { color: colors.foreground }]}>Password optional</Text><Text style={[styles.securityBody, { color: colors.muted }]}>Leave it empty for a normal transfer, or use at least 8 characters to encrypt the .baryovpn file.</Text></View>
        </View>
        <Text style={[styles.label, { color: colors.foreground }]}>File password (optional)</Text>
        <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="Leave empty or use 8+ characters" placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground }]} />
        <Text style={[styles.hint, { color: colors.muted }]}>Password-protected files ask for their password during import. Unprotected files open directly.</Text>
        <View style={styles.actionsHeader}><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Choose an action</Text><Text style={[styles.sectionMeta, { color: colors.muted }]}>.baryovpn</Text></View>
        <View style={styles.actions}>
          <Pressable disabled={Boolean(busy)} onPress={() => void runExport()} style={({ pressed }) => [styles.action, { backgroundColor: colors.primary, borderColor: colors.primary }, busy && styles.disabled, pressed && styles.pressed]}>
            {busy === "export" ? <ActivityIndicator color="#fff" /> : <MaterialIcons name="file-upload" size={23} color="#fff" />}<Text style={styles.actionTitle}>Export</Text><Text style={styles.actionBody}>Password optional</Text>
          </Pressable>
          <Pressable disabled={Boolean(busy)} onPress={() => void runImport()} style={({ pressed }) => [styles.action, { backgroundColor: colors.surface, borderColor: colors.primary }, busy && styles.disabled, pressed && styles.pressed]}>
            {busy === "import" ? <ActivityIndicator color={colors.primary} /> : <MaterialIcons name="file-download" size={23} color={colors.primary} />}<Text style={[styles.actionTitle, { color: colors.foreground }]}>Import</Text><Text style={[styles.actionBody, { color: colors.muted }]}>Auto-detects password</Text>
          </Pressable>
        </View>
        <View style={[styles.note, { backgroundColor: `${colors.warning}0D`, borderColor: `${colors.warning}35` }]}><MaterialIcons name="info-outline" size={18} color={colors.warning} /><Text style={[styles.noteText, { color: colors.muted }]}>This tool is separate from the full encrypted backup in Settings. Existing profiles are kept; imported profiles are added as new entries.</Text></View>
      </ScrollView>

      <Modal visible={passwordPromptOpen} transparent animationType="fade" onRequestClose={() => setPasswordPromptOpen(false)}>
        <View style={styles.modalBackdrop}><View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.dialogIcon, { backgroundColor: `${colors.warning}18` }]}><MaterialIcons name="lock" size={23} color={colors.warning} /></View>
          <Text style={[styles.dialogTitle, { color: colors.foreground }]}>Password-protected file</Text>
          <Text style={[styles.dialogBody, { color: colors.muted }]}>This .baryovpn file is encrypted. Enter its password to continue importing.</Text>
          <TextInput autoFocus value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="File password" placeholderTextColor={colors.muted} style={[styles.dialogInput, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
          <View style={styles.dialogActions}>
            <Pressable onPress={() => { setPasswordPromptOpen(false); setPendingEncoded(null); }} style={({ pressed }) => [styles.dialogButton, { borderColor: colors.border }, pressed && styles.pressed]}><Text style={[styles.dialogButtonText, { color: colors.muted }]}>Cancel</Text></Pressable>
            <Pressable onPress={() => { if (pendingEncoded) void applyImport(pendingEncoded, password); setPasswordPromptOpen(false); }} style={({ pressed }) => [styles.dialogButton, { backgroundColor: colors.primary, borderColor: colors.primary }, pressed && styles.pressed]}><Text style={[styles.dialogButtonText, { color: "#fff" }]}>Import file</Text></Pressable>
          </View>
        </View></View>
      </Modal>

      <Modal visible={Boolean(result)} transparent animationType="fade" onRequestClose={closeResult}>
        <View style={styles.modalBackdrop}><View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.dialogIcon, { backgroundColor: `${result?.tone === "success" ? colors.success : result?.tone === "error" ? colors.error : colors.primary}18` }]}><MaterialIcons name={result?.tone === "success" ? "check-circle" : result?.tone === "error" ? "error-outline" : "info-outline"} size={25} color={result?.tone === "success" ? colors.success : result?.tone === "error" ? colors.error : colors.primary} /></View>
          <Text style={[styles.dialogTitle, { color: colors.foreground }]}>{result?.title}</Text><Text style={[styles.dialogBody, { color: colors.muted }]}>{result?.message}</Text>
          <Pressable onPress={closeResult} style={({ pressed }) => [styles.dialogPrimary, { backgroundColor: colors.primary }, pressed && styles.pressed]}><Text style={styles.dialogPrimaryText}>Done</Text></Pressable>
        </View></View>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 36 }, header: { alignItems: "center", flexDirection: "row", gap: 12, marginBottom: 24, paddingTop: 4 }, close: { alignItems: "center", borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, height: 44, justifyContent: "center", width: 44 }, headerCopy: { flex: 1, minWidth: 0 }, headerSpacer: { width: 44 }, eyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.5 }, title: { fontSize: 19, fontWeight: "900", letterSpacing: -0.5, marginTop: 3 }, hero: { alignItems: "center", borderRadius: 22, borderWidth: 1, flexDirection: "row", gap: 13, padding: 16 }, heroIcon: { alignItems: "center", borderRadius: 16, height: 50, justifyContent: "center", width: 50 }, heroCopy: { flex: 1, minWidth: 0 }, heroTitle: { fontSize: 15, fontWeight: "900" }, heroBody: { fontSize: 11, lineHeight: 17, marginTop: 5 }, securityCard: { alignItems: "center", borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 10, marginTop: 14, padding: 13 }, securityCopy: { flex: 1, minWidth: 0 }, securityTitle: { fontSize: 12, fontWeight: "900" }, securityBody: { fontSize: 11, lineHeight: 15, marginTop: 3 }, label: { fontSize: 12, fontWeight: "900", marginTop: 23 }, input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, fontSize: 13, marginTop: 9, paddingHorizontal: 13, paddingVertical: 13 }, hint: { fontSize: 11, lineHeight: 15, marginTop: 7 }, actionsHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 27 }, sectionTitle: { fontSize: 15, fontWeight: "900" }, sectionMeta: { fontSize: 11, fontWeight: "900", letterSpacing: 0.8 }, actions: { flexDirection: "row", gap: 10, marginTop: 11 }, action: { borderRadius: 18, borderWidth: 1, flex: 1, minHeight: 116, padding: 14 }, actionTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "900", marginTop: 11 }, actionBody: { color: "#FFFFFFB8", fontSize: 11, lineHeight: 15, marginTop: 5 }, note: { alignItems: "flex-start", borderRadius: 15, borderWidth: 1, flexDirection: "row", gap: 9, marginTop: 18, padding: 12 }, noteText: { flex: 1, fontSize: 11, lineHeight: 16 }, modalBackdrop: { alignItems: "center", backgroundColor: "#07111FCC", flex: 1, justifyContent: "center", padding: 20 }, dialog: { borderRadius: 24, borderWidth: 1, maxWidth: 420, padding: 20, width: "100%" }, dialogIcon: { alignItems: "center", borderRadius: 16, height: 48, justifyContent: "center", width: 48 }, dialogTitle: { fontSize: 18, fontWeight: "900", marginTop: 15 }, dialogBody: { fontSize: 11, lineHeight: 17, marginTop: 7 }, dialogInput: { borderRadius: 13, borderWidth: 1, fontSize: 13, marginTop: 16, paddingHorizontal: 13, paddingVertical: 12 }, dialogActions: { flexDirection: "row", gap: 10, marginTop: 18 }, dialogButton: { alignItems: "center", borderRadius: 12, borderWidth: 1, flex: 1, justifyContent: "center", minHeight: 44, paddingHorizontal: 10 }, dialogButtonText: { fontSize: 11, fontWeight: "900" }, dialogPrimary: { alignItems: "center", borderRadius: 13, justifyContent: "center", marginTop: 19, minHeight: 46, paddingHorizontal: 14 }, dialogPrimaryText: { color: "#fff", fontSize: 12, fontWeight: "900" }, disabled: { opacity: 0.55 }, pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
});
