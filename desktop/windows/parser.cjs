"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../lib/vpn/parser.ts
var parser_exports = {};
__export(parser_exports, {
  parseConfigInput: () => parseConfigInput
});
module.exports = __toCommonJS(parser_exports);

// ../../shared/_core/errors.ts
var ERROR_CATALOG = {
  GENERAL: { code: -1001, title: "General error", action: "Retry the operation." },
  VALIDATION: { code: -1002, title: "Validation error", action: "Check the entered values." },
  PROFILE: { code: -1003, title: "Profile error", action: "Review or re-import the profile." },
  SUBSCRIPTION: { code: -1004, title: "Subscription error", action: "Check the subscription URL and refresh again." },
  PARSER: { code: -1005, title: "Configuration parsing error", action: "Use a supported VLESS, VMess, Trojan, Shadowsocks, SOCKS5, or HTTP configuration." },
  PROTOCOL: { code: -1006, title: "Protocol error", action: "Check protocol and transport compatibility." },
  DNS: { code: -1007, title: "DNS error", action: "Review DNS mode and resolver settings." },
  NETWORK: { code: -1008, title: "Network error", action: "Check connectivity and try again." },
  VPN_PERMISSION: { code: -1009, title: "VPN permission error", action: "Approve VPN permission in the Android dialog." },
  VPN_RUNTIME: { code: -1010, title: "VPN runtime error", action: "Stop and start the VPN again." },
  XRAY: { code: -1011, title: "Xray engine error", action: "Validate the profile and try another server." },
  TLS_SECURITY: { code: -1012, title: "TLS/security error", action: "Review certificate, Reality, SNI, and security settings." },
  STORAGE: { code: -1013, title: "Local storage error", action: "Check device storage and retry." },
  ENCRYPTION: { code: -1014, title: "Encryption error", action: "Unlock secure storage or re-import the profile." },
  BACKUP: { code: -1015, title: "Backup error", action: "Check the backup file and available storage." },
  IMPORT_EXPORT: { code: -1016, title: "Import/export error", action: "Use a supported file or share format." },
  SYNC: { code: -1017, title: "Sync error", action: "Refresh manually and verify the source." },
  AUTH: { code: -1018, title: "Authentication error", action: "Sign in again if authentication is required." },
  SERVER: { code: -1019, title: "Server error", action: "Try again later or use another endpoint." },
  TIMEOUT: { code: -1020, title: "Timeout error", action: "Check the network or increase the timeout." },
  RESOURCE: { code: -1021, title: "Resource error", action: "Close unused work and retry." },
  UNKNOWN: { code: -1022, title: "Unknown error", action: "Retry and include the error code in a support report." }
};
var CATEGORY_BY_CODE = new Map(Object.entries(ERROR_CATALOG).map(([category, value]) => [value.code, category]));
var BaryoError = class extends Error {
  name = "BaryoError";
  code;
  category;
  causeValue;
  retryable;
  constructor(category, message, options) {
    super(message);
    this.category = category;
    this.code = ERROR_CATALOG[category].code;
    this.causeValue = options?.cause;
    this.retryable = options?.retryable ?? ["NETWORK", "SERVER", "TIMEOUT", "SYNC"].includes(category);
  }
  get userMessage() {
    return `${ERROR_CATALOG[this.category].title}: ${this.message}`;
  }
  get supportCode() {
    return String(this.code);
  }
};

// ../../lib/vpn/parser.ts
var BASE64_PAD = (value) => value.padEnd(value.length + (4 - value.length % 4) % 4, "=");
function base64Decode(value) {
  const normalized = BASE64_PAD(value.replace(/-/g, "+").replace(/_/g, "/"));
  if (typeof globalThis.atob === "function") return decodeURIComponent(Array.from(globalThis.atob(normalized)).map((character) => `%${character.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""));
  throw new BaryoError("PARSER", "Base64 decoding is not available in this runtime.");
}
function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}
function normalizedHost(value) {
  const host = value.trim();
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}
function firstParam(query, ...keys) {
  for (const key of keys) {
    const value = query.get(key);
    if (value !== null && value !== "") return value;
  }
  return "";
}
function splitHostPort(value) {
  const trimmed = value.trim();
  const bracketed = trimmed.match(/^\[([^\]]+)]:(\d+)$/);
  if (bracketed) return { host: bracketed[1], port: Number(bracketed[2]) };
  const index = trimmed.lastIndexOf(":");
  if (index <= 0) throw new BaryoError("PARSER", "The server address must include a host and port.");
  const port = Number(trimmed.slice(index + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new BaryoError("PARSER", "The server port is invalid.");
  return { host: trimmed.slice(0, index), port };
}
function stripUndefined(value) {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== void 0 && entry !== "").map(([key, entry]) => [key, stripUndefined(entry)]));
  }
  return value;
}
function jsonParam(query, ...keys) {
  const raw = firstParam(query, ...keys);
  if (!raw) return void 0;
  try {
    const parsed = JSON.parse(safeDecode(raw));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : void 0;
  } catch {
    return void 0;
  }
}
function booleanParam(query, ...keys) {
  const value = firstParam(query, ...keys).toLowerCase();
  return value === "1" || value === "true" ? true : value === "0" || value === "false" ? false : void 0;
}
function streamSettings(query, fallbackNetwork = "tcp") {
  const requestedNetwork = firstParam(query, "type", "net", "network").toLowerCase() || fallbackNetwork;
  const network = requestedNetwork === "raw" ? "tcp" : requestedNetwork === "websocket" ? "ws" : requestedNetwork === "splithttp" ? "xhttp" : requestedNetwork === "mkcp" ? "kcp" : requestedNetwork;
  if (network === "h2" || network === "http" || network === "quic") {
    throw new BaryoError("PARSER", `The legacy ${requestedNetwork.toUpperCase()} transport is not supported by the bundled Xray core. Ask the provider for XHTTP, gRPC, WebSocket, TCP, or mKCP.`);
  }
  if (!["tcp", "ws", "grpc", "httpupgrade", "xhttp", "kcp", "hysteria"].includes(network)) throw new BaryoError("PARSER", `Unsupported Xray transport: ${requestedNetwork}.`);
  const security = firstParam(query, "security", "tls").toLowerCase() || "none";
  if (security === "reality" && !["tcp", "xhttp", "grpc"].includes(network)) throw new BaryoError("PARSER", "REALITY is compatible only with TCP, XHTTP, or gRPC in the bundled Xray core.");
  if (network === "hysteria" && security !== "tls") throw new BaryoError("PARSER", "The Hysteria transport requires TLS.");
  const settings = { network, security: security === "none" ? "none" : security };
  const host = firstParam(query, "host", "authority");
  const path = firstParam(query, "path", "serviceName", "service");
  const serverName = firstParam(query, "sni", "serverName", "servername", "server-name");
  const fingerprint = firstParam(query, "fp", "fingerprint", "utls", "uTLS", "client-fingerprint", "clientFingerprint");
  const alpn = query.get("alpn")?.split(",").map((value) => safeDecode(value.trim())).filter(Boolean) ?? [];
  const packetEncoding = firstParam(query, "packetEncoding", "packet-encoding");
  const flow = firstParam(query, "flow");
  const headerType = firstParam(query, "headerType", "header") || "none";
  if (network === "tcp" && headerType !== "none") settings.tcpSettings = { header: { type: headerType } };
  if (network === "kcp") settings.kcpSettings = stripUndefined({ mtu: Number(query.get("mtu") || 0) || void 0, tti: Number(query.get("tti") || 0) || void 0, uplinkCapacity: Number(query.get("up") || query.get("uplinkCapacity") || 0) || void 0, downlinkCapacity: Number(query.get("down") || query.get("downlinkCapacity") || 0) || void 0, congestion: query.get("congestion") === "1", readBufferSize: Number(query.get("readBufferSize") || 0) || void 0, writeBufferSize: Number(query.get("writeBufferSize") || 0) || void 0, header: { type: headerType }, seed: safeDecode(query.get("seed") || "") });
  if (network === "ws") {
    const earlyData = Number(firstParam(query, "ed", "maxEarlyData") || 0);
    const earlyDataHeaderName = firstParam(query, "eh", "earlyDataHeaderName") || void 0;
    const acceptProxyProtocol = firstParam(query, "acceptProxyProtocol").toLowerCase();
    if (!Number.isInteger(earlyData) || earlyData < 0 || earlyData > 16384) throw new BaryoError("PARSER", "WebSocket early-data must be between 0 and 16384 bytes.");
    settings.wsSettings = stripUndefined({ path: safeDecode(path || "/"), headers: host ? { Host: safeDecode(host) } : {}, maxEarlyData: earlyData || void 0, earlyDataHeaderName: earlyDataHeaderName ? safeDecode(earlyDataHeaderName) : void 0, acceptProxyProtocol: acceptProxyProtocol === "1" || acceptProxyProtocol === "true" || void 0 });
  }
  if (network === "grpc") settings.grpcSettings = stripUndefined({ serviceName: safeDecode(path) || void 0, authority: safeDecode(host) || void 0, multiMode: booleanParam(query, "multiMode") ?? (firstParam(query, "mode").toLowerCase() === "multi" ? true : void 0) });
  if (network === "httpupgrade") {
    const headers = jsonParam(query, "headers", "httpHeaders") || (host ? { Host: safeDecode(host) } : void 0);
    settings.httpupgradeSettings = stripUndefined({ path: safeDecode(path || "/"), host: host || void 0, headers });
  }
  if (network === "xhttp") {
    const extra = jsonParam(query, "extra", "xhttpExtra");
    settings.xhttpSettings = stripUndefined({
      path: safeDecode(path || "/"),
      host: host || void 0,
      mode: firstParam(query, "mode") || void 0,
      extra: extra || void 0,
      scMaxEachPostBytes: firstParam(query, "scMaxEachPostBytes", "sc-max-each-post-bytes") || void 0,
      xPaddingBytes: firstParam(query, "xPaddingBytes", "x-padding-bytes") || void 0,
      noGRPCHeader: booleanParam(query, "noGRPCHeader", "no-grpc-header")
    });
  }
  if (packetEncoding) settings.packetEncoding = packetEncoding;
  const allowInsecure = firstParam(query, "allowInsecure", "insecure").toLowerCase() === "1" || firstParam(query, "allowInsecure", "insecure").toLowerCase() === "true";
  if (security === "reality") {
    settings.realitySettings = { show: false, serverName: serverName || void 0, fingerprint: fingerprint || void 0, publicKey: safeDecode(query.get("pbk") || query.get("publicKey") || ""), shortId: safeDecode(query.get("sid") || query.get("shortId") || ""), spiderX: safeDecode(query.get("spx") || query.get("spiderX") || "") };
  } else if (security === "tls") {
    settings.tlsSettings = { serverName: serverName || void 0, fingerprint: fingerprint || void 0, alpn: alpn.length ? alpn : void 0, allowInsecure: allowInsecure || void 0, pinnedPeerCertSha256: query.get("pcs") || query.get("pinnedPeerCertSha256") || void 0, verifyPeerCertByName: query.get("vcn") || query.get("verifyPeerCertByName") || void 0 };
  }
  return stripUndefined(settings);
}
function candidate(protocol, name, host, port, outbound, kind = "xray", description) {
  if (!host.trim() || host === "Unknown host") throw new BaryoError("PARSER", "Missing host.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new BaryoError("PARSER", "Invalid port.");
  const normalizedDescription = description?.trim();
  return { protocol, name: safeDecode(name) || `${protocol.toUpperCase()} \xB7 ${host}`, ...normalizedDescription ? { description: normalizedDescription } : {}, host, port, outbound, kind: "xray" };
}
function parseVless(uri) {
  const url = new URL(uri);
  const host = normalizedHost(url.hostname);
  const id = decodeURIComponent(url.username);
  if (!id || !isUuid(id)) throw new BaryoError("PARSER", "VLESS configuration needs a valid UUID.");
  const port = Number(url.port || (["tls", "reality"].includes((url.searchParams.get("security") || "").toLowerCase()) ? 443 : 80));
  const query = url.searchParams;
  const packetEncoding = query.get("packetEncoding") || query.get("packet-encoding") || void 0;
  const user = { id, encryption: query.get("encryption") || "none", flow: query.get("flow") || void 0, packetEncoding, level: 8 };
  const outbound = { tag: "proxy", protocol: "vless", settings: { vnext: [{ address: host, port, users: [user] }] }, streamSettings: streamSettings(query) };
  return candidate("vless", url.hash.slice(1), host, port, stripUndefined(outbound));
}
function parseTrojan(uri) {
  const url = new URL(uri);
  const host = normalizedHost(url.hostname);
  const password = safeDecode(url.username);
  if (!password) throw new BaryoError("PARSER", "Trojan configuration has no password.");
  const port = Number(url.port || 443);
  const query = new URLSearchParams(url.searchParams);
  if (!query.has("security")) query.set("security", "tls");
  if ((query.get("security") || "").toLowerCase() === "tls" && !query.has("sni")) query.set("sni", host);
  const outbound = { tag: "proxy", protocol: "trojan", settings: { servers: [{ address: host, port, password, level: 8 }] }, streamSettings: streamSettings(query) };
  return candidate("trojan", url.hash.slice(1), host, port, stripUndefined(outbound));
}
function parseVmess(uri) {
  const encoded = uri.slice("vmess://".length).split("#")[0];
  let data;
  try {
    data = JSON.parse(base64Decode(encoded));
  } catch {
    throw new BaryoError("PARSER", "The VMess link is not valid Base64 JSON.");
  }
  const host = data.add || data.host;
  const port = Number(data.port || 443);
  if (!host) throw new BaryoError("PARSER", "VMess configuration is missing a host.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new BaryoError("PARSER", "VMess configuration has an invalid port.");
  if (!data.id || !isUuid(data.id)) throw new BaryoError("PARSER", "VMess configuration needs a valid UUID.");
  const tlsValue = String(data.tls || data.security || "").toLowerCase();
  const query = new URLSearchParams({ type: data.net || data.type || "tcp", security: ["tls", "reality"].includes(tlsValue) ? tlsValue : "none", host: data.host || data.authority || "", path: data.path || data.serviceName || "", sni: data.sni || data.servername || data.serverName || data.host || "", alpn: Array.isArray(data.alpn) ? data.alpn.join(",") : data.alpn || "", fp: data.fp || data.fingerprint || data.utls || data["client-fingerprint"] || "", pbk: data.pbk || data.publicKey || "", sid: data.sid || data.shortId || "" });
  const vmessUser = { id: data.id, alterId: Number(data.aid || data.alterId || 0), security: data.scy || data.cipher || "auto", level: 8, ...data.flow ? { flow: data.flow } : {}, ...data.packetEncoding || data["packet-encoding"] ? { packetEncoding: data.packetEncoding || data["packet-encoding"] } : {} };
  const outbound = { tag: "proxy", protocol: "vmess", settings: { vnext: [{ address: host, port, users: [vmessUser] }] }, streamSettings: streamSettings(query, data.net || "tcp") };
  return candidate("vmess", data.ps || "", host, port, stripUndefined(outbound), "xray", data.description || data.remark || data.comment);
}
function parseShadowsocks(uri) {
  const withoutScheme = uri.slice("ss://".length);
  const [bodyWithFragment, fragment = ""] = withoutScheme.split("#", 2);
  const body = bodyWithFragment.split("?")[0];
  let credentials = "";
  let endpoint = "";
  if (body.includes("@")) {
    const at = body.lastIndexOf("@");
    const encodedCredentials = body.slice(0, at);
    const address = body.slice(at + 1);
    credentials = encodedCredentials.includes(":") ? safeDecode(encodedCredentials) : base64Decode(safeDecode(encodedCredentials));
    endpoint = safeDecode(address);
  } else {
    const decoded = base64Decode(safeDecode(body));
    const at = decoded.lastIndexOf("@");
    credentials = safeDecode(decoded.slice(0, at));
    endpoint = safeDecode(decoded.slice(at + 1));
  }
  const separator = credentials.indexOf(":");
  if (separator < 1) throw new BaryoError("PARSER", "Shadowsocks configuration is missing encryption method or password.");
  const { host, port } = splitHostPort(endpoint.replace(/\/$/, ""));
  const query = new URLSearchParams(withoutScheme.includes("?") ? withoutScheme.split("?")[1]?.split("#")[0] || "" : "");
  const plugin = firstParam(query, "plugin");
  const pluginOpts = firstParam(query, "plugin-opts", "pluginOpts");
  return candidate("shadowsocks", fragment, host, port, { tag: "proxy", protocol: "shadowsocks", settings: { servers: [{ address: host, port, method: credentials.slice(0, separator), password: credentials.slice(separator + 1), level: 8, ...plugin ? { plugin } : {}, ...pluginOpts ? { pluginOpts } : {} }] } });
}
function parseProxyUri(uri, protocol) {
  const url = new URL(uri);
  const host = normalizedHost(url.hostname);
  const port = Number(url.port || (protocol === "http" && url.protocol === "https:" ? 443 : protocol === "socks" ? 1080 : 80));
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw new BaryoError("PARSER", `${protocol.toUpperCase()} configuration is missing a valid host or port.`);
  const user = safeDecode(url.username);
  const pass = safeDecode(url.password);
  if (user && !pass) throw new BaryoError("PARSER", `${protocol.toUpperCase()} authentication requires both username and password.`);
  const settings = stripUndefined({ address: host, port, user: user || void 0, pass: pass || void 0, level: user ? 8 : void 0 });
  const security = firstParam(url.searchParams, "security", "tls").toLowerCase();
  const allowInsecure = firstParam(url.searchParams, "allowInsecure", "insecure").toLowerCase() === "1" || firstParam(url.searchParams, "allowInsecure", "insecure").toLowerCase() === "true";
  const secured = protocol === "http" && url.protocol === "https:" ? { streamSettings: { network: "tcp", security: security === "none" ? "none" : "tls", tlsSettings: stripUndefined({ serverName: firstParam(url.searchParams, "sni", "serverName", "servername") || host, fingerprint: firstParam(url.searchParams, "fp", "fingerprint", "utls", "uTLS") || void 0, alpn: url.searchParams.get("alpn")?.split(",").map((value) => safeDecode(value.trim())).filter(Boolean), allowInsecure: allowInsecure || void 0 }) } } : {};
  return candidate(protocol, url.hash.slice(1), host, port, { tag: "proxy", protocol, settings, ...secured });
}
function protocolFromOutbound(outbound) {
  const protocol = String(outbound.protocol || "").toLowerCase();
  if (protocol === "vless" || protocol === "vmess" || protocol === "trojan" || protocol === "shadowsocks" || protocol === "socks" || protocol === "http") return protocol;
  throw new BaryoError("PARSER", `Unsupported outbound protocol: ${protocol || "unknown"}.`);
}
function fromOutbound(outbound, preferredName = "") {
  const protocol = protocolFromOutbound(outbound);
  const stream = outbound.streamSettings;
  const tls = stream?.tlsSettings;
  const settings = outbound.settings || {};
  const first = protocol === "vless" || protocol === "vmess" ? settings.vnext?.[0] || {} : protocol === "trojan" || protocol === "shadowsocks" ? settings.servers?.[0] || {} : settings;
  const host = String(first.address || "");
  const port = Number(first.port || 0);
  if (!host) throw new BaryoError("PARSER", "The JSON outbound is missing a host.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new BaryoError("PARSER", "The JSON outbound has an invalid port.");
  if (protocol === "vless" || protocol === "vmess") {
    const user = first.users?.[0];
    if (!user?.id || !isUuid(String(user.id))) throw new BaryoError("PARSER", `${protocol.toUpperCase()} JSON outbound needs a valid UUID.`);
  }
  if (protocol === "trojan" && !String(first.password || "")) throw new BaryoError("PARSER", "Trojan JSON outbound is missing a password.");
  if (protocol === "shadowsocks" && (!String(first.method || "") || !String(first.password || ""))) throw new BaryoError("PARSER", "Shadowsocks JSON outbound is missing cipher or password.");
  if ((protocol === "socks" || protocol === "http") && String(first.user || "") && !String(first.pass || "")) throw new BaryoError("PARSER", `${protocol.toUpperCase()} JSON outbound authentication requires a password.`);
  return candidate(protocol, preferredName || String(outbound.tag || ""), host, port, { ...outbound, tag: "proxy" }, "xray", String(outbound.description || outbound.remark || outbound.comment || ""));
}
function parseConfigInput(input) {
  const trimmed = input.trim();
  if (!trimmed) throw new BaryoError("PARSER", "No configuration was provided.");
  const lines = trimmed.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const multiLinkLines = lines.length > 1 && lines.every((line) => /^[a-z][a-z0-9+.-]*:\/\//i.test(line));
  if (multiLinkLines) {
    const profiles2 = [];
    let lastError;
    for (const line of lines) {
      try {
        profiles2.push(...parseConfigInput(line));
      } catch (error) {
        lastError = error;
      }
    }
    if (profiles2.length) return profiles2;
    throw lastError instanceof Error ? lastError : new Error("No supported configuration links were found.");
  }
  const separator = trimmed.indexOf("://");
  const scheme = separator > 0 ? `${trimmed.slice(0, separator).toLowerCase()}://` : "";
  if (scheme === "vless://") return [parseVless(trimmed.replace(/^vless:\/\//i, "vless://"))];
  if (scheme === "vmess://") return [parseVmess(trimmed.replace(/^vmess:\/\//i, "vmess://"))];
  if (scheme === "trojan://" || scheme === "trojan-go://") return [parseTrojan(trimmed.replace(/^trojan-go:\/\//i, "trojan://"))];
  if (scheme === "ss://") return [parseShadowsocks(trimmed.replace(/^ss:\/\//i, "ss://"))];
  if (scheme === "socks://" || scheme === "socks5://") return [parseProxyUri(trimmed, "socks")];
  if (scheme === "http://" || scheme === "https://") return [parseProxyUri(trimmed, "http")];
  let json;
  try {
    json = JSON.parse(trimmed);
  } catch {
    throw new BaryoError("PARSER", "Paste a VLESS, VMess, Trojan, Shadowsocks, SOCKS5/HTTP link, or a valid Xray JSON file.");
  }
  const root = json;
  const outbounds = Array.isArray(root.outbounds) ? root.outbounds : [root];
  const profiles = outbounds.filter((outbound) => ["vless", "vmess", "trojan", "shadowsocks", "socks", "http"].includes(String(outbound.protocol).toLowerCase())).map((outbound) => fromOutbound(outbound, String(outbound.tag || "")));
  if (!profiles.length) throw new BaryoError("PARSER", "No supported outbound was found in this JSON configuration.");
  return profiles;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  parseConfigInput
});
