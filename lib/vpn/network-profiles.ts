import type { ActiveNetworkType, VpnSettings } from './types';

export type ResolvedNetworkProfile = { settings: VpnSettings; applied: boolean; profileId?: string; label?: 'Wi‑Fi' | 'Mobile data' };

export function resolveNetworkProfile(settings: VpnSettings, network: ActiveNetworkType): ResolvedNetworkProfile {
  const override = network === 'wifi' ? settings.wifiOverride : network === 'mobile' ? settings.mobileOverride : undefined;
  if (!override?.enabled) return { settings, applied: false };
  const { enabled: _enabled, defaultProfileId, ...settingsPatch } = override;
  return { settings: { ...settings, ...settingsPatch }, applied: true, profileId: defaultProfileId, label: network === 'wifi' ? 'Wi‑Fi' : 'Mobile data' };
}
