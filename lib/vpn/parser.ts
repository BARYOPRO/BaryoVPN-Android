import type { ImportedProfile, ProfileProtocol } from "./types";
import { BaryoError } from "../../shared/_core/errors";

const BASE64_PAD = (value: string) =>
  value.padEnd(value.length + ((4 - (value.length % 4)) % 4), "=");

function base64Decode(value: string): string {
  const normalized = BASE64_PAD(value.replace(/-/g, "+").replace(/_/g, "/"));
  if (typeof globalThis.atob === "function")
    return decodeURIComponent(
      Array.from(globalThis.atob(normalized))
        .map(
          (character) =>
            `%${character.charCodeAt(0).toString(16).padStart(2, "0")}`,
        )
        .join(""),
    );
  throw new BaryoError(
    "PARSER",
    "Base64 decoding is not available in this runtime.",
  );
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function outlinePrefix(value: string): string | undefined {
  if (!value) return undefined;
  const bytes = Array.from(value, (character) => character.codePointAt(0)!);
  if (bytes.length > 16 || bytes.some((byte) => byte > 0xff))
    throw new BaryoError(
      "PARSER",
      "Outline prefixes must contain at most 16 bytes in the U+0000..U+00FF range.",
    );
  return value;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value.trim(),
  );
}

function normalizedHost(value: string): string {
  const host = value.trim();
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function firstParam(query: URLSearchParams, ...keys: string[]) {
  for (const key of keys) {
    const value = query.get(key);
    if (value !== null && value !== "") return value;
  }
  return "";
}

function splitHostPort(value: string): { host: string; port: number } {
  const trimmed = value.trim();
  const bracketed = trimmed.match(/^\[([^\]]+)]:(\d+)$/);
  if (bracketed) return { host: bracketed[1], port: Number(bracketed[2]) };
  const index = trimmed.lastIndexOf(":");
  if (index <= 0)
    throw new BaryoError(
      "PARSER",
      "The server address must include a host and port.",
    );
  const port = Number(trimmed.slice(index + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new BaryoError("PARSER", "The server port is invalid.");
  return { host: trimmed.slice(0, index), port };
}

function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined && entry !== "")
        .map(([key, entry]) => [key, stripUndefined(entry)]),
    );
  }
  return value;
}

function jsonParam(
  query: URLSearchParams,
  ...keys: string[]
): Record<string, unknown> | undefined {
  const raw = firstParam(query, ...keys);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(safeDecode(raw));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function booleanParam(
  query: URLSearchParams,
  ...keys: string[]
): boolean | undefined {
  const value = firstParam(query, ...keys).toLowerCase();
  return value === "1" || value === "true"
    ? true
    : value === "0" || value === "false"
      ? false
      : undefined;
}

function streamSettings(
  query: URLSearchParams,
  fallbackNetwork = "tcp",
): Record<string, unknown> {
  const requestedNetwork =
    firstParam(query, "type", "net", "network").toLowerCase() ||
    fallbackNetwork;
  const network =
    requestedNetwork === "raw"
      ? "tcp"
      : requestedNetwork === "websocket"
        ? "ws"
        : requestedNetwork === "splithttp"
          ? "xhttp"
          : requestedNetwork === "mkcp"
            ? "kcp"
            : requestedNetwork;
  if (network === "h2" || network === "http" || network === "quic") {
    throw new BaryoError(
      "PARSER",
      `The legacy ${requestedNetwork.toUpperCase()} transport is not supported by the bundled Xray core. Ask the provider for XHTTP, gRPC, WebSocket, TCP, or mKCP.`,
    );
  }
  if (
    !["tcp", "ws", "grpc", "httpupgrade", "xhttp", "kcp", "hysteria"].includes(
      network,
    )
  )
    throw new BaryoError(
      "PARSER",
      `Unsupported Xray transport: ${requestedNetwork}.`,
    );

  const requestedSecurity =
    firstParam(query, "security", "tls").toLowerCase() || "none";
  // XTLS was removed from modern Xray. Preserve Vision flow/metadata but
  // migrate the obsolete security label to ordinary TLS so the bundled core
  // receives a valid modern outbound instead of crashing at startup.
  const security = requestedSecurity === "xtls" ? "tls" : requestedSecurity;
  if (security === "reality" && !["tcp", "xhttp", "grpc"].includes(network))
    throw new BaryoError(
      "PARSER",
      "REALITY is compatible only with TCP, XHTTP, or gRPC in the bundled Xray core.",
    );
  if (network === "hysteria" && security !== "tls")
    throw new BaryoError("PARSER", "The Hysteria transport requires TLS.");

  const settings: Record<string, unknown> = {
    network,
    security: security === "none" ? "none" : security,
  };
  const host = firstParam(query, "host", "authority");
  const path = firstParam(query, "path", "serviceName", "service");
  const serverName = firstParam(
    query,
    "sni",
    "serverName",
    "servername",
    "server-name",
  );
  // Providers use fp, fingerprint, or uTLS interchangeably for Xray's TLS
  // ClientHello fingerprint. Keep the normalized Xray field as fingerprint.
  const fingerprint = firstParam(
    query,
    "fp",
    "fingerprint",
    "utls",
    "uTLS",
    "client-fingerprint",
    "clientFingerprint",
  );
  const alpn =
    query
      .get("alpn")
      ?.split(",")
      .map((value) => safeDecode(value.trim()))
      .filter(Boolean) ?? [];
  const packetEncoding = firstParam(query, "packetEncoding", "packet-encoding");
  const flow = firstParam(query, "flow");
  const headerType = firstParam(query, "headerType", "header") || "none";

  if (network === "tcp" && headerType !== "none")
    settings.tcpSettings = { header: { type: headerType } };
  if (network === "kcp")
    settings.kcpSettings = stripUndefined({
      mtu: Number(query.get("mtu") || 0) || undefined,
      tti: Number(query.get("tti") || 0) || undefined,
      uplinkCapacity:
        Number(query.get("up") || query.get("uplinkCapacity") || 0) ||
        undefined,
      downlinkCapacity:
        Number(query.get("down") || query.get("downlinkCapacity") || 0) ||
        undefined,
      congestion: query.get("congestion") === "1",
      readBufferSize: Number(query.get("readBufferSize") || 0) || undefined,
      writeBufferSize: Number(query.get("writeBufferSize") || 0) || undefined,
      header: { type: headerType },
      seed: safeDecode(query.get("seed") || ""),
    });
  if (network === "ws") {
    const earlyData = Number(firstParam(query, "ed", "maxEarlyData") || 0);
    const earlyDataHeaderName =
      firstParam(query, "eh", "earlyDataHeaderName") || undefined;
    const acceptProxyProtocol = firstParam(
      query,
      "acceptProxyProtocol",
    ).toLowerCase();
    if (!Number.isInteger(earlyData) || earlyData < 0 || earlyData > 16384)
      throw new BaryoError(
        "PARSER",
        "WebSocket early-data must be between 0 and 16384 bytes.",
      );
    settings.wsSettings = stripUndefined({
      path: safeDecode(path || "/"),
      headers: host ? { Host: safeDecode(host) } : {},
      maxEarlyData: earlyData || undefined,
      earlyDataHeaderName: earlyDataHeaderName
        ? safeDecode(earlyDataHeaderName)
        : undefined,
      acceptProxyProtocol:
        acceptProxyProtocol === "1" ||
        acceptProxyProtocol === "true" ||
        undefined,
    });
  }
  if (network === "grpc")
    settings.grpcSettings = stripUndefined({
      serviceName: safeDecode(path) || undefined,
      authority: safeDecode(host) || undefined,
      multiMode:
        booleanParam(query, "multiMode") ??
        (firstParam(query, "mode").toLowerCase() === "multi"
          ? true
          : undefined),
    });
  if (network === "httpupgrade") {
    const headers =
      jsonParam(query, "headers", "httpHeaders") ||
      (host ? { Host: safeDecode(host) } : undefined);
    settings.httpupgradeSettings = stripUndefined({
      path: safeDecode(path || "/"),
      host: host || undefined,
      headers,
    });
  }
  if (network === "xhttp") {
    const extra = jsonParam(query, "extra", "xhttpExtra");
    settings.xhttpSettings = stripUndefined({
      path: safeDecode(path || "/"),
      host: host || undefined,
      mode: firstParam(query, "mode") || undefined,
      extra: extra || undefined,
      scMaxEachPostBytes:
        firstParam(query, "scMaxEachPostBytes", "sc-max-each-post-bytes") ||
        undefined,
      xPaddingBytes:
        firstParam(query, "xPaddingBytes", "x-padding-bytes") || undefined,
      noGRPCHeader: booleanParam(query, "noGRPCHeader", "no-grpc-header"),
    });
  }
  if (packetEncoding) settings.packetEncoding = packetEncoding;

  const allowInsecure =
    firstParam(query, "allowInsecure", "insecure").toLowerCase() === "1" ||
    firstParam(query, "allowInsecure", "insecure").toLowerCase() === "true";
  if (security === "reality") {
    settings.realitySettings = {
      show: false,
      serverName: serverName || undefined,
      fingerprint: fingerprint || undefined,
      publicKey: safeDecode(query.get("pbk") || query.get("publicKey") || ""),
      shortId: safeDecode(query.get("sid") || query.get("shortId") || ""),
      spiderX: safeDecode(query.get("spx") || query.get("spiderX") || ""),
    };
  } else if (security === "tls") {
    settings.tlsSettings = {
      serverName: serverName || undefined,
      fingerprint: fingerprint || undefined,
      alpn: alpn.length ? alpn : undefined,
      allowInsecure: allowInsecure || undefined,
      pinnedPeerCertSha256:
        query.get("pcs") || query.get("pinnedPeerCertSha256") || undefined,
      verifyPeerCertByName:
        query.get("vcn") || query.get("verifyPeerCertByName") || undefined,
    };
  }
  return stripUndefined(settings) as Record<string, unknown>;
}

function candidate(
  protocol: ProfileProtocol,
  name: string,
  host: string,
  port: number,
  outbound: Record<string, unknown>,
  kind: ImportedProfile["kind"] = "xray",
  description?: string,
): ImportedProfile {
  if (!host.trim() || host === "Unknown host")
    throw new BaryoError("PARSER", "Missing host.");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new BaryoError("PARSER", "Invalid port.");
  const normalizedDescription = description?.trim();
  return {
    protocol,
    name: safeDecode(name) || "Miscellaneous",
    ...(normalizedDescription ? { description: normalizedDescription } : {}),
    host,
    port,
    outbound,
    kind: "xray",
  } as ImportedProfile;
}

function parseVless(uri: string): ImportedProfile {
  const url = new URL(uri);
  const host = normalizedHost(url.hostname);
  const id = decodeURIComponent(url.username);
  if (!id || !isUuid(id))
    throw new BaryoError("PARSER", "VLESS configuration needs a valid UUID.");
  const port = Number(
    url.port ||
      (["tls", "xtls", "reality"].includes(
        (url.searchParams.get("security") || "").toLowerCase(),
      )
        ? 443
        : 80),
  );
  const query = url.searchParams;
  const packetEncoding =
    query.get("packetEncoding") || query.get("packet-encoding") || undefined;
  const user = {
    id,
    encryption: query.get("encryption") || "none",
    flow: query.get("flow") || undefined,
    packetEncoding,
    level: 8,
  };
  const outbound = {
    tag: "proxy",
    protocol: "vless",
    settings: { vnext: [{ address: host, port, users: [user] }] },
    streamSettings: streamSettings(query),
  };
  return candidate(
    "vless",
    url.hash.slice(1),
    host,
    port,
    stripUndefined(outbound) as Record<string, unknown>,
  );
}

function parseTrojan(uri: string): ImportedProfile {
  const url = new URL(uri);
  const host = normalizedHost(url.hostname);
  const password = safeDecode(url.username);
  if (!password)
    throw new BaryoError("PARSER", "Trojan configuration has no password.");
  const port = Number(url.port || 443);
  const query = new URLSearchParams(url.searchParams);
  if (!query.has("security")) query.set("security", "tls");
  if (
    (query.get("security") || "").toLowerCase() === "tls" &&
    !query.has("sni")
  )
    query.set("sni", host);
  const outbound = {
    tag: "proxy",
    protocol: "trojan",
    settings: { servers: [{ address: host, port, password, level: 8 }] },
    streamSettings: streamSettings(query),
  };
  return candidate(
    "trojan",
    url.hash.slice(1),
    host,
    port,
    stripUndefined(outbound) as Record<string, unknown>,
  );
}

function parseVmess(uri: string): ImportedProfile {
  const encoded = uri.slice("vmess://".length).split("#")[0];
  let data: Record<string, string>;
  try {
    data = JSON.parse(base64Decode(encoded));
  } catch {
    throw new BaryoError("PARSER", "The VMess link is not valid Base64 JSON.");
  }
  const host = data.add || data.host;
  const port = Number(data.port || 443);
  if (!host)
    throw new BaryoError("PARSER", "VMess configuration is missing a host.");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new BaryoError("PARSER", "VMess configuration has an invalid port.");
  if (!data.id || !isUuid(data.id))
    throw new BaryoError("PARSER", "VMess configuration needs a valid UUID.");
  const tlsValue = String(data.tls || data.security || "").toLowerCase();
  const normalizedTlsValue = tlsValue === "xtls" ? "tls" : tlsValue;
  const query = new URLSearchParams({
    type: data.net || data.type || "tcp",
    security: ["tls", "reality"].includes(normalizedTlsValue)
      ? normalizedTlsValue
      : "none",
    host: data.host || data.authority || "",
    path: data.path || data.serviceName || "",
    sni: data.sni || data.servername || data.serverName || data.host || "",
    alpn: Array.isArray(data.alpn) ? data.alpn.join(",") : data.alpn || "",
    fp:
      data.fp ||
      data.fingerprint ||
      data.utls ||
      data["client-fingerprint"] ||
      "",
    pbk: data.pbk || data.publicKey || "",
    sid: data.sid || data.shortId || "",
  });
  const vmessUser = {
    id: data.id,
    alterId: Number(data.aid || data.alterId || 0),
    security: data.scy || data.cipher || "auto",
    level: 8,
    ...(data.flow ? { flow: data.flow } : {}),
    ...(data.packetEncoding || data["packet-encoding"]
      ? { packetEncoding: data.packetEncoding || data["packet-encoding"] }
      : {}),
  };
  const outbound = {
    tag: "proxy",
    protocol: "vmess",
    settings: { vnext: [{ address: host, port, users: [vmessUser] }] },
    streamSettings: streamSettings(query, data.net || "tcp"),
  };
  return candidate(
    "vmess",
    data.ps || "",
    host,
    port,
    stripUndefined(outbound) as Record<string, unknown>,
    "xray",
    data.description || data.remark || data.comment,
  );
}

function parseHysteria2(uri: string): ImportedProfile {
  const url = new URL(uri);
  const host = normalizedHost(url.hostname);
  const auth = safeDecode(url.username);
  const port = Number(url.port || 443);
  if (!auth)
    throw new BaryoError("PARSER", "Hysteria2 configuration has no password.");
  if (url.searchParams.get("obfs"))
    throw new BaryoError(
      "PARSER",
      "This Hysteria2 profile uses obfuscation. The bundled Xray core accepts Hysteria2 TLS profiles, but not URI obfuscation yet.",
    );
  if (url.searchParams.get("ech"))
    throw new BaryoError(
      "PARSER",
      "This Hysteria2 profile uses ECH, which is not available in the bundled Xray configuration path.",
    );
  const serverName =
    firstParam(url.searchParams, "sni", "serverName", "servername") || host;
  const insecure =
    firstParam(url.searchParams, "insecure").toLowerCase() === "1" ||
    firstParam(url.searchParams, "insecure").toLowerCase() === "true";
  const pin = firstParam(url.searchParams, "pinSHA256", "pinSha256");
  const outbound = {
    tag: "proxy",
    protocol: "hysteria",
    settings: { version: 2, address: host, port },
    streamSettings: {
      method: "hysteria",
      security: "tls",
      tlsSettings: stripUndefined({
        serverName,
        ...(insecure ? { allowInsecure: true } : {}),
        ...(pin ? { pinnedPeerCertSha256: pin } : {}),
      }),
      hysteriaSettings: { version: 2, auth },
    },
  };
  return candidate(
    "hysteria2",
    url.hash.slice(1),
    host,
    port,
    stripUndefined(outbound) as Record<string, unknown>,
  );
}

function parseShadowsocks(uri: string): ImportedProfile {
  const withoutScheme = uri.slice("ss://".length);
  const [bodyWithFragment, fragment = ""] = withoutScheme.split("#", 2);
  const body = bodyWithFragment.split("?")[0];
  let credentials = "";
  let endpoint = "";
  if (body.includes("@")) {
    const at = body.lastIndexOf("@");
    const encodedCredentials = body.slice(0, at);
    const address = body.slice(at + 1);
    credentials = encodedCredentials.includes(":")
      ? safeDecode(encodedCredentials)
      : base64Decode(safeDecode(encodedCredentials));
    endpoint = safeDecode(address);
  } else {
    const decoded = base64Decode(safeDecode(body));
    const at = decoded.lastIndexOf("@");
    credentials = safeDecode(decoded.slice(0, at));
    endpoint = safeDecode(decoded.slice(at + 1));
  }
  const separator = credentials.indexOf(":");
  if (separator < 1)
    throw new BaryoError(
      "PARSER",
      "Shadowsocks configuration is missing encryption method or password.",
    );
  const { host, port } = splitHostPort(endpoint.replace(/\/$/, ""));
  const query = new URLSearchParams(
    withoutScheme.includes("?")
      ? withoutScheme.split("?")[1]?.split("#")[0] || ""
      : "",
  );
  const prefix = outlinePrefix(firstParam(query, "prefix"));
  const method = credentials.slice(0, separator);
  if (prefix && method.toLowerCase().startsWith("2022-"))
    throw new BaryoError(
      "PARSER",
      "Outline prefix salts are not supported with Shadowsocks 2022 ciphers.",
    );
  if (prefix && Array.from(prefix).length > (method.toLowerCase() === "aes-128-gcm" ? 8 : 16))
    throw new BaryoError(
      "PARSER",
      "This Outline prefix is too long for the selected cipher while preserving random salt bytes.",
    );
  const plugin = firstParam(query, "plugin");
  const pluginOpts = firstParam(query, "plugin-opts", "pluginOpts");
  return candidate("shadowsocks", fragment, host, port, {
    tag: "proxy",
    protocol: "shadowsocks",
    settings: {
      servers: [
        {
          address: host,
          port,
          method,
          password: credentials.slice(separator + 1),
          level: 8,
          ...(prefix ? { tcpPrefix: prefix } : {}),
          ...(plugin ? { plugin } : {}),
          ...(pluginOpts ? { pluginOpts } : {}),
        },
      ],
    },
  });
}

function parseProxyUri(
  uri: string,
  protocol: "socks" | "http",
): ImportedProfile {
  const url = new URL(uri);
  const host = normalizedHost(url.hostname);
  const port = Number(
    url.port ||
      (protocol === "http" && url.protocol === "https:"
        ? 443
        : protocol === "socks"
          ? 1080
          : 80),
  );
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new BaryoError(
      "PARSER",
      `${protocol.toUpperCase()} configuration is missing a valid host or port.`,
    );
  const user = safeDecode(url.username);
  const pass = safeDecode(url.password);
  if (user && !pass)
    throw new BaryoError(
      "PARSER",
      `${protocol.toUpperCase()} authentication requires both username and password.`,
    );
  const settings = stripUndefined({
    address: host,
    port,
    user: user || undefined,
    pass: pass || undefined,
    level: user ? 8 : undefined,
  });
  const security = firstParam(
    url.searchParams,
    "security",
    "tls",
  ).toLowerCase();
  const allowInsecure =
    firstParam(url.searchParams, "allowInsecure", "insecure").toLowerCase() ===
      "1" ||
    firstParam(url.searchParams, "allowInsecure", "insecure").toLowerCase() ===
      "true";
  const secured =
    protocol === "http" && url.protocol === "https:"
      ? {
          streamSettings: {
            network: "tcp",
            security: security === "none" ? "none" : "tls",
            tlsSettings: stripUndefined({
              serverName:
                firstParam(
                  url.searchParams,
                  "sni",
                  "serverName",
                  "servername",
                ) || host,
              fingerprint:
                firstParam(
                  url.searchParams,
                  "fp",
                  "fingerprint",
                  "utls",
                  "uTLS",
                ) || undefined,
              alpn: url.searchParams
                .get("alpn")
                ?.split(",")
                .map((value) => safeDecode(value.trim()))
                .filter(Boolean),
              allowInsecure: allowInsecure || undefined,
            }),
          },
        }
      : {};
  return candidate(protocol, url.hash.slice(1), host, port, {
    tag: "proxy",
    protocol,
    settings,
    ...secured,
  });
}

function protocolFromOutbound(
  outbound: Record<string, unknown>,
): ProfileProtocol {
  const protocol = String(outbound.protocol || "").toLowerCase();
  if (
    protocol === "vless" ||
    protocol === "vmess" ||
    protocol === "trojan" ||
    protocol === "hysteria" ||
    protocol === "shadowsocks" ||
    protocol === "socks" ||
    protocol === "http"
  )
    return protocol === "hysteria" ? "hysteria2" : protocol;
  throw new BaryoError(
    "PARSER",
    `Unsupported outbound protocol: ${protocol || "unknown"}.`,
  );
}

function fromOutbound(
  outbound: Record<string, unknown>,
  preferredName = "",
): ImportedProfile {
  const protocol = protocolFromOutbound(outbound);
  const stream = outbound.streamSettings as Record<string, unknown> | undefined;
  const tls = stream?.tlsSettings as Record<string, unknown> | undefined;
  const settings = (outbound.settings || {}) as Record<string, unknown>;
  const first =
    protocol === "vless" || protocol === "vmess"
      ? (settings.vnext as Array<Record<string, unknown>> | undefined)?.[0] ||
        {}
      : protocol === "trojan" || protocol === "shadowsocks"
        ? (
            settings.servers as Array<Record<string, unknown>> | undefined
          )?.[0] || {}
        : settings;
  const host = String(first.address || "");
  const port = Number(first.port || 0);
  if (!host)
    throw new BaryoError("PARSER", "The JSON outbound is missing a host.");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new BaryoError("PARSER", "The JSON outbound has an invalid port.");
  if (protocol === "vless" || protocol === "vmess") {
    const user = (
      first.users as Array<Record<string, unknown>> | undefined
    )?.[0];
    if (!user?.id || !isUuid(String(user.id)))
      throw new BaryoError(
        "PARSER",
        `${protocol.toUpperCase()} JSON outbound needs a valid UUID.`,
      );
  }
  if (protocol === "trojan" && !String(first.password || ""))
    throw new BaryoError(
      "PARSER",
      "Trojan JSON outbound is missing a password.",
    );
  if (
    protocol === "shadowsocks" &&
    (!String(first.method || "") || !String(first.password || ""))
  )
    throw new BaryoError(
      "PARSER",
      "Shadowsocks JSON outbound is missing cipher or password.",
    );
  if (
    (protocol === "socks" || protocol === "http") &&
    String(first.user || "") &&
    !String(first.pass || "")
  )
    throw new BaryoError(
      "PARSER",
      `${protocol.toUpperCase()} JSON outbound is missing a password.`,
    );
  if (
    protocol === "hysteria2" &&
    (Number(settings.version) !== 2 || !String(first.address || ""))
  )
    throw new BaryoError(
      "PARSER",
      "Hysteria2 JSON outbound needs version 2 and a server address.",
    );
  // XTLS was removed from modern Xray. Migrate only the obsolete label and
  // its legacy settings container; credentials and VLESS Vision flow remain
  // untouched. This makes old JSON safe without inventing new server data.
  const normalizedStream =
    stream && String(stream.security || "").toLowerCase() === "xtls"
      ? {
          ...stream,
          security: "tls",
          ...(stream.tlsSettings
            ? {}
            : stream.xtlsSettings
              ? { tlsSettings: stream.xtlsSettings }
              : {}),
        }
      : stream;
  const normalizedOutbound = {
    ...outbound,
    tag: "proxy",
    ...(normalizedStream ? { streamSettings: normalizedStream } : {}),
  };
  return candidate(
    protocol,
    preferredName || String(outbound.tag || ""),
    host,
    port,
    normalizedOutbound,
    "xray",
    String(outbound.description || outbound.remark || outbound.comment || ""),
  );
}

export function parseConfigInput(input: string): ImportedProfile[] {
  const trimmed = input.trim();
  if (!trimmed)
    throw new BaryoError("PARSER", "No configuration was provided.");
  const lines = trimmed
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const multiLinkLines =
    lines.length > 1 &&
    lines.every((line) => /^[a-z][a-z0-9+.-]*:\/\//i.test(line));
  if (multiLinkLines) {
    const profiles: ImportedProfile[] = [];
    let lastError: unknown;
    for (const line of lines) {
      try {
        profiles.push(...parseConfigInput(line));
      } catch (error) {
        lastError = error;
      }
    }
    if (profiles.length) return profiles;
    throw lastError instanceof Error
      ? lastError
      : new Error("No supported configuration links were found.");
  }
  const separator = trimmed.indexOf("://");
  const scheme =
    separator > 0 ? `${trimmed.slice(0, separator).toLowerCase()}://` : "";
  if (scheme === "vless://")
    return [parseVless(trimmed.replace(/^vless:\/\//i, "vless://"))];
  if (scheme === "vmess://")
    return [parseVmess(trimmed.replace(/^vmess:\/\//i, "vmess://"))];
  if (scheme === "trojan://" || scheme === "trojan-go://")
    return [parseTrojan(trimmed.replace(/^trojan-go:\/\//i, "trojan://"))];
  if (scheme === "hysteria2://" || scheme === "hy2://")
    return [parseHysteria2(trimmed.replace(/^hy2:\/\//i, "hysteria2://"))];
  if (scheme === "ss://")
    return [parseShadowsocks(trimmed.replace(/^ss:\/\//i, "ss://"))];
  if (scheme === "socks://" || scheme === "socks5://")
    return [parseProxyUri(trimmed, "socks")];
  if (scheme === "http://" || scheme === "https://")
    return [parseProxyUri(trimmed, "http")];
  if (scheme === "tuic://")
    throw new BaryoError(
      "PARSER",
      "TUIC v5 was detected, but this build uses Xray-core and its bundled core does not include a TUIC outbound. Import a VLESS + XHTTP profile, or use a TUIC-capable sing-box build.",
    );

  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    throw new BaryoError(
      "PARSER",
      "Paste a VLESS + XHTTP, VMess, Trojan, Hysteria2, Shadowsocks, SOCKS5/HTTP link, or a valid Xray JSON file. TUIC v5 requires a TUIC-capable core and is not executable in this Xray build.",
    );
  }
  const root = json as Record<string, unknown>;
  const outbounds = Array.isArray(root.outbounds)
    ? (root.outbounds as Array<Record<string, unknown>>)
    : [root];
  const profiles = outbounds
    .filter((outbound) =>
      ["vless", "vmess", "trojan", "hysteria", "shadowsocks", "socks", "http"].includes(
        String(outbound.protocol).toLowerCase(),
      ),
    )
    .map((outbound) => fromOutbound(outbound, String(outbound.tag || "")));
  if (!profiles.length)
    throw new BaryoError(
      "PARSER",
      "No supported outbound was found. VLESS + XHTTP, VMess, Trojan, Hysteria2, Shadowsocks, SOCKS5 and HTTP are supported; TUIC v5 requires a different core.",
    );
  return profiles;
}
