import type { ProtectedSharePolicy, ServerProfile, SubscriptionSource, VpnSettings } from './types';
import BaryoVpnNative from '@/modules/baryo-vpn-native/src/BaryoVpnNativeModule';

export type BaryoBackup = { format: 'baryo-backup'; version: 2 | 3; exportedAt: number; protectedShare?: ProtectedSharePolicy; subscriptions: Array<{ metadata: SubscriptionSource; url: string }>; profiles: Array<{ metadata: ServerProfile; outbound: Record<string, unknown> }>; settings: VpnSettings };

export type BaryoVpnTransfer = {
  format: 'baryo-vpn-transfer';
  version: 1;
  exportedAt: number;
  subscriptions: Array<{ metadata: SubscriptionSource; url: string }>;
  profiles: Array<{ metadata: ServerProfile; outbound: Record<string, unknown> }>;
};

const ENCRYPTED_PREFIX = 'BARYO-ENC-V1\\n';

export async function serializeBackup(backup: BaryoBackup, password?: string): Promise<string> {
  if (!password?.trim()) return JSON.stringify(backup);
  return `${ENCRYPTED_PREFIX}${await BaryoVpnNative.encryptBackupAsync(JSON.stringify(backup), password)}`;
}

export async function decryptBackup(encoded: string, password: string): Promise<BaryoBackup> {
  if (!encoded.startsWith(ENCRYPTED_PREFIX)) {
    const parsed = JSON.parse(encoded) as BaryoBackup;
    if (parsed.format !== 'baryo-backup' || ![1, 2, 3].includes(parsed.version) || !Array.isArray(parsed.profiles)) throw new Error('This is not a supported Baryo VPN backup file.');
    return parsed;
  }
  if (!password?.trim()) throw new Error('This encrypted backup needs a password.');
  const raw = await BaryoVpnNative.decryptBackupAsync(encoded.slice(ENCRYPTED_PREFIX.length), password);
  const parsed = JSON.parse(raw) as BaryoBackup;
  if (parsed.format !== 'baryo-backup' || ![1, 2, 3].includes(parsed.version) || !Array.isArray(parsed.profiles)) throw new Error('This is not a supported Baryo VPN backup file.');
  return parsed;
}

const TRANSFER_ENCRYPTED_PREFIX = 'BARYOVPN-ENC-V1\n';
const TRANSFER_PLAIN_PREFIX = 'BARYOVPN-PLAIN-V1\n';

export async function serializeBaryoVpnTransfer(
  transfer: BaryoVpnTransfer,
  password?: string,
): Promise<string> {
  if (!password?.trim())
    return `${TRANSFER_PLAIN_PREFIX}${JSON.stringify(transfer)}`;
  if (password.trim().length < 8)
    throw new Error('Use at least 8 characters or leave the password empty.');
  const encrypted = await BaryoVpnNative.encryptBackupAsync(
    JSON.stringify(transfer),
    password,
  );
  return `${TRANSFER_ENCRYPTED_PREFIX}${encrypted}`;
}

export function baryoVpnTransferRequiresPassword(encoded: string): boolean {
  return encoded.startsWith(TRANSFER_ENCRYPTED_PREFIX);
}

export async function decryptBaryoVpnTransfer(
  encoded: string,
  password?: string,
): Promise<BaryoVpnTransfer> {
  const encrypted = encoded.startsWith(TRANSFER_ENCRYPTED_PREFIX);
  const plain = encoded.startsWith(TRANSFER_PLAIN_PREFIX);
  if (!encrypted && !plain)
    throw new Error('This is not a valid .baryovpn file.');
  if (plain) {
    try {
      const parsed = JSON.parse(encoded.slice(TRANSFER_PLAIN_PREFIX.length)) as Partial<BaryoVpnTransfer>;
      if (parsed.format !== 'baryo-vpn-transfer' || parsed.version !== 1 || !Array.isArray(parsed.profiles) || !Array.isArray(parsed.subscriptions))
        throw new Error('invalid');
      return parsed as BaryoVpnTransfer;
    } catch {
      throw new Error('This unencrypted .baryovpn file is unsupported or corrupted.');
    }
  }
  if (!password?.trim())
    throw new Error('This .baryovpn file is password-protected. Enter its password.');
  if (password.trim().length < 8)
    throw new Error('The password must contain at least 8 characters.');
  let raw: string;
  try {
    raw = await BaryoVpnNative.decryptBackupAsync(
      encoded.slice(TRANSFER_ENCRYPTED_PREFIX.length),
      password,
    );
  } catch {
    throw new Error('Unable to decrypt this .baryovpn file. Check the password.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('The decrypted .baryovpn payload is invalid.');
  }
  const transfer = parsed as Partial<BaryoVpnTransfer>;
  if (
    transfer.format !== 'baryo-vpn-transfer' ||
    transfer.version !== 1 ||
    !Array.isArray(transfer.profiles) ||
    !Array.isArray(transfer.subscriptions)
  )
    throw new Error('This .baryovpn file is unsupported or corrupted.');
  return transfer as BaryoVpnTransfer;
}
