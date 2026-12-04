import { describe, expect, it } from 'vitest';
import { buildArgoProfile, buildArgoUri, validateArgoInput } from '../lib/vpn/argo';

const input = { name: 'CF Edge', endpoint: 'edge.example.com', port: '443', uuid: '11111111-1111-4111-8111-111111111111', host: 'cdn.example.com', sni: 'cdn.example.com', path: '/api', transport: 'xhttp' as const };

describe('Cloudflare/Argo preset', () => {
  it('builds a parser-compatible VLESS XHTTP profile with strict TLS defaults', () => {
    const uri = buildArgoUri(input);
    expect(uri).toContain('vless://');
    expect(uri).toContain('type=xhttp');
    expect(uri).toContain('security=tls');
    const profile = buildArgoProfile(input);
    expect(profile).toMatchObject({ protocol: 'vless', host: 'edge.example.com', port: 443 });
    expect(profile.outbound).toMatchObject({ protocol: 'vless', streamSettings: { network: 'xhttp', security: 'tls', xhttpSettings: { path: '/api', host: 'cdn.example.com' }, tlsSettings: { serverName: 'cdn.example.com', alpn: ['h2', 'http/1.1'] } } });
  });
  it('supports the WebSocket compatibility preset and normalizes a path', () => {
    const profile = buildArgoProfile({ ...input, transport: 'ws', path: 'cloud' });
    expect(profile.outbound.streamSettings).toMatchObject({ network: 'ws', wsSettings: { path: '/cloud', headers: { Host: 'cdn.example.com' } } });
  });
  it('rejects malformed endpoint, UUID and unsafe port before storage', () => {
    expect(() => validateArgoInput({ ...input, endpoint: 'https://bad host' })).toThrow('Endpoint');
    expect(() => validateArgoInput({ ...input, uuid: 'not-a-uuid' })).toThrow('UUID');
    expect(() => validateArgoInput({ ...input, port: '70000' })).toThrow('Port');
    expect(() => validateArgoInput({ ...input, path: '/line\nbreak' })).toThrow('path');
  });
});
