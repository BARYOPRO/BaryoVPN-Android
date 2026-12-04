import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchSubscription, parseSubscriptionPayload, SubscriptionPayloadError } from '../lib/vpn/subscriptions';
import { indexProfiles } from '../lib/vpn/selection';

const VLESS = 'vless://11111111-1111-1111-1111-111111111111@vless.example.test:443?security=tls&sni=vless.example.test#VLESS';
const TROJAN = 'trojan://test-password@trojan.example.test:443?security=tls&sni=trojan.example.test#Trojan';
const SHADOWSOCKS = 'ss://YWVzLTEyOC1nY206cGFzcw==@ss.example.test:8388#Shadowsocks';
const SOCKS5 = 'socks5://user:password@socks.example.test:1080#SOCKS5';
const HTTP = 'http://user:password@http.example.test:8080#HTTP';
const HYSTERIA2 = 'hysteria2://test-password@hy2.example.test:443/?insecure=1&sni=hy2.example.test#Hysteria2';
const VMESS = `vmess://${btoa(JSON.stringify({ v: '2', ps: 'VMess', add: 'vmess.example.test', port: '443', id: '22222222-2222-2222-2222-222222222222', aid: '0', net: 'ws', tls: 'tls', host: 'cdn.example.test', path: '/ws', sni: 'cdn.example.test' }))}`;

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function subscriptionFailure(input: string): SubscriptionPayloadError {
  try {
    parseSubscriptionPayload(input);
    throw new Error('Expected parser to reject the payload.');
  } catch (error) {
    expect(error).toBeInstanceOf(SubscriptionPayloadError);
    return error as SubscriptionPayloadError;
  }
}

describe('resilient subscription parsing', () => {
  it('imports all supported URI protocols independently', () => {
    const result = parseSubscriptionPayload([VLESS, VMESS, TROJAN, HYSTERIA2, SHADOWSOCKS, SOCKS5, HTTP].join('\n'));
    expect(result).toMatchObject({
      format: 'uri-list', importedCount: 7, skippedCount: 0, duplicateCount: 0, unsupportedCount: 0, invalidCount: 0, totalCount: 7,
    });
    expect(result.profiles.map((profile) => profile.protocol)).toEqual(['vless', 'vmess', 'trojan', 'hysteria2', 'shadowsocks', 'socks', 'http']);
  });

  it('imports a single Hysteria2 URI through the same manual payload parser', () => {
    const result = parseSubscriptionPayload(HYSTERIA2);
    expect(result).toMatchObject({ format: 'uri-list', importedCount: 1, skippedCount: 0 });
    expect(result.profiles[0]).toMatchObject({ protocol: 'hysteria2', host: 'hy2.example.test', port: 443 });
    expect(result.profiles[0].outbound).toMatchObject({
      protocol: 'hysteria',
      settings: { version: 2, address: 'hy2.example.test', port: 443 },
      streamSettings: { hysteriaSettings: { version: 2, auth: 'test-password' } },
    });
  });

  it('imports insecure TLS metadata without enabling it globally or dropping the profile', () => {
    const result = parseSubscriptionPayload('vless://11111111-1111-1111-1111-111111111111@legacy.example.test:443?security=tls&sni=legacy.example.test&allowInsecure=1#Legacy');
    expect(result.importedCount).toBe(1);
    expect(result.profiles[0].outbound.streamSettings).toMatchObject({ tlsSettings: { allowInsecure: true } });
  });

  it('keeps valid entries when one URI is malformed and records the exact reason', () => {
    const result = parseSubscriptionPayload([VLESS, 'vless://not-a-uuid@broken.example.test:443', TROJAN].join('\n'));
    expect(result.importedCount).toBe(2);
    expect(result.skippedCount).toBe(1);
    expect(result.invalidCount).toBe(1);
    expect(result.skippedReasons).toEqual([expect.objectContaining({ index: 2, reason: 'missing UUID/password' })]);
  });

  it('rejects an all-invalid payload with structured skip diagnostics', () => {
    const error = subscriptionFailure('vless://not-a-uuid@broken.example.test:443\ntrojan://@missing.example.test:443');
    expect(error.message).toContain('No valid supported profiles');
    expect(error.result).toMatchObject({ importedCount: 0, skippedCount: 2, invalidCount: 2, totalCount: 2 });
    expect(error.result.skippedReasons.map((item) => item.reason)).toEqual(['missing UUID/password', 'missing UUID/password']);
  });

  it('counts unsupported protocols without rejecting neighboring valid profiles', () => {
    const result = parseSubscriptionPayload([VLESS, 'unsupported://unsupported.example.test/profile', TROJAN].join('\n'));
    expect(result).toMatchObject({ importedCount: 2, skippedCount: 1, unsupportedCount: 1, invalidCount: 0 });
    expect(result.skippedReasons[0]).toMatchObject({ index: 2, reason: 'unsupported protocol' });
  });

  it('does not store duplicate URI profiles in one payload', () => {
    const result = parseSubscriptionPayload([VLESS, VLESS, TROJAN].join('\n'));
    expect(result).toMatchObject({ importedCount: 2, skippedCount: 1, duplicateCount: 1, totalCount: 3 });
    expect(result.skippedReasons[0].reason).toBe('duplicate profile');
  });

  it('enforces the profile limit while retaining the first valid profiles', () => {
    const payload = Array.from({ length: 5001 }, (_, index) => `vless://11111111-1111-1111-1111-111111111111@node-${index}.example.test:443?security=tls#${index}`).join('\n');
    const result = parseSubscriptionPayload(payload);
    expect(result).toMatchObject({ importedCount: 5000, skippedCount: 1, totalCount: 5001 });
    expect(result.skippedReasons[0].reason).toBe('profile limit exceeded');
  });

  it('parses and indexes a 300-profile subscription without losing selection identity', () => {
    const payload = Array.from({ length: 300 }, (_, index) => `vless://${String(index + 1).padStart(8, '0')}-1111-1111-1111-111111111111@node-${index}.example.test:443?security=tls#${index}`).join('\n');
    const startedAt = performance.now();
    const result = parseSubscriptionPayload(payload);
    const profiles = result.profiles.map((profile, index) => ({
      id: `profile-${index}`,
      name: profile.name ?? `Node ${index}`,
      protocol: profile.protocol,
      host: profile.host,
      port: profile.port,
      createdAt: index,
      updatedAt: index,
      isDefault: index === 0,
      kind: profile.kind,
      sourceId: 'subscription-large',
    }));
    const index = indexProfiles(profiles);
    expect(result.importedCount).toBe(300);
    expect(index.byId.get('profile-299')?.host).toBe('node-299.example.test');
    expect(index.bySource.get('subscription-large')).toHaveLength(300);
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });

  it('rejects an empty payload and identifies no importable entries', () => {
    const error = subscriptionFailure(' \n\t ');
    expect(error.message).toContain('empty response');
    expect(error.result).toMatchObject({ importedCount: 0, totalCount: 0, skippedCount: 0 });
  });

  it('rejects incomplete JSON and YAML with invalid JSON/YAML diagnostics', () => {
    const jsonError = subscriptionFailure('{"outbounds": [');
    expect(jsonError.result.skippedReasons).toEqual([expect.objectContaining({ reason: 'invalid JSON/YAML' })]);

    const yamlError = subscriptionFailure('proxies:\n  - name: incomplete\n    type: vless\n    server: [');
    expect(yamlError.result.skippedReasons).toEqual([expect.objectContaining({ reason: 'invalid JSON/YAML' })]);
  });

  it('parses a Base64 URI list and independently filters invalid lines', () => {
    const payload = btoa([VLESS, 'not-a-supported-link', TROJAN].join('\n'));
    const result = parseSubscriptionPayload(payload);
    expect(result).toMatchObject({ format: 'base64-uri-list', importedCount: 2, skippedCount: 1, invalidCount: 1, totalCount: 3 });
    expect(result.skippedReasons[0].reason).toBe('invalid URI');
  });

  it('parses Xray JSON outbound entries independently', () => {
    const payload = JSON.stringify({ outbounds: [
      { tag: 'vless', protocol: 'vless', settings: { vnext: [{ address: 'json-vless.example.test', port: 443, users: [{ id: '33333333-3333-3333-3333-333333333333', encryption: 'none' }] }] } },
      { tag: 'missing-port', protocol: 'trojan', settings: { servers: [{ address: 'bad.example.test', password: 'secret' }] } },
      { tag: 'direct', protocol: 'freedom' },
    ] });
    const result = parseSubscriptionPayload(payload);
    expect(result).toMatchObject({ format: 'xray-json', importedCount: 1, skippedCount: 2, unsupportedCount: 1, invalidCount: 1, totalCount: 3 });
    expect(result.skippedReasons.map((item) => item.reason)).toEqual(['invalid port', 'unsupported protocol']);
  });

  it('parses Clash/Mihomo YAML entries independently', () => {
    const payload = [
      'proxies:',
      '  - name: YAML VLESS',
      '    type: vless',
      '    server: yaml.example.test',
      '    port: 443',
      '    uuid: 44444444-4444-4444-4444-444444444444',
      '  - name: missing host',
      '    type: trojan',
      '    port: 443',
      '    password: secret',
      '  - name: unsupported',
      '    type: unsupported',
      '    server: ignored.example.test',
      '    port: 51820',
    ].join('\n');
    const result = parseSubscriptionPayload(payload);
    expect(result).toMatchObject({ format: 'clash-yaml', importedCount: 1, skippedCount: 2, unsupportedCount: 1, invalidCount: 1, totalCount: 3 });
    expect(result.skippedReasons.map((item) => item.reason)).toEqual(['missing host', 'unsupported protocol']);
  });
});

describe('subscription transport failures and refresh snapshot safety', () => {
  it('reports an HTTP error before any payload can replace the current snapshot', async () => {
    globalThis.fetch = vi.fn(async () => new Response('service unavailable', { status: 503 })) as typeof fetch;
    await expect(fetchSubscription('https://provider.example.test/list')).rejects.toThrow('HTTP 503');
  });

  it('reports a timeout before any payload can replace the current snapshot', async () => {
    const aborted = new Error('aborted');
    aborted.name = 'AbortError';
    globalThis.fetch = vi.fn(async () => { throw aborted; }) as typeof fetch;
    await expect(fetchSubscription('https://provider.example.test/list')).rejects.toThrow('timed out');
  });

  it('rejects a partial refresh that contains no valid profiles, preserving the prior snapshot by not producing a replacement', () => {
    const previousSnapshot = parseSubscriptionPayload([VLESS, TROJAN].join('\n')).profiles;
    const failure = subscriptionFailure('unsupported://unsupported.example.test/profile\nvless://not-a-uuid@broken.example.test:443');
    expect(failure.result.importedCount).toBe(0);
    expect(previousSnapshot).toHaveLength(2);
    expect(previousSnapshot.map((profile) => profile.host)).toEqual(['vless.example.test', 'trojan.example.test']);
  });

  it('allows a partial refresh only when at least one valid profile survives', () => {
    const result = parseSubscriptionPayload([VLESS, 'unsupported://unsupported.example.test/profile', 'trojan://@broken.example.test:443'].join('\n'));
    expect(result).toMatchObject({ importedCount: 1, skippedCount: 2, totalCount: 3 });
    expect(result.profiles[0].host).toBe('vless.example.test');
  });
});
