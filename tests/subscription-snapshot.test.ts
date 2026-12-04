import { describe, expect, it, vi } from 'vitest';

const local = vi.hoisted(() => ({ memory: new Map<string, string>() }));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => local.memory.get(key) ?? null,
    setItem: async (key: string, value: string) => { local.memory.set(key, value); },
    removeItem: async (key: string) => { local.memory.delete(key); },
  },
}));

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('@/modules/baryo-vpn-native/src/BaryoVpnNativeModule', () => ({
  default: { getSecretAsync: vi.fn(), saveSecretAsync: vi.fn(), deleteSecretAsync: vi.fn() },
}));

import { replaceSubscriptionProfiles } from '../lib/vpn/store';

const sourceId = 'subscription-stable';
const previousProfile = {
  id: 'profile-previous', name: 'Previous valid profile', protocol: 'vless' as const,
  host: 'previous.example.test', port: 443, createdAt: 1, updatedAt: 1,
  isDefault: true, kind: 'xray' as const, sourceId,
};
const previousOutbound = {
  tag: 'proxy', protocol: 'vless', settings: {
    vnext: [{ address: 'previous.example.test', port: 443, users: [{ id: '11111111-1111-1111-1111-111111111111', encryption: 'none' }] }],
  },
};

describe('subscription refresh snapshot persistence', () => {
  it('preserves the last healthy stored snapshot when replacement receives no valid profiles', async () => {
    local.memory.clear();
    local.memory.set('baryo.profiles.v1', JSON.stringify([previousProfile]));
    local.memory.set('baryo.subscriptions.v1', JSON.stringify([{ id: sourceId, name: 'Stable source', createdAt: 1, updatedAt: 1, profileCount: 1 }]));
    local.memory.set(`baryo.secret.v1.${previousProfile.id}`, JSON.stringify(previousOutbound));

    await expect(replaceSubscriptionProfiles(sourceId, [], 'uri-list')).rejects.toThrow('last healthy snapshot was kept');

    expect(JSON.parse(local.memory.get('baryo.profiles.v1')!)).toEqual([previousProfile]);
    expect(JSON.parse(local.memory.get(`baryo.secret.v1.${previousProfile.id}`)!)).toEqual(previousOutbound);
    expect(JSON.parse(local.memory.get('baryo.subscriptions.v1')!)).toMatchObject([{ id: sourceId, profileCount: 1 }]);
  });

  it('marks a stable endpoint as updated when provider metadata changes', async () => {
    local.memory.clear();
    const old = { ...previousProfile, name: 'Germany 01', description: 'Standard route' };
    local.memory.set('baryo.profiles.v1', JSON.stringify([old]));
    local.memory.set('baryo.subscriptions.v1', JSON.stringify([{ id: sourceId, name: 'Stable source', createdAt: 1, updatedAt: 1, profileCount: 1 }]));
    local.memory.set(`baryo.secret.v1.${old.id}`, JSON.stringify(previousOutbound));

    const next = await replaceSubscriptionProfiles(sourceId, [{ protocol: 'vless', name: 'Germany 01 Premium', description: 'Low-latency route', host: 'previous.example.test', port: 443, kind: 'xray', outbound: previousOutbound }], 'uri-list');
    const profile = next.profiles.find((item) => item.id === old.id);
    expect(profile?.changeState).toBe('updated');
    expect(profile?.changeReasons).toEqual(['name', 'description']);
  });

  it('reuses the profile id when only the provider endpoint rotates', async () => {
    local.memory.clear();
    const old = { ...previousProfile, name: 'Stable route' };
    local.memory.set('baryo.profiles.v1', JSON.stringify([old]));
    local.memory.set('baryo.subscriptions.v1', JSON.stringify([{ id: sourceId, name: 'Stable source', createdAt: 1, updatedAt: 1, profileCount: 1 }]));
    local.memory.set(`baryo.secret.v1.${old.id}`, JSON.stringify(previousOutbound));

    const rotatedOutbound = {
      ...previousOutbound,
      settings: {
        ...previousOutbound.settings,
        vnext: [{ address: 'rotated.example.test', port: 8443, users: [{ id: '11111111-1111-1111-1111-111111111111', encryption: 'none' }] }],
      },
    };
    const next = await replaceSubscriptionProfiles(sourceId, [{
      protocol: 'vless', name: 'Stable route', host: 'rotated.example.test', port: 8443,
      kind: 'xray', outbound: rotatedOutbound,
    }], 'uri-list');
    const profile = next.profiles.find((item) => item.sourceId === sourceId);
    expect(profile?.id).toBe(old.id);
    expect(profile?.refreshStatus).toBe('active');
    expect(next.profiles.filter((item) => item.refreshStatus === 'missing-from-latest')).toHaveLength(0);
  });
});
