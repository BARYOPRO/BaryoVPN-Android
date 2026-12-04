import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Component, ErrorInfo, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SchemeColors } from '@/constants/theme';
import { formatError } from '@/shared/_core/errors';

type Props = { children: ReactNode };
type State = { hasError: boolean; errorMessage?: string };

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: unknown) { return { hasError: true, errorMessage: formatError(error, 'GENERAL') }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* The UI stays visible; sensitive runtime details are not rendered. */ }

  render() {
    if (!this.state.hasError) return this.props.children;
    const colors = SchemeColors.dark;
    return <View style={[styles.root, { backgroundColor: colors.background }]}><View style={[styles.icon, { backgroundColor: `${colors.error}20` }]}><MaterialIcons name="error-outline" size={35} color={colors.error} /></View><Text style={[styles.title, { color: colors.foreground }]}>Baryo VPN needs to restart</Text><Text style={[styles.body, { color: colors.muted }]}>The app started safely, but one screen could not load. Close Baryo VPN completely and open it again. If this continues, reinstall the latest release APK.</Text>{this.state.errorMessage ? <Text style={[styles.body, { color: colors.error }]}>{this.state.errorMessage}</Text> : null}<Pressable onPress={() => this.setState({ hasError: false, errorMessage: undefined })} style={({ pressed }) => [styles.retry, { backgroundColor: colors.primary }, pressed && { opacity: 0.75 }]}><Text style={styles.retryText}>Try again</Text></Pressable></View>;
  }
}

const styles = StyleSheet.create({ root: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 28 }, icon: { alignItems: 'center', borderRadius: 24, height: 76, justifyContent: 'center', width: 76 }, title: { fontSize: 17, fontWeight: '900', marginTop: 20, textAlign: 'center' }, body: { fontSize: 12, fontWeight: '600', lineHeight: 19, marginTop: 10, textAlign: 'center' }, retry: { borderRadius: 14, marginTop: 24, paddingHorizontal: 20, paddingVertical: 13 }, retryText: { color: '#fff', fontSize: 12, fontWeight: '900' } });
