import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { router } from 'expo-router';
import { Component, type ErrorInfo, type ReactNode, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { ScreenContainer } from '@/components/screen-container';
import { useColors } from '@/hooks/use-colors';
import { useVpn } from '@/lib/vpn/VpnProvider';
import type { NetworkPolicy, ProtectedSharePolicy } from '@/lib/vpn/types';

const policies: { value: NetworkPolicy; label: string }[] = [
  { value: 'all', label: 'All networks' },
  { value: 'wifi-only', label: 'Wi‑Fi only' },
  { value: 'mobile-only', label: 'Mobile data only' },
  { value: 'manual', label: 'Manual / offline' },
];
const quotaPresets = [
  { value: '100', label: '100 MB' },
  { value: '1024', label: '1 GB' },
  { value: '5120', label: '5 GB' },
  { value: '', label: 'No limit' },
];

function BackupContent() {
  const colors = useColors();
  const { exportBackup, importBackup } = useVpn();
  const [password, setPassword] = useState('');
  const [encrypt, setEncrypt] = useState(false);
  const [protectedShare, setProtectedShare] = useState(false);
  const [allowReexport, setAllowReexport] = useState(false);
  const [adTitle, setAdTitle] = useState('');
  const [adBody, setAdBody] = useState('');
  const [adLink, setAdLink] = useState('');
  const [expiryEnabled, setExpiryEnabled] = useState(false);
  const [expiryDate, setExpiryDate] = useState(() => { const value = new Date(); value.setDate(value.getDate() + 30); value.setHours(23, 59, 0, 0); return value; });
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [quotaMbText, setQuotaMbText] = useState('');
  const [policy, setPolicy] = useState<NetworkPolicy>('all');
  const [busy, setBusy] = useState(false);
  const [passwordPromptVisible, setPasswordPromptVisible] = useState(false);
  const [pendingEncoded, setPendingEncoded] = useState('');
  const [importPassword, setImportPassword] = useState('');

  const formattedDate = expiryDate.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const formattedTime = expiryDate.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const onDateChange = (event: DateTimePickerEvent, value?: Date) => { setShowDatePicker(false); if (event.type === 'set' && value) setExpiryDate((current) => { const next = new Date(current); next.setFullYear(value.getFullYear(), value.getMonth(), value.getDate()); return next; }); };
  const onTimeChange = (event: DateTimePickerEvent, value?: Date) => { setShowTimePicker(false); if (event.type === 'set' && value) setExpiryDate((current) => { const next = new Date(current); next.setHours(value.getHours(), value.getMinutes(), 0, 0); return next; }); };

  const runExport = async () => {
    if ((encrypt || protectedShare) && password.length < 8) return Alert.alert('Password required', 'Use at least 8 characters for an encrypted or protected share.');
    try {
      setBusy(true);
      const parsedQuotaMb = quotaMbText.trim() ? Number(quotaMbText.trim().replace(',', '.')) : NaN;
      if (protectedShare && quotaMbText.trim() && (!Number.isFinite(parsedQuotaMb) || parsedQuotaMb <= 0)) throw new Error('Choose a valid data quota greater than zero.');
      if (protectedShare && expiryEnabled && expiryDate.getTime() <= Date.now()) throw new Error('Choose a future expiration date and time.');
      const protectedPolicy: ProtectedSharePolicy | undefined = protectedShare ? { locked: true, networkPolicy: policy, allowEditing: false, allowTransportEditing: false, allowSettingsEditing: false, allowReexport, ...(expiryEnabled ? { expiresAt: expiryDate.getTime() } : {}), ...(Number.isFinite(parsedQuotaMb) ? { quotaBytes: Math.floor(parsedQuotaMb * 1024 * 1024), consumedBytes: 0 } : {}), ...(adTitle.trim() ? { adTitle: adTitle.trim() } : {}), ...(adBody.trim() ? { adBody: adBody.trim() } : {}), ...(adLink.trim() ? { adLink: adLink.trim() } : {}) } : undefined;
      const encoded = await exportBackup((encrypt || protectedShare) ? password : undefined, undefined, policy, protectedPolicy);
      const uri = `${FileSystem.cacheDirectory}baryo-backup-${Date.now()}.baryo`;
      await FileSystem.writeAsStringAsync(uri, encoded);
      if (!(await Sharing.isAvailableAsync())) throw new Error('Android sharing is unavailable on this device.');
      await Sharing.shareAsync(uri, { dialogTitle: 'Share Baryo profile backup', mimeType: 'application/octet-stream' });
    } catch (error) { Alert.alert('Export failed', error instanceof Error ? error.message : 'Unable to export backup.'); }
    finally { setBusy(false); }
  };

  const restore = async (encoded: string, suppliedPassword: string) => {
    try { setBusy(true); const count = await importBackup(encoded, suppliedPassword); setPasswordPromptVisible(false); setPendingEncoded(''); setImportPassword(''); Alert.alert('Backup restored', `${count} profile${count === 1 ? '' : 's'} restored.`, [{ text: 'OK', onPress: () => router.back() }]); }
    catch (error) { Alert.alert('Import failed', error instanceof Error ? error.message : 'Invalid backup or wrong password.'); }
    finally { setBusy(false); }
  };
  const runImport = async () => {
    try { const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false }); if (result.canceled) return; const encoded = (await FileSystem.readAsStringAsync(result.assets[0].uri)).trim(); if (encoded.startsWith('BARYO-ENC-V1\\n')) { setPendingEncoded(encoded); setImportPassword(''); setPasswordPromptVisible(true); return; } await restore(encoded, ''); }
    catch (error) { Alert.alert('Import failed', error instanceof Error ? error.message : 'Invalid backup file.'); }
  };

  return <ScreenContainer edges={['top', 'bottom', 'left', 'right']} className="flex-1">
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
      <View style={styles.header}><Pressable onPress={() => router.back()} style={({ pressed }) => [styles.close, { backgroundColor: colors.surface, borderColor: colors.border }, pressed && styles.pressed]}><Text style={[styles.closeText, { color: colors.foreground }]}>×</Text></Pressable><Text style={[styles.title, { color: colors.foreground }]}>Profile Backup</Text><View style={{ width: 42 }} /></View>
      <View style={[styles.hero, { backgroundColor: `${colors.primary}12`, borderColor: colors.border }]}><Text style={[styles.heroTitle, { color: colors.foreground }]}>Choose how to export</Text><Text style={[styles.heroText, { color: colors.muted }]}>Create a normal backup or a protected share with a locked network rule, expiry, data limit and recipient message.</Text></View>
      <Text style={[styles.label, { color: colors.foreground }]}>Network rule in exported profiles</Text>
      <View style={styles.policyGrid}>{policies.map((item) => <Pressable key={item.value} onPress={() => setPolicy(item.value)} style={({ pressed }) => [styles.policy, { borderColor: policy === item.value ? colors.primary : colors.border, backgroundColor: policy === item.value ? `${colors.primary}18` : colors.surface }, pressed && styles.pressed]}><Text style={[styles.policyText, { color: policy === item.value ? colors.primary : colors.foreground }]}>{item.label}</Text></Pressable>)}</View>
      <View style={[styles.encryptRow, { backgroundColor: colors.surface, borderColor: colors.border }]}><View style={styles.copy}><Text style={[styles.encryptTitle, { color: colors.foreground }]}>Protected share</Text><Text style={[styles.encryptBody, { color: colors.muted }]}>{protectedShare ? 'Advanced lock, expiry, quota and password are active.' : 'Off — use a normal editable backup.'}</Text></View><Switch value={protectedShare} onValueChange={(value) => { setProtectedShare(value); if (value) setEncrypt(true); }} trackColor={{ false: colors.border, true: `${colors.primary}80` }} thumbColor={protectedShare ? colors.primary : colors.muted} /></View>
      {protectedShare && <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Protected share controls</Text>
        <Text style={[styles.sectionHint, { color: colors.muted }]}>Every active control below is embedded in the encrypted share. The recipient cannot edit these settings in Baryo VPN.</Text>
        <TextInput value={adTitle} onChangeText={setAdTitle} placeholder="Message title, e.g. Official group" placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
        <TextInput value={adBody} onChangeText={setAdBody} multiline placeholder="Advertisement or group description" placeholderTextColor={colors.muted} style={[styles.input, styles.messageInput, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
        <TextInput value={adLink} onChangeText={setAdLink} autoCapitalize="none" keyboardType="url" placeholder="Optional link, e.g. https://t.me/..." placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
        <View style={[styles.settingRow, { borderTopColor: colors.border }]}><View style={styles.copy}><Text style={[styles.encryptTitle, { color: colors.foreground }]}>Expiration date and time</Text><Text style={[styles.encryptBody, { color: colors.muted }]}>{expiryEnabled ? `${formattedDate} · ${formattedTime}` : 'No expiration limit'}</Text></View><Switch value={expiryEnabled} onValueChange={setExpiryEnabled} trackColor={{ false: colors.border, true: `${colors.primary}80` }} thumbColor={expiryEnabled ? colors.primary : colors.muted} /></View>
        {expiryEnabled && <View style={styles.pickerRow}><Pressable onPress={() => setShowDatePicker(true)} style={({ pressed }) => [styles.pickerButton, { borderColor: colors.border, backgroundColor: colors.background }, pressed && styles.pressed]}><Text style={[styles.pickerLabel, { color: colors.muted }]}>Date</Text><Text style={[styles.pickerValue, { color: colors.foreground }]}>{formattedDate}</Text></Pressable><Pressable onPress={() => setShowTimePicker(true)} style={({ pressed }) => [styles.pickerButton, { borderColor: colors.border, backgroundColor: colors.background }, pressed && styles.pressed]}><Text style={[styles.pickerLabel, { color: colors.muted }]}>Time</Text><Text style={[styles.pickerValue, { color: colors.foreground }]}>{formattedTime}</Text></Pressable></View>}
        {showDatePicker && <DateTimePicker value={expiryDate} mode="date" display="calendar" minimumDate={new Date()} onChange={onDateChange} />}
        {showTimePicker && <DateTimePicker value={expiryDate} mode="time" display="clock" onChange={onTimeChange} />}
        <Text style={[styles.subLabel, { color: colors.foreground }]}>Data quota</Text><Text style={[styles.sectionHint, { color: colors.muted }]}>Upload + download combined. Select a preset or enter MB.</Text><View style={styles.presetGrid}>{quotaPresets.map((item) => <Pressable key={item.label} onPress={() => setQuotaMbText(item.value)} style={({ pressed }) => [styles.preset, { borderColor: quotaMbText === item.value ? colors.primary : colors.border, backgroundColor: quotaMbText === item.value ? `${colors.primary}18` : colors.background }, pressed && styles.pressed]}><Text style={[styles.presetText, { color: quotaMbText === item.value ? colors.primary : colors.foreground }]}>{item.label}</Text></Pressable>)}</View><TextInput value={quotaMbText} onChangeText={(value) => setQuotaMbText(value.replace(/[^0-9.,]/g, ''))} keyboardType="decimal-pad" placeholder="Custom quota in MB" placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
        <View style={[styles.settingRow, { borderTopColor: colors.border }]}><View style={styles.copy}><Text style={[styles.encryptTitle, { color: colors.foreground }]}>Allow re-export</Text><Text style={[styles.encryptBody, { color: colors.muted }]}>Off means the recipient cannot export this protected profile again.</Text></View><Switch value={allowReexport} onValueChange={setAllowReexport} trackColor={{ false: colors.border, true: `${colors.primary}80` }} thumbColor={allowReexport ? colors.primary : colors.muted} /></View>
      </View>}
      {(encrypt || protectedShare) && <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="Password (8+ characters)" placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground }]} />}
      {!protectedShare && <View style={[styles.encryptRow, { backgroundColor: colors.surface, borderColor: colors.border }]}><View style={styles.copy}><Text style={[styles.encryptTitle, { color: colors.foreground }]}>Password-protect backup</Text><Text style={[styles.encryptBody, { color: colors.muted }]}>{encrypt ? 'AES-GCM encrypted; password is required to restore.' : 'Off — export a normal readable Baryo backup.'}</Text></View><Switch value={encrypt} onValueChange={setEncrypt} trackColor={{ false: colors.border, true: `${colors.primary}80` }} thumbColor={encrypt ? colors.primary : colors.muted} /></View>}
      <Pressable disabled={busy} onPress={() => void runExport()} style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary }, busy && styles.disabled, pressed && styles.pressed]}><Text style={styles.primaryText}>{busy ? 'Working…' : `Export ${protectedShare ? 'protected share' : encrypt ? 'encrypted' : 'normal'} backup`}</Text></Pressable>
      <Pressable disabled={busy} onPress={() => void runImport()} style={({ pressed }) => [styles.secondary, { borderColor: colors.primary }, busy && styles.disabled, pressed && styles.pressed]}><Text style={[styles.secondaryText, { color: colors.primary }]}>Choose backup to import</Text></Pressable>
      <Text style={[styles.note, { color: colors.muted }]}>Protected shares are encrypted and locked inside the app. The recipient can use the profile but cannot edit its network, Transport, expiration or quota settings.</Text>
    </ScrollView>
    <Modal visible={passwordPromptVisible} transparent animationType="fade" onRequestClose={() => { setPasswordPromptVisible(false); setPendingEncoded(''); }}><Pressable style={styles.modalBackdrop} onPress={() => { setPasswordPromptVisible(false); setPendingEncoded(''); }}><Pressable onPress={() => undefined} style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}><Text style={[styles.modalTitle, { color: colors.foreground }]}>Encrypted backup</Text><Text style={[styles.modalBody, { color: colors.muted }]}>Enter the password for the file you selected.</Text><TextInput value={importPassword} onChangeText={setImportPassword} secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false} placeholder="Backup password" placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} /><View style={styles.modalActions}><Pressable onPress={() => { setPasswordPromptVisible(false); setPendingEncoded(''); }} style={styles.modalButton}><Text style={[styles.secondaryText, { color: colors.muted }]}>Cancel</Text></Pressable><Pressable disabled={busy || !importPassword} onPress={() => void restore(pendingEncoded, importPassword)} style={[styles.modalButton, { backgroundColor: colors.primary }, (busy || !importPassword) && styles.disabled]}><Text style={styles.primaryText}>Restore</Text></Pressable></View></Pressable></Pressable></Modal>
  </ScreenContainer>;
}

type BackupGuardState = { hasError: boolean };
class BackupRouteGuard extends Component<{ children: ReactNode }, BackupGuardState> {
  state: BackupGuardState = { hasError: false };
  static getDerivedStateFromError(): BackupGuardState { return { hasError: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('[Baryo VPN] Backup screen failed to render', error, info.componentStack); }
  render() { if (!this.state.hasError) return this.props.children; return <ScreenContainer className="flex-1"><View style={styles.fallback}><Text style={styles.fallbackTitle}>Backup is temporarily unavailable</Text><Text style={styles.fallbackText}>The backup screen encountered a recoverable display error. Your saved profiles were not changed.</Text><Pressable onPress={() => this.setState({ hasError: false })} style={styles.primary}><Text style={styles.primaryText}>Try again</Text></Pressable><Pressable onPress={() => router.back()} style={styles.secondary}><Text style={styles.secondaryText}>Go back</Text></Pressable></View></ScreenContainer>; }
}
export default function BackupScreen() { return <BackupRouteGuard><BackupContent /></BackupRouteGuard>; }

const styles = StyleSheet.create({ content: { padding: 20, paddingBottom: 42 }, header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }, close: { alignItems: 'center', borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, height: 42, justifyContent: 'center', width: 42 }, closeText: { fontSize: 20, fontWeight: '300', lineHeight: 29 }, title: { fontSize: 16, fontWeight: '900' }, hero: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, marginTop: 24, padding: 16 }, heroTitle: { fontSize: 14, fontWeight: '900' }, heroText: { fontSize: 11, fontWeight: '600', lineHeight: 17, marginTop: 8 }, label: { fontSize: 12, fontWeight: '800', marginTop: 23 }, policyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 9 }, policy: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 10 }, policyText: { fontSize: 11, fontWeight: '800' }, encryptRow: { alignItems: 'center', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 12, marginTop: 16, padding: 14 }, copy: { flex: 1 }, encryptTitle: { fontSize: 12, fontWeight: '900' }, encryptBody: { fontSize: 11, fontWeight: '600', lineHeight: 15, marginTop: 3 }, sectionCard: { borderRadius: 18, borderWidth: 1, marginTop: 18, padding: 14 }, sectionTitle: { fontSize: 13, fontWeight: '900' }, sectionHint: { fontSize: 11, fontWeight: '600', lineHeight: 15, marginTop: 5 }, input: { borderRadius: 13, borderWidth: 1, fontSize: 12, marginTop: 10, paddingHorizontal: 13, paddingVertical: 13 }, messageInput: { minHeight: 92, textAlignVertical: 'top' }, settingRow: { alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 12, marginTop: 15, paddingTop: 14 }, subLabel: { fontSize: 11, fontWeight: '900', marginTop: 18 }, pickerRow: { flexDirection: 'row', gap: 9, marginTop: 10 }, pickerButton: { borderRadius: 13, borderWidth: 1, flex: 1, padding: 12 }, pickerLabel: { fontSize: 10, fontWeight: '800' }, pickerValue: { fontSize: 12, fontWeight: '900', marginTop: 3 }, presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 9 }, preset: { borderRadius: 11, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 9 }, presetText: { fontSize: 11, fontWeight: '900' }, primary: { alignItems: 'center', borderRadius: 14, marginTop: 18, paddingVertical: 15 }, primaryText: { color: '#fff', fontSize: 12, fontWeight: '900' }, secondary: { alignItems: 'center', borderRadius: 14, borderWidth: 1, marginTop: 10, paddingVertical: 14 }, secondaryText: { fontSize: 12, fontWeight: '900' }, note: { fontSize: 11, fontWeight: '600', lineHeight: 16, marginTop: 17 }, modalBackdrop: { alignItems: 'center', backgroundColor: '#00000088', flex: 1, justifyContent: 'center', padding: 24 }, modalCard: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 18, width: '100%' }, modalTitle: { fontSize: 15, fontWeight: '900' }, modalBody: { fontSize: 11, fontWeight: '600', lineHeight: 16, marginTop: 6 }, modalActions: { flexDirection: 'row', gap: 9, justifyContent: 'flex-end', marginTop: 15 }, modalButton: { alignItems: 'center', borderRadius: 11, minWidth: 82, paddingHorizontal: 13, paddingVertical: 10 }, fallback: { flex: 1, justifyContent: 'center', padding: 24 }, fallbackTitle: { fontSize: 18, fontWeight: '900' }, fallbackText: { fontSize: 12, lineHeight: 17, marginTop: 8 }, disabled: { opacity: 0.55 }, pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] } });
