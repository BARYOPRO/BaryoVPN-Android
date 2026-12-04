import type { ConnectionLog, ServerProfile, SubscriptionSource, VpnSettings } from './types';
import { scanConfigSecurity } from './profile-intelligence';

export function compatibilityReport(profile: ServerProfile, outbound: Record<string, unknown>, settings: VpnSettings) {
  const findings = scanConfigSecurity({ ...profile, outbound }, settings);
  return { compatible: !findings.some((finding) => finding.severity === 'error'), findings };
}

export function recommendProfile(profiles: ServerProfile[], subscriptions: SubscriptionSource[], network: 'wifi' | 'mobile' | 'other' | 'none') {
  const sources = new Map(subscriptions.map((source) => [source.id, source]));
  const eligible = profiles.filter((profile) => (profile.networkPolicy ?? 'all') !== 'manual' && ((profile.networkPolicy ?? 'all') === 'all' || (profile.networkPolicy === 'wifi-only' && network === 'wifi') || (profile.networkPolicy === 'mobile-only' && network === 'mobile')) && (!profile.sourceId || sources.get(profile.sourceId)?.includeInRecommendations !== false) && typeof profile.lastPing === 'number');
  return eligible.sort((a, b) => (a.lastPing ?? Infinity) - (b.lastPing ?? Infinity) || (b.lastTestedAt ?? 0) - (a.lastTestedAt ?? 0))[0];
}

export function connectionTimeline(logs: ConnectionLog[]) {
  return [...logs].sort((a, b) => b.timestamp - a.timestamp).slice(0, 80).map((entry) => ({ ...entry, message: entry.message.replace(/(?:vless|vmess|trojan|ss|hy2|tuic|anytls):\/\/\S+/gi, '[redacted profile URI]') }));
}

export function createSafeProfileShare(profile: ServerProfile): string {
  return JSON.stringify({ format: 'baryo-safe-profile-v1', name: profile.name, protocol: profile.protocol, host: profile.host, port: profile.port, engine: profile.kind ?? 'xray', note: 'Credentials, UUIDs, passwords, private keys, subscription URLs and raw configuration were removed.' }, null, 2);
}

export function backupHealth(backup: unknown) {
  const value = backup as { format?: unknown; version?: unknown; profiles?: unknown; subscriptions?: unknown };
  const valid = value?.format === 'baryo-backup' && (value.version === 1 || value.version === 2) && Array.isArray(value.profiles);
  return { valid, profileCount: Array.isArray(value?.profiles) ? value.profiles.length : 0, subscriptionCount: Array.isArray(value?.subscriptions) ? value.subscriptions.length : 0 };
}

export type ReliabilityTimeoutStage = 'network state' | 'network type' | 'secure profile' | 'Outline dynamic key refresh' | 'Xray validation' | 'VPN start' | 'VPN stop request';

/** Bounds an async native/network boundary. Timeout is never treated as success. */
export async function withReliabilityTimeout<T>(operation: Promise<T>, timeoutMs: number, stage: ReliabilityTimeoutStage): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${stage} timed out after ${Math.round(timeoutMs / 1000)} seconds.`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Exponential backoff with a hard ceiling; never creates a retry storm. */
export function recoveryDelayMs(attempt: number): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(30_000, 1_000 * (2 ** Math.min(safeAttempt, 5)));
}

export function canRecover(attempt: number, maxAttempts = 3): boolean {
  return Number.isFinite(attempt) && attempt >= 0 && attempt < maxAttempts;
}
