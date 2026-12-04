import type { ServerProfile } from './types';
import { outlineSourceFromOutbound } from './outline';

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord {
  return value && typeof value === 'object' ? value as JsonRecord : {};
}

function first(value: unknown): JsonRecord {
  return Array.isArray(value) ? record(value[0]) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function encoded(value: string) {
  return encodeURIComponent(value);
}

function endpointHost(value: string) {
  const host = value.trim();
  // URI authorities require brackets around literal IPv6 addresses. Keep an
  // already-bracketed value untouched so repeated export/import is idempotent.
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

function base64Utf8(value: string) {
  if (typeof globalThis.btoa !== 'function') throw new Error('This device cannot encode a VMess share link.');
  const bytes = encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  return globalThis.btoa(bytes).replace(/=+$/g, '');
}

function streamQuery(outbound: JsonRecord) {
  const stream = record(outbound.streamSettings);
  const query = new URLSearchParams();
  const network = text(stream.network) || 'tcp';
  const security = text(stream.security) || 'none';
  query.set('type', network === 'ws' ? 'ws' : network);
  if (security !== 'none') query.set('security', security);
  const tls = record(stream.tlsSettings);
  const reality = record(stream.realitySettings);
  if (security === 'tls') {
    if (text(tls.serverName)) query.set('sni', text(tls.serverName));
    if (Array.isArray(tls.alpn) && tls.alpn.length) query.set('alpn', tls.alpn.map(text).join(','));
    if (text(tls.fingerprint)) query.set('fp', text(tls.fingerprint));
    if (text(tls.pinnedPeerCertSha256)) query.set('pcs', text(tls.pinnedPeerCertSha256));
    if (text(tls.verifyPeerCertByName)) query.set('vcn', text(tls.verifyPeerCertByName));
  }
  if (security === 'reality') {
    if (text(reality.serverName)) query.set('sni', text(reality.serverName));
    if (text(reality.fingerprint)) query.set('fp', text(reality.fingerprint));
    if (text(reality.publicKey)) query.set('pbk', text(reality.publicKey));
    if (text(reality.shortId)) query.set('sid', text(reality.shortId));
    if (text(reality.spiderX)) query.set('spx', text(reality.spiderX));
  }
  if (network === 'ws') {
    const ws = record(stream.wsSettings);
    query.set('path', text(ws.path) || '/');
    const headers = record(ws.headers);
    if (text(headers.Host)) query.set('host', text(headers.Host));
    if (ws.maxEarlyData != null) query.set('ed', text(ws.maxEarlyData));
    if (text(ws.earlyDataHeaderName)) query.set('eh', text(ws.earlyDataHeaderName));
    if (ws.acceptProxyProtocol === true) query.set('acceptProxyProtocol', '1');
  } else if (network === 'grpc') {
    const grpc = record(stream.grpcSettings);
    if (text(grpc.serviceName)) query.set('serviceName', text(grpc.serviceName));
    if (text(grpc.authority)) query.set('authority', text(grpc.authority));
  } else if (network === 'xhttp') {
    const xhttp = record(stream.xhttpSettings);
    if (text(xhttp.path)) query.set('path', text(xhttp.path));
    if (text(xhttp.host)) query.set('host', text(xhttp.host));
    if (text(xhttp.mode)) query.set('mode', text(xhttp.mode));
    // Keep the complete XHTTP profile round-trippable. URLSearchParams
    // percent-encodes the JSON so nested extra settings remain safe in links.
    if (xhttp.extra && typeof xhttp.extra === 'object') query.set('extra', JSON.stringify(xhttp.extra));
    if (text(xhttp.scMaxEachPostBytes)) query.set('scMaxEachPostBytes', text(xhttp.scMaxEachPostBytes));
    if (text(xhttp.xPaddingBytes)) query.set('xPaddingBytes', text(xhttp.xPaddingBytes));
    if (typeof xhttp.noGRPCHeader === 'boolean') query.set('noGRPCHeader', xhttp.noGRPCHeader ? 'true' : 'false');
  } else if (network === 'httpupgrade') {
    const upgrade = record(stream.httpupgradeSettings);
    if (text(upgrade.path)) query.set('path', text(upgrade.path));
    if (text(upgrade.host)) query.set('host', text(upgrade.host));
  }
  return query.toString();
}

export function buildStandardShareUri(profile: ServerProfile, outbound: JsonRecord): string | null {
  const outlineSource = outlineSourceFromOutbound(outbound);
  if (outlineSource) return outlineSource;
  const protocol = text(outbound.protocol).toLowerCase();
  const settings = record(outbound.settings);
  const stream = record(outbound.streamSettings);
  const name = encoded(profile.name);
  if (protocol === 'vless' || protocol === 'vmess') {
    const node = first(settings.vnext);
    const user = first(node.users);
    const host = text(node.address) || profile.host;
    const port = Number(node.port) || profile.port;
    const id = text(user.id);
    if (!host || !port || !id) return null;
    if (protocol === 'vless') {
      const query = new URLSearchParams(streamQuery(outbound));
      query.set('encryption', text(user.encryption) || 'none');
      if (text(user.flow)) query.set('flow', text(user.flow));
      return `vless://${encoded(id)}@${endpointHost(host)}:${port}?${query.toString()}#${name}`;
    }
    const tlsSettings = record(stream.tlsSettings);
    const alpn = Array.isArray(tlsSettings.alpn) ? (tlsSettings.alpn as unknown[]).map(text).join(',') : '';
    const realitySettings = record(stream.realitySettings);
    const streamNetwork = text(stream.method || stream.network) === 'raw' ? 'tcp' : text(stream.method || stream.network) || 'tcp';
    const streamSecurity = text(stream.security);
    const vmess = { v: '2', ps: profile.name, add: host, port, id, aid: Number(user.alterId) || 0, scy: text(user.security) || 'auto', net: streamNetwork, type: 'none', host: '', path: '', tls: streamSecurity === 'tls' || streamSecurity === 'reality' ? streamSecurity : '', sni: text(streamSecurity === 'reality' ? realitySettings.serverName : tlsSettings.serverName), alpn, fp: text(streamSecurity === 'reality' ? realitySettings.fingerprint : tlsSettings.fingerprint), pbk: text(realitySettings.publicKey), sid: text(realitySettings.shortId), spx: text(realitySettings.spiderX) };
    if (streamNetwork === 'ws') { const ws = record(stream.wsSettings); vmess.host = text(record(ws.headers).Host); vmess.path = text(ws.path) || '/'; }
    if (streamNetwork === 'grpc') { const grpc = record(stream.grpcSettings); vmess.path = text(grpc.serviceName); vmess.host = text(grpc.authority); }
    if (streamNetwork === 'xhttp') { const xhttp = record(stream.xhttpSettings); vmess.path = text(xhttp.path); vmess.host = text(xhttp.host); }
    return `vmess://${base64Utf8(JSON.stringify(vmess))}#${name}`;
  }
  if (protocol === 'trojan') {
    const server = first(settings.servers);
    const password = text(server.password);
    const host = text(server.address) || profile.host;
    const port = Number(server.port) || profile.port;
    if (!host || !port || !password) return null;
    const query = new URLSearchParams(streamQuery(outbound));
    return `trojan://${encoded(password)}@${endpointHost(host)}:${port}?${query.toString()}#${name}`;
  }
  if (protocol === 'hysteria') {
    const hysteria = record(stream.hysteriaSettings);
    const auth = text(hysteria.auth);
    const host = text(settings.address) || profile.host;
    const port = Number(settings.port) || profile.port;
    if (!host || !port || !auth) return null;
    const query = new URLSearchParams();
    const tls = record(stream.tlsSettings);
    if (text(tls.serverName)) query.set('sni', text(tls.serverName));
    if (tls.allowInsecure === true) query.set('insecure', '1');
    if (text(tls.pinnedPeerCertSha256)) query.set('pinSHA256', text(tls.pinnedPeerCertSha256));
    const suffix = query.toString() ? `/?${query.toString()}` : '/';
    return `hysteria2://${encoded(auth)}@${endpointHost(host)}:${port}${suffix}#${name}`;
  }
  if (protocol === 'shadowsocks') {
    const server = first(settings.servers);
    const method = text(server.method);
    const password = text(server.password);
    const host = text(server.address) || profile.host;
    const port = Number(server.port) || profile.port;
    if (!host || !port || !method || !password) return null;
    const credentials = base64Utf8(`${method}:${password}@${endpointHost(host)}:${port}`);
    const query = new URLSearchParams();
    if (text(server.tcpPrefix)) query.set('prefix', text(server.tcpPrefix));
    if (text(server.plugin)) query.set('plugin', text(server.plugin));
    if (text(server.pluginOpts)) query.set('plugin-opts', text(server.pluginOpts));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return `ss://${credentials}${suffix}#${name}`;
  }
  if (protocol === 'socks' || protocol === 'http') {
    const host = text(settings.address) || profile.host;
    const port = Number(settings.port) || profile.port;
    if (!host || !port) return null;
    const username = text(settings.user);
    const password = text(settings.pass);
    const credentials = username ? `${encoded(username)}${password ? `:${encoded(password)}` : ''}@` : '';
    const scheme = protocol === 'socks' ? 'socks5' : 'http';
    return `${scheme}://${credentials}${endpointHost(host)}:${port}#${name}`;
  }
  return null;
}
