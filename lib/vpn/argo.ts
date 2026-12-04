import type { ImportedProfile } from './types';
import { parseConfigInput } from './parser';

export type ArgoTransport = 'xhttp' | 'ws';
export type ArgoProfileInput = { name: string; endpoint: string; port: string | number; uuid: string; host: string; sni?: string; path: string; transport: ArgoTransport; allowInsecure?: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function cleanHost(value: string, label: string) {
  const host = value.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '').split('/')[0];
  if (!HOST.test(host) && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) throw new Error(`${label} must be a valid hostname or IPv4 address.`);
  return host;
}
function cleanPath(value: string) {
  const path = value.trim() || '/';
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized.length > 512 || /[\r\n]/.test(normalized)) throw new Error('Cloudflare path is invalid or too long.');
  return normalized;
}
export function validateArgoInput(input: ArgoProfileInput) {
  const name = input.name.trim() || 'Cloudflare Argo';
  if (name.length > 80) throw new Error('Profile name must be 80 characters or fewer.');
  const endpoint = cleanHost(input.endpoint, 'Endpoint');
  const host = cleanHost(input.host, 'Host header');
  const sni = cleanHost(input.sni?.trim() || host, 'SNI');
  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be an integer between 1 and 65535.');
  const uuid = input.uuid.trim();
  if (!UUID.test(uuid)) throw new Error('UUID is invalid. Use a standard UUID v4 value.');
  if (input.transport !== 'xhttp' && input.transport !== 'ws') throw new Error('Unsupported Cloudflare transport.');
  return { name, endpoint, host, sni, port, uuid, path: cleanPath(input.path), transport: input.transport, allowInsecure: input.allowInsecure === true } as const;
}
export function buildArgoUri(input: ArgoProfileInput) {
  const value = validateArgoInput(input);
  const query = new URLSearchParams({ encryption: 'none', security: 'tls', sni: value.sni, type: value.transport, host: value.host, path: value.path, alpn: 'h2,http/1.1', ...(value.allowInsecure ? { allowInsecure: '1' } : {}) });
  return `vless://${encodeURIComponent(value.uuid)}@${value.endpoint}:${value.port}?${query.toString()}#${encodeURIComponent(value.name)}`;
}
export function buildArgoProfile(input: ArgoProfileInput): ImportedProfile {
  const [profile] = parseConfigInput(buildArgoUri(input));
  if (!profile) throw new Error('The generated Cloudflare profile could not be parsed safely.');
  return profile;
}
