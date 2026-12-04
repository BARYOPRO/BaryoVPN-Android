import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScreenContainer } from '@/components/screen-container';
import { useColors } from '@/hooks/use-colors';
import { useVpn } from '@/lib/vpn/VpnProvider';
import { inspectProfile, scanConfigSecurity, type ProfileFinding } from '@/lib/vpn/profile-intelligence';
import { getSecureOutbound } from '@/lib/vpn/store';

type TlsDetails = { enabled: boolean; security: string; sni: string; fingerprint: string; alpn: string; allowInsecure: boolean; pin: string; verificationName: string };

function record(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function text(value: unknown): string { return typeof value === 'string' ? value : value == null ? '' : String(value); }

export default function ProfileInspectorScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { profiles, settings } = useVpn();
  const profile = profiles.find((item) => item.id === id);
  const [findings, setFindings] = useState<ProfileFinding[] | null>(null);
  const [details, setDetails] = useState<{ engine: string; transport: string; tls: string; usesUdp: boolean; tlsDetails: TlsDetails } | null>(null);

  useEffect(() => {
    let active = true;
    if (!profile) return () => { active = false; };
    void getSecureOutbound(profile.id).then((outbound) => {
      if (!active || !outbound) return;
      const candidate = { ...profile, outbound };
      const inspection = inspectProfile(candidate);
      const stream = record(outbound.streamSettings);
      const tls = record(stream.tlsSettings);
      const reality = record(stream.realitySettings);
      const security = text(stream.security).toLowerCase();
      setDetails({
        ...inspection,
        tlsDetails: {
          enabled: security === 'tls' || security === 'reality',
          security: security || 'none',
          sni: text(security === 'reality' ? reality.serverName : tls.serverName),
          fingerprint: text(security === 'reality' ? reality.fingerprint : tls.fingerprint),
          alpn: Array.isArray(tls.alpn) ? tls.alpn.map(text).join(', ') : '',
          allowInsecure: tls.allowInsecure === true,
          pin: text(tls.pinnedPeerCertSha256),
          verificationName: text(tls.verifyPeerCertByName),
        },
      });
      setFindings(scanConfigSecurity(candidate, settings));
    });
    return () => { active = false; };
  }, [profile, settings]);

  if (!profile) return <ScreenContainer className="flex-1"><View style={styles.center}><Text style={[styles.title, { color: colors.foreground }]}>Profile not found</Text><Pressable onPress={() => router.back()}><Text style={[styles.link, { color: colors.primary }]}>Go back</Text></Pressable></View></ScreenContainer>;
  const row = (label: string, value: string) => <View key={label} style={[styles.detail, { borderBottomColor: colors.border }]}><Text style={[styles.detailLabel, { color: colors.muted }]}>{label}</Text><Text style={[styles.detailValue, { color: colors.foreground }]} numberOfLines={3}>{value || 'Not set'}</Text></View>;

  return <ScreenContainer edges={['top', 'bottom', 'left', 'right']} className="flex-1"><ScrollView contentContainerStyle={styles.content}><View style={styles.header}><Pressable onPress={() => router.back()} style={[styles.back, { backgroundColor: colors.surface, borderColor: colors.border }]}><MaterialIcons name="arrow-back" size={21} color={colors.foreground} /></Pressable><View style={styles.flex}><Text style={[styles.title, { color: colors.foreground }]}>Profile Inspector</Text><Text style={[styles.subtitle, { color: colors.muted }]}>{profile.name}</Text></View></View>{!details ? <View style={styles.center}><ActivityIndicator color={colors.primary} /></View> : <><View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}><Text style={[styles.overline, { color: colors.primary }]}>EXECUTABLE CAPABILITY</Text>{[['Engine', details.engine.toUpperCase()], ['Protocol', profile.protocol.toUpperCase()], ['Transport', details.transport.toUpperCase()], ['Security', details.tls.toUpperCase()], ['UDP', details.usesUdp ? 'Required' : 'Not required']].map(([label, value]) => row(label, value))}</View><Text style={[styles.section, { color: colors.foreground }]}>TLS Inspector</Text><View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>{row('Certificate validation', details.tlsDetails.enabled ? (details.tlsDetails.allowInsecure ? 'Legacy flag · migrated at runtime' : 'Enabled') : 'Not applicable')}{row('Security layer', details.tlsDetails.security.toUpperCase())}{row('SNI / server name', details.tlsDetails.sni)}{row('uTLS fingerprint', details.tlsDetails.fingerprint)}{row('ALPN', details.tlsDetails.alpn)}{details.tlsDetails.pin ? row('Pinned certificate', 'Configured') : null}{details.tlsDetails.verificationName ? row('Verification name', details.tlsDetails.verificationName) : null}</View>{details.tlsDetails.allowInsecure && <View style={[styles.warning, { backgroundColor: `${colors.warning}16`, borderColor: `${colors.warning}45` }]}><MaterialIcons name="warning-amber" size={21} color={colors.warning} /><Text style={[styles.findingText, { color: colors.foreground }]}>This profile contains a legacy Allow Insecure flag. Current Xray does not accept that field; BaryoVPN migrates it to SNI/name verification at runtime. Add a PCS certificate pin for a private or self-signed certificate.</Text></View>}<Text style={[styles.section, { color: colors.foreground }]}>Security scan</Text>{findings?.length ? findings.map((finding) => <View key={`${finding.code}-${finding.message}`} style={[styles.finding, { backgroundColor: finding.severity === 'error' ? `${colors.error}14` : finding.severity === 'warning' ? `${colors.warning}14` : `${colors.primary}12` }]}><MaterialIcons name={finding.severity === 'error' ? 'error-outline' : finding.severity === 'warning' ? 'warning-amber' : 'info-outline'} size={20} color={finding.severity === 'error' ? colors.error : finding.severity === 'warning' ? colors.warning : colors.primary} /><Text style={[styles.findingText, { color: colors.foreground }]}>{finding.message}</Text></View>) : <View style={[styles.finding, { backgroundColor: `${colors.success}14` }]}><MaterialIcons name="verified" size={20} color={colors.success} /><Text style={[styles.findingText, { color: colors.foreground }]}>No unsafe parameters were detected in this parsed profile and the current next-connection settings.</Text></View>}<Text style={[styles.note, { color: colors.muted }]}>Passwords, UUIDs, keys, subscription URLs and raw configuration are never displayed on this screen.</Text></>}</ScrollView></ScreenContainer>;
}

const styles = StyleSheet.create({ flex: { flex: 1, minWidth: 0 }, content: { padding: 20, paddingBottom: 36 }, header: { alignItems: 'center', flexDirection: 'row', gap: 12, marginBottom: 20 }, back: { alignItems: 'center', borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, height: 42, justifyContent: 'center', width: 42 }, title: { fontSize: 17, fontWeight: '900' }, subtitle: { fontSize: 11, fontWeight: '700', marginTop: 3 }, card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', paddingTop: 14 }, overline: { fontSize: 10, fontWeight: '900', letterSpacing: 1.1, marginBottom: 8, paddingHorizontal: 14 }, detail: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, gap: 12, paddingHorizontal: 14, paddingVertical: 12 }, detailLabel: { flex: 0.85, fontSize: 11, fontWeight: '700' }, detailValue: { flex: 1.15, fontSize: 11, fontWeight: '900', textAlign: 'right' }, section: { fontSize: 14, fontWeight: '900', marginBottom: 10, marginTop: 24 }, finding: { alignItems: 'flex-start', borderRadius: 16, flexDirection: 'row', gap: 10, marginBottom: 9, padding: 13 }, warning: { alignItems: 'flex-start', borderRadius: 16, borderWidth: 1, flexDirection: 'row', gap: 10, marginTop: 12, padding: 13 }, findingText: { flex: 1, fontSize: 11, fontWeight: '700', lineHeight: 17 }, note: { fontSize: 11, fontWeight: '600', lineHeight: 16, marginTop: 12 }, center: { alignItems: 'center', flex: 1, justifyContent: 'center' }, link: { fontSize: 12, fontWeight: '800', marginTop: 12 } });
