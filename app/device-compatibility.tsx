import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScreenContainer } from '@/components/screen-container';
import { useColors } from '@/hooks/use-colors';
import { useVpn } from '@/lib/vpn/VpnProvider';
import BaryoVpnNative from '@/modules/baryo-vpn-native/src/BaryoVpnNativeModule';
import type { DeviceDiagnostics } from '@/modules/baryo-vpn-native/src/BaryoVpnNative.types';

type Check = { label: string; detail: string; ok: boolean; action?: string };

const guidanceFor = (manufacturer: string) => {
  const brand = manufacturer.toLowerCase();
  if (brand.includes('xiaomi') || brand.includes('redmi') || brand.includes('poco')) return 'Open Settings → Apps → Baryo VPN → Autostart, enable it, then set Battery to No restrictions.';
  if (brand.includes('huawei') || brand.includes('honor')) return 'Open App launch, set Baryo VPN to Manage manually, enable Auto-launch and Run in background, then disable battery optimization.';
  if (brand.includes('samsung')) return 'Open Battery → Background usage limits, remove Baryo VPN from sleeping apps, and allow background activity.';
  if (brand.includes('oppo') || brand.includes('realme')) return 'Allow Auto-launch and background activity for Baryo VPN, then set battery usage to Unrestricted.';
  if (brand.includes('oneplus')) return 'Allow Auto-launch and set Baryo VPN battery usage to Unrestricted; avoid clearing it from Recents.';
  if (brand.includes('google')) return 'Android usually permits the service after VPN approval; allow notifications and remove battery restrictions for reliable boot start.';
  return 'If Start on boot does not run, allow Auto-start/background activity and set battery usage to Unrestricted in your device settings.';
};

function CheckRow({ item, colors }: { item: Check; colors: ReturnType<typeof useColors> }) {
  return <View style={[styles.checkRow, { borderBottomColor: colors.border }]}><View style={[styles.checkIcon, { backgroundColor: item.ok ? `${colors.success}18` : `${colors.warning}18` }]}><MaterialIcons name={item.ok ? 'check-circle' : 'info-outline'} size={20} color={item.ok ? colors.success : colors.warning} /></View><View style={styles.copy}><Text style={[styles.checkLabel, { color: colors.foreground }]}>{item.label}</Text><Text style={[styles.checkDetail, { color: colors.muted }]}>{item.detail}</Text></View></View>;
}

export default function DeviceCompatibilityScreen() {
  const colors = useColors();
  const router = useRouter();
  const { openAndroidVpnSettings, requestBatteryOptimizationExemption } = useVpn();
  const [diagnostics, setDiagnostics] = useState<DeviceDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (Platform.OS === 'web') throw new Error('Device diagnostics are available in the Android release build.');
      setDiagnostics(await BaryoVpnNative.getDeviceDiagnosticsAsync());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to read Android compatibility status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const checks = useMemo<Check[]>(() => diagnostics ? [
    { label: 'VPN approval', detail: diagnostics.vpnPermissionGranted ? 'Android VPN permission is granted.' : 'Approve the Android VPN permission before connecting.', ok: diagnostics.vpnPermissionGranted },
    { label: 'Notifications', detail: diagnostics.notificationsEnabled ? 'Foreground connection notifications are enabled.' : 'Enable notifications so Android can keep the foreground VPN service visible.', ok: diagnostics.notificationsEnabled },
    { label: 'Battery policy', detail: diagnostics.batteryOptimizationIgnored ? 'Battery optimization will not normally stop the service.' : 'Battery optimization may stop background VPN work.', ok: diagnostics.batteryOptimizationIgnored },
    { label: 'Start on boot', detail: diagnostics.startOnBootEnabled ? (diagnostics.bootProfileReady ? 'Enabled with a valid saved profile.' : 'Enabled, but the saved profile/options are incomplete.') : 'Disabled. Enable it from Settings after selecting a default server.', ok: diagnostics.startOnBootEnabled && diagnostics.bootProfileReady },
  ] : [], [diagnostics]);

  return <ScreenContainer edges={['top', 'left', 'right', 'bottom']}><ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}><Pressable onPress={() => router.back()} style={styles.back}><MaterialIcons name="arrow-back" size={20} color={colors.primary} /><Text style={[styles.backText, { color: colors.primary }]}>Settings</Text></Pressable><Text style={[styles.eyebrow, { color: colors.primary }]}>ANDROID DIAGNOSTICS</Text><Text style={[styles.title, { color: colors.foreground }]}>Device Compatibility</Text><Text style={[styles.subtitle, { color: colors.muted }]}>A live readiness check for VPN permission, notifications, battery policy and Start on boot.</Text>{loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={[styles.loadingText, { color: colors.muted }]}>Checking this device…</Text></View> : error ? <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}><MaterialIcons name="error-outline" size={28} color={colors.warning} /><Text style={[styles.cardTitle, { color: colors.foreground }]}>Diagnostics unavailable</Text><Text style={[styles.cardBody, { color: colors.muted }]}>{error}</Text></View> : <><View style={[styles.deviceCard, { backgroundColor: colors.primary }]}><View style={styles.deviceIcon}><MaterialIcons name="smartphone" size={26} color={colors.primary} /></View><View style={styles.copy}><Text style={styles.deviceName}>{diagnostics?.manufacturer} {diagnostics?.model}</Text><Text style={styles.deviceMeta}>Android {diagnostics?.androidVersion} · API {diagnostics?.apiLevel}</Text></View></View><View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>{checks.map((item) => <CheckRow key={item.label} item={item} colors={colors} />)}</View><View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}><Text style={[styles.cardEyebrow, { color: colors.primary }]}>BRAND GUIDANCE</Text><Text style={[styles.cardTitle, { color: colors.foreground }]}>{diagnostics ? `${diagnostics.manufacturer} background reliability` : 'Background reliability'}</Text><Text style={[styles.cardBody, { color: colors.muted }]}>{diagnostics ? guidanceFor(diagnostics.manufacturer) : ''}</Text><Pressable onPress={() => void requestBatteryOptimizationExemption()} style={[styles.action, { backgroundColor: `${colors.primary}14` }]}><MaterialIcons name="battery-charging-full" size={18} color={colors.primary} /><Text style={[styles.actionText, { color: colors.primary }]}>Open battery approval</Text></Pressable><Pressable onPress={() => void openAndroidVpnSettings()} style={[styles.action, { backgroundColor: `${colors.primary}14` }]}><MaterialIcons name="vpn-key" size={18} color={colors.primary} /><Text style={[styles.actionText, { color: colors.primary }]}>Open Android VPN settings</Text></Pressable></View></>}<Pressable onPress={() => void refresh()} style={[styles.refresh, { backgroundColor: colors.primary }]}><MaterialIcons name="refresh" size={19} color="#fff" /><Text style={styles.refreshText}>Refresh diagnostics</Text></Pressable><Text style={[styles.note, { color: colors.muted }]}>Baryo VPN can read these Android statuses, but device manufacturers may still apply their own background policies. No configuration or personal data is uploaded.</Text></ScrollView></ScreenContainer>;
}

const styles = StyleSheet.create({ content: { padding: 20, paddingBottom: 34 }, back: { alignItems: 'center', flexDirection: 'row', gap: 6, marginBottom: 18 }, backText: { fontSize: 12, fontWeight: '800' }, eyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.5 }, title: { fontSize: 20, fontWeight: '900', letterSpacing: -0.8, marginTop: 4 }, subtitle: { fontSize: 11, fontWeight: '600', lineHeight: 17, marginTop: 7 }, loading: { alignItems: 'center', paddingVertical: 48 }, loadingText: { fontSize: 11, fontWeight: '700', marginTop: 10 }, deviceCard: { alignItems: 'center', borderRadius: 22, flexDirection: 'row', gap: 12, marginTop: 20, padding: 16 }, deviceIcon: { alignItems: 'center', backgroundColor: '#ffffff', borderRadius: 16, height: 52, justifyContent: 'center', width: 52 }, deviceName: { color: '#fff', fontSize: 15, fontWeight: '900' }, deviceMeta: { color: '#ffffffCC', fontSize: 11, fontWeight: '700', marginTop: 4 }, card: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, marginTop: 14, overflow: 'hidden', padding: 15 }, checkRow: { alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 11, paddingVertical: 12 }, checkIcon: { alignItems: 'center', borderRadius: 12, height: 36, justifyContent: 'center', width: 36 }, copy: { flex: 1 }, checkLabel: { fontSize: 12, fontWeight: '900' }, checkDetail: { fontSize: 11, fontWeight: '600', lineHeight: 15, marginTop: 3 }, cardEyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }, cardTitle: { fontSize: 15, fontWeight: '900', marginTop: 7 }, cardBody: { fontSize: 11, fontWeight: '600', lineHeight: 17, marginTop: 6 }, action: { alignItems: 'center', borderRadius: 13, flexDirection: 'row', gap: 8, marginTop: 12, padding: 12 }, actionText: { fontSize: 11, fontWeight: '900' }, refresh: { alignItems: 'center', borderRadius: 15, flexDirection: 'row', gap: 8, justifyContent: 'center', marginTop: 16, padding: 14 }, refreshText: { color: '#fff', fontSize: 12, fontWeight: '900' }, note: { fontSize: 11, fontWeight: '600', lineHeight: 16, marginTop: 16, textAlign: 'center' } });
