import { parse as parseYaml } from "yaml";

import { parseConfigInput } from "./parser";
import type {
  ImportedProfile,
  SubscriptionFetchResult,
  SubscriptionFormat,
  SubscriptionParseResult,
  SubscriptionQuota,
  SubscriptionSkipReason,
  SubscriptionSkippedEntry,
} from "./types";

const MAX_SUBSCRIPTION_BYTES = 2 * 1024 * 1024;
const SUBSCRIPTION_TIMEOUT_MS = 30_000;
const MAX_PROFILES_PER_SUBSCRIPTION = 5000;
const SUPPORTED_SCHEMES = [
  "vless://",
  "vmess://",
  "trojan://",
  "trojan-go://",
  "hysteria2://",
  "hy2://",
  "ss://",
  "socks://",
  "socks5://",
  "http://",
  "https://",
];
const SUPPORTED_PROTOCOLS = [
  "shadowsocks",
  "vmess",
  "vless",
  "trojan",
  "hysteria",
  "socks",
  "http",
];

type ObjectRecord = Record<string, unknown>;

type ResultAccumulator = {
  format: SubscriptionFormat;
  profiles: ImportedProfile[];
  totalCount: number;
  duplicateCount: number;
  unsupportedCount: number;
  invalidCount: number;
  skippedReasons: SubscriptionSkippedEntry[];
  seen: Set<string>;
};

export class SubscriptionPayloadError extends Error {
  constructor(
    message: string,
    readonly result: SubscriptionParseResult,
  ) {
    super(message);
    this.name = "SubscriptionPayloadError";
  }
}

function isRecord(value: unknown): value is ObjectRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function enabled(value: unknown) {
  return value === true || value === "true";
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value.trim(),
  );
}

function decodeBase64(value: string): string | null {
  const compact = value.replace(/\s/g, "");
  if (compact.length < 16 || !/^[A-Za-z0-9+/_=-]+$/.test(compact)) return null;
  try {
    const normalized = compact
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(compact.length + ((4 - (compact.length % 4)) % 4), "=");
    const binary = globalThis.atob(normalized);
    return decodeURIComponent(
      Array.from(binary)
        .map(
          (character) =>
            `%${character.charCodeAt(0).toString(16).padStart(2, "0")}`,
        )
        .join(""),
    );
  } catch {
    return null;
  }
}

function profileKey(profile: ImportedProfile) {
  return `${profile.protocol}|${profile.host.trim().toLowerCase()}|${profile.port}|${JSON.stringify(profile.outbound)}`;
}

function safeEntryLabel(value: string, fallback: string) {
  const scheme = value
    .trim()
    .match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1]
    ?.toLowerCase();
  return scheme ? `${scheme}://…` : fallback;
}

function classifyFailure(
  error: unknown,
  raw = "",
): { reason: SubscriptionSkipReason; detail: string } {
  const message =
    error instanceof Error ? error.message : "The entry could not be parsed.";
  const normalized = message.toLowerCase();
  const scheme = raw
    .trim()
    .match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1]
    ?.toLowerCase();
  if (scheme && !SUPPORTED_SCHEMES.some((value) => value === `${scheme}://`))
    return {
      reason: "unsupported protocol",
      detail: `Unsupported protocol: ${scheme}.`,
    };
  if (
    /unsupported|legacy .*transport|transport .*not supported/.test(normalized)
  )
    return { reason: "unsupported protocol", detail: message };
  if (/uuid|password|cipher|authentication/.test(normalized))
    return { reason: "missing UUID/password", detail: message };
  if (/host|server address|hostname|server is missing/.test(normalized))
    return { reason: "missing host", detail: message };
  if (/port/.test(normalized))
    return { reason: "invalid port", detail: message };
  if (
    /base64 json/.test(normalized) ||
    (/json|yaml/.test(normalized) && /^\s*[\[{]/.test(raw))
  )
    return { reason: "invalid JSON/YAML", detail: message };
  return { reason: "invalid URI", detail: message };
}

function makeAccumulator(format: SubscriptionFormat): ResultAccumulator {
  return {
    format,
    profiles: [],
    totalCount: 0,
    duplicateCount: 0,
    unsupportedCount: 0,
    invalidCount: 0,
    skippedReasons: [],
    seen: new Set(),
  };
}

function addSkip(
  accumulator: ResultAccumulator,
  index: number,
  reason: SubscriptionSkipReason,
  detail: string,
  entry?: string,
) {
  if (reason === "duplicate profile") accumulator.duplicateCount += 1;
  else if (reason === "unsupported protocol") accumulator.unsupportedCount += 1;
  else accumulator.invalidCount += 1;
  accumulator.skippedReasons.push({
    index,
    reason,
    detail,
    ...(entry ? { entry } : {}),
  });
}

function addProfiles(
  accumulator: ResultAccumulator,
  index: number,
  candidates: ImportedProfile[],
  entry?: string,
) {
  if (!candidates.length) {
    addSkip(
      accumulator,
      index,
      "unsupported protocol",
      "No supported profile was found in this entry.",
      entry,
    );
    return;
  }
  for (const profile of candidates) {
    const key = profileKey(profile);
    if (accumulator.seen.has(key)) {
      addSkip(
        accumulator,
        index,
        "duplicate profile",
        "This profile is duplicated in the subscription payload.",
        entry,
      );
      continue;
    }
    if (accumulator.profiles.length >= MAX_PROFILES_PER_SUBSCRIPTION) {
      addSkip(
        accumulator,
        index,
        "profile limit exceeded",
        `The subscription limit is ${MAX_PROFILES_PER_SUBSCRIPTION} profiles.`,
        entry,
      );
      continue;
    }
    accumulator.seen.add(key);
    accumulator.profiles.push(profile);
  }
}

function parseEntry(
  accumulator: ResultAccumulator,
  index: number,
  entry: string,
  label?: string,
) {
  accumulator.totalCount += 1;
  const trimmed = entry.trim();
  if (!trimmed) {
    addSkip(accumulator, index, "invalid URI", "The entry is empty.", label);
    return;
  }
  const scheme = trimmed
    .match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1]
    ?.toLowerCase();
  if (
    scheme &&
    !SUPPORTED_SCHEMES.some((supported) => supported === `${scheme}://`)
  ) {
    addSkip(
      accumulator,
      index,
      "unsupported protocol",
      `Unsupported protocol: ${scheme}.`,
      label ?? safeEntryLabel(trimmed, `Entry ${index}`),
    );
    return;
  }
  try {
    addProfiles(
      accumulator,
      index,
      parseConfigInput(trimmed),
      label ?? safeEntryLabel(trimmed, `Entry ${index}`),
    );
  } catch (error) {
    const failure = classifyFailure(error, trimmed);
    addSkip(
      accumulator,
      index,
      failure.reason,
      failure.detail,
      label ?? safeEntryLabel(trimmed, `Entry ${index}`),
    );
  }
}

function finalize(accumulator: ResultAccumulator): SubscriptionParseResult {
  const skippedCount = accumulator.skippedReasons.length;
  return {
    profiles: accumulator.profiles,
    format: accumulator.format,
    importedCount: accumulator.profiles.length,
    skippedCount,
    duplicateCount: accumulator.duplicateCount,
    unsupportedCount: accumulator.unsupportedCount,
    invalidCount: accumulator.invalidCount,
    totalCount: accumulator.totalCount,
    skippedReasons: accumulator.skippedReasons,
    skipped: skippedCount,
  };
}

function rejectEmpty(result: SubscriptionParseResult): never {
  const reasonSummary = result.skippedReasons.length
    ? ` Rejected entries: ${result.skippedReasons.map((item) => `#${item.index} ${item.reason}`).join("; ")}.`
    : "";
  throw new SubscriptionPayloadError(
    `No valid supported profiles were found in this subscription.${reasonSummary}`,
    result,
  );
}

function parseUriList(
  value: string,
  format: Extract<SubscriptionFormat, "uri-list" | "base64-uri-list">,
) {
  const accumulator = makeAccumulator(format);
  const lines = value
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    // Subscription metadata (userinfo, title, update interval, support URL)
    // is not a proxy URI. Do not show it as a failed configuration.
    .filter((item) => Boolean(item) && !item.startsWith("#"));
  lines.forEach((line, index) => parseEntry(accumulator, index + 1, line));
  return finalize(accumulator);
}

function toXrayOutbound(proxy: ObjectRecord): ObjectRecord {
  const rawType = text(proxy.type).toLowerCase();
  const protocol =
    rawType === "ss"
      ? "shadowsocks"
      : rawType === "socks5"
        ? "socks"
        : rawType === "https"
          ? "http"
          : rawType === "hysteria2" || rawType === "hy2"
            ? "hysteria"
            : rawType;
  if (!SUPPORTED_PROTOCOLS.includes(protocol))
    throw new Error(`Unsupported proxy type: ${rawType || "unknown"}`);
  const host = text(proxy.server).trim();
  const port = Number(proxy.port);
  if (!host) throw new Error("Missing host.");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid port.");

  const requestedNetwork = text(
    proxy.network || proxy.net || "tcp",
  ).toLowerCase();
  const network =
    requestedNetwork === "splithttp"
      ? "xhttp"
      : requestedNetwork === "http-upgrade"
        ? "httpupgrade"
        : requestedNetwork;
  const reality = isRecord(proxy["reality-opts"]) ? proxy["reality-opts"] : {};
  const isReality = Object.keys(reality).length > 0;
  const legacyXtls =
    text(proxy.security).toLowerCase() === "xtls" || enabled(proxy.xtls);
  // Migrate legacy XTLS to TLS; keep VLESS flow (including Vision) intact.
  const tls =
    enabled(proxy.tls) ||
    legacyXtls ||
    isReality ||
    Boolean(
      proxy.utls ||
      proxy.uTLS ||
      proxy.fingerprint ||
      proxy["client-fingerprint"],
    );
  const allowInsecure = enabled(proxy["skip-cert-verify"]);
  const sni = text(
    proxy.servername ||
      proxy.serverName ||
      proxy.sni ||
      proxy["server-name"] ||
      reality["server-name"],
  );
  const fingerprint = text(
    proxy["client-fingerprint"] ||
      proxy.clientFingerprint ||
      proxy.fingerprint ||
      proxy.fp ||
      proxy.utls ||
      proxy.uTLS,
  );
  const alpn = Array.isArray(proxy.alpn)
    ? proxy.alpn.map(text).filter(Boolean)
    : text(proxy.alpn)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const streamSettings: ObjectRecord = {
    network,
    security: isReality ? "reality" : tls ? "tls" : "none",
  };
  const wsOptions = isRecord(proxy["ws-opts"]) ? proxy["ws-opts"] : {};
  const grpcOptions = isRecord(proxy["grpc-opts"]) ? proxy["grpc-opts"] : {};
  const httpUpgradeOptions = isRecord(proxy["httpupgrade-opts"])
    ? proxy["httpupgrade-opts"]
    : isRecord(proxy["http-upgrade-opts"])
      ? proxy["http-upgrade-opts"]
      : {};
  const xhttpOptions = isRecord(proxy["xhttp-opts"])
    ? proxy["xhttp-opts"]
    : isRecord(proxy["splithttp-opts"])
      ? proxy["splithttp-opts"]
      : {};
  if (network === "ws") {
    const maxEarlyData = Number(
      wsOptions["max-early-data"] || wsOptions.maxEarlyData || 0,
    );
    if (
      !Number.isInteger(maxEarlyData) ||
      maxEarlyData < 0 ||
      maxEarlyData > 16384
    )
      throw new Error(
        "WebSocket early-data must be between 0 and 16384 bytes.",
      );
    streamSettings.wsSettings = {
      path: text(wsOptions.path || "/"),
      headers: isRecord(wsOptions.headers) ? wsOptions.headers : {},
      ...(maxEarlyData > 0 ? { maxEarlyData } : {}),
      ...(text(
        wsOptions["early-data-header-name"] || wsOptions.earlyDataHeaderName,
      )
        ? {
            earlyDataHeaderName: text(
              wsOptions["early-data-header-name"] ||
                wsOptions.earlyDataHeaderName,
            ),
          }
        : {}),
      ...(enabled(wsOptions["v2ray-http-upgrade"]) ||
      enabled(wsOptions.acceptProxyProtocol)
        ? { acceptProxyProtocol: true }
        : {}),
    };
  }
  if (network === "grpc")
    streamSettings.grpcSettings = {
      serviceName: text(
        grpcOptions["grpc-service-name"] || grpcOptions.serviceName,
      ),
      authority: text(grpcOptions.authority) || undefined,
    };
  if (network === "httpupgrade")
    streamSettings.httpupgradeSettings = {
      path: text(httpUpgradeOptions.path || proxy.path || "/"),
      host: text(httpUpgradeOptions.host || proxy.host || sni) || undefined,
      headers: isRecord(httpUpgradeOptions.headers)
        ? httpUpgradeOptions.headers
        : undefined,
    };
  if (network === "xhttp")
    streamSettings.xhttpSettings = {
      path: text(xhttpOptions.path || proxy.path || "/"),
      host: text(xhttpOptions.host || proxy.host || sni) || undefined,
      mode: text(xhttpOptions.mode || proxy.mode) || undefined,
      extra: isRecord(xhttpOptions.extra) ? xhttpOptions.extra : undefined,
      scMaxEachPostBytes:
        text(
          xhttpOptions.scMaxEachPostBytes ||
            xhttpOptions["sc-max-each-post-bytes"],
        ) || undefined,
      xPaddingBytes:
        text(xhttpOptions.xPaddingBytes || xhttpOptions["x-padding-bytes"]) ||
        undefined,
      noGRPCHeader: xhttpOptions.noGRPCHeader ?? xhttpOptions["no-grpc-header"],
    };
  if (isReality) {
    streamSettings.realitySettings = {
      show: false,
      serverName: sni || undefined,
      fingerprint: fingerprint || "chrome",
      publicKey: text(reality["public-key"] || reality.pbk),
      shortId: text(reality["short-id"] || reality.sid),
      spiderX: text(reality["spider-x"] || reality.spx),
    };
  } else if (tls) {
    streamSettings.tlsSettings = {
      serverName: sni || undefined,
      fingerprint: fingerprint || undefined,
      alpn: alpn.length ? alpn : undefined,
      allowInsecure: allowInsecure || undefined,
      pinnedPeerCertSha256:
        text(proxy.pcs || proxy.pinnedPeerCertSha256) || undefined,
      verifyPeerCertByName:
        text(proxy.vcn || proxy.verifyPeerCertByName) || undefined,
    };
  }

  if (protocol === "hysteria") {
    const auth = text(proxy.auth || proxy.password);
    if (!auth) throw new Error("Hysteria2 is missing password/auth.");
    if (proxy.obfs || proxy["obfs-password"] || proxy.ech)
      throw new Error(
        "This Hysteria2 entry uses obfuscation or ECH, which the bundled Xray configuration path does not support yet.",
      );
    return {
      tag: text(proxy.name) || "proxy",
      protocol,
      settings: { version: 2, address: host, port },
      streamSettings: {
        method: "hysteria",
        security: "tls",
        tlsSettings: {
          serverName: sni || host,
          ...(allowInsecure ? { allowInsecure: true } : {}),
          ...(text(proxy.pcs || proxy.pinSHA256)
            ? { pinnedPeerCertSha256: text(proxy.pcs || proxy.pinSHA256) }
            : {}),
        },
        hysteriaSettings: { version: 2, auth },
      },
    };
  }

  if (protocol === "shadowsocks") {
    const method = text(proxy.cipher);
    const password = text(proxy.password);
    if (!method || !password)
      throw new Error("Shadowsocks is missing cipher or password.");
    return {
      tag: text(proxy.name) || "proxy",
      protocol,
      settings: {
        servers: [{ address: host, port, method, password, level: 8 }],
      },
      streamSettings,
    };
  }
  if (protocol === "trojan") {
    const password = text(proxy.password);
    if (!password) throw new Error("Trojan is missing password.");
    return {
      tag: text(proxy.name) || "proxy",
      protocol,
      settings: { servers: [{ address: host, port, password, level: 8 }] },
      streamSettings,
    };
  }
  if (protocol === "socks" || protocol === "http") {
    const user = text(proxy.username || proxy.user);
    const pass = text(proxy.password || proxy.pass);
    if (user && !pass)
      throw new Error(
        `${protocol.toUpperCase()} authentication requires a password.`,
      );
    return {
      tag: text(proxy.name) || "proxy",
      protocol,
      settings: {
        address: host,
        port,
        user: user || undefined,
        pass: pass || undefined,
        level: user ? 8 : undefined,
      },
      ...(protocol === "http" && tls ? { streamSettings } : {}),
    };
  }
  const id = text(proxy.uuid || proxy.id);
  if (!id || !isUuid(id))
    throw new Error(`${protocol.toUpperCase()} is missing a valid UUID.`);
  const user =
    protocol === "vless"
      ? {
          id,
          encryption: text(proxy.encryption || "none"),
          flow: text(proxy.flow) || undefined,
          level: 8,
        }
      : {
          id,
          alterId: Number(proxy["alter-id"] || proxy.alterId || 0),
          security: text(proxy.cipher || "auto"),
          level: 8,
        };
  return {
    tag: text(proxy.name) || "proxy",
    protocol,
    settings: { vnext: [{ address: host, port, users: [user] }] },
    streamSettings,
  };
}

function parseXrayJson(root: ObjectRecord) {
  const accumulator = makeAccumulator("xray-json");
  const outbounds = Array.isArray(root.outbounds) ? root.outbounds : [root];
  outbounds.forEach((outbound, index) => {
    accumulator.totalCount += 1;
    const record = isRecord(outbound) ? outbound : {};
    const protocol = text(record.protocol).toLowerCase();
    if (!SUPPORTED_PROTOCOLS.includes(protocol)) {
      addSkip(
        accumulator,
        index + 1,
        "unsupported protocol",
        `Unsupported outbound protocol: ${protocol || "unknown"}.`,
        `Xray outbound #${index + 1}`,
      );
      return;
    }
    try {
      addProfiles(
        accumulator,
        index + 1,
        parseConfigInput(JSON.stringify({ outbounds: [record] })),
        `Xray outbound #${index + 1}`,
      );
    } catch (error) {
      const failure = classifyFailure(error);
      addSkip(
        accumulator,
        index + 1,
        failure.reason,
        failure.detail,
        `Xray outbound #${index + 1}`,
      );
    }
  });
  return finalize(accumulator);
}

function parseClash(root: ObjectRecord) {
  const providers = isRecord(root["proxy-providers"])
    ? root["proxy-providers"]
    : {};
  const inline = Object.values(providers).flatMap((provider) =>
    isRecord(provider) && Array.isArray(provider.payload)
      ? provider.payload
      : [],
  );
  const candidates = [
    ...(Array.isArray(root.proxies) ? root.proxies : []),
    ...(Array.isArray(root.payload) ? root.payload : []),
    ...inline,
  ];
  const accumulator = makeAccumulator("clash-yaml");
  candidates.forEach((proxy, index) => {
    accumulator.totalCount += 1;
    if (index >= MAX_PROFILES_PER_SUBSCRIPTION) {
      addSkip(
        accumulator,
        index + 1,
        "profile limit exceeded",
        `The subscription limit is ${MAX_PROFILES_PER_SUBSCRIPTION} profiles.`,
        `Clash proxy #${index + 1}`,
      );
      return;
    }
    try {
      const outbound = toXrayOutbound(isRecord(proxy) ? proxy : {});
      addProfiles(
        accumulator,
        index + 1,
        parseConfigInput(JSON.stringify({ outbounds: [outbound] })),
        `Clash proxy #${index + 1}`,
      );
    } catch (error) {
      const failure = classifyFailure(error);
      addSkip(
        accumulator,
        index + 1,
        failure.reason,
        failure.detail,
        `Clash proxy #${index + 1}`,
      );
    }
  });
  return finalize(accumulator);
}

/**
 * Parses every URI line, Xray outbound, or Clash/Mihomo proxy independently.
 * A mixed payload is successful when at least one valid profile survives; the
 * complete structured outcome makes skipped entries visible to callers.
 */
export function parseSubscriptionPayload(
  payload: string,
): SubscriptionParseResult {
  const source = payload.replace(/^\uFEFF/, "").trim();
  if (!source) {
    const result = finalize(makeAccumulator("uri-list"));
    throw new SubscriptionPayloadError(
      "Subscription returned an empty response.",
      result,
    );
  }

  const looksJson = source.startsWith("{") || source.startsWith("[");
  if (looksJson) {
    try {
      const json = JSON.parse(source) as unknown;
      if (!isRecord(json)) {
        const result = makeAccumulator("xray-json");
        result.totalCount = 1;
        addSkip(
          result,
          1,
          "invalid JSON/YAML",
          "Xray JSON must be an object with one outbound or an outbounds array.",
          "Xray JSON",
        );
        rejectEmpty(finalize(result));
      }
      const parsed = parseXrayJson(json);
      if (parsed.importedCount) return parsed;
      rejectEmpty(parsed);
    } catch (error) {
      if (error instanceof SubscriptionPayloadError) throw error;
      const result = makeAccumulator("xray-json");
      result.totalCount = 1;
      addSkip(
        result,
        1,
        "invalid JSON/YAML",
        "The Xray JSON payload is incomplete or invalid.",
        "Xray JSON",
      );
      rejectEmpty(finalize(result));
    }
  }

  const decoded = decodeBase64(source);
  if (decoded && /[\r\n]|^[a-z][a-z0-9+.-]*:\/\//i.test(decoded.trim())) {
    const parsed = parseUriList(decoded, "base64-uri-list");
    if (parsed.importedCount) return parsed;
    rejectEmpty(parsed);
  }

  const looksYaml =
    /^(proxies|proxy-providers|payload)\s*:/im.test(source) ||
    /^---\s*$/m.test(source);
  if (looksYaml) {
    try {
      const yaml = parseYaml(source);
      if (!isRecord(yaml)) throw new Error("YAML root is not an object.");
      const parsed = parseClash(yaml);
      if (parsed.importedCount) return parsed;
      rejectEmpty(parsed);
    } catch (error) {
      if (error instanceof SubscriptionPayloadError) throw error;
      const result = makeAccumulator("clash-yaml");
      result.totalCount = 1;
      addSkip(
        result,
        1,
        "invalid JSON/YAML",
        "The Clash/Mihomo YAML payload is incomplete or invalid.",
        "Clash/Mihomo YAML",
      );
      rejectEmpty(finalize(result));
    }
  }

  const parsed = parseUriList(source, "uri-list");
  if (parsed.importedCount) return parsed;
  rejectEmpty(parsed);
}

export function normalizeSubscriptionUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Enter a valid HTTPS subscription URL.");
  }
  if (url.protocol !== "https:")
    throw new Error("Only HTTPS subscription URLs are supported for security.");
  if (!url.hostname) throw new Error("Subscription URL is missing a host.");
  return url.toString();
}

export function suggestUniqueSubscriptionName(
  existingNames: string[],
  hostname?: string,
): string {
  const taken = new Set(
    existingNames
      .map((name) => name.trim().toLocaleLowerCase())
      .filter(Boolean),
  );
  const adjectives = [
    "Aurora",
    "Cobalt",
    "Nova",
    "Orbit",
    "Pulse",
    "Silver",
    "Swift",
    "Violet",
    "Zenith",
    "Atlas",
  ];
  const nouns = [
    "Route",
    "Link",
    "Gateway",
    "Stream",
    "Shield",
    "Relay",
    "Node",
    "Bridge",
    "Path",
    "Cloud",
  ];
  const hostLabel = hostname
    ?.split(".")
    .find((part) => part && part !== "www")
    ?.replace(/[^a-z0-9-]/gi, "");
  const candidates = [
    ...Array.from(
      { length: 12 },
      (_, index) =>
        `${adjectives[(index * 7 + Math.floor(Math.random() * adjectives.length)) % adjectives.length]} ${nouns[(index * 11 + Math.floor(Math.random() * nouns.length)) % nouns.length]}`,
    ),
    ...(hostLabel ? [`${hostLabel} Link`, `${hostLabel} Route`] : []),
  ];
  const base =
    candidates.find((candidate) => !taken.has(candidate.toLocaleLowerCase())) ??
    "New Subscription";
  if (!taken.has(base.toLocaleLowerCase())) return base;
  let suffix = 2;
  while (taken.has(`${base} ${suffix}`.toLocaleLowerCase())) suffix += 1;
  return `${base} ${suffix}`;
}

/**
 * Subscription providers use ordinary HTTP(S) URLs, while a direct HTTP proxy
 * configuration normally includes credentials. Keep that distinction in one
 * place so manual paste and QR import have the same safe behavior.
 */
export function isSubscriptionUrlCandidate(input: string): boolean {
  const value = input.trim();
  if (!value || /\r?\n/.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      Boolean(url.hostname) &&
      !url.username
    );
  } catch {
    return false;
  }
}

export function parseSubscriptionUserinfo(
  value: string | null,
  refreshedAt = Date.now(),
): SubscriptionQuota | undefined {
  if (!value) return undefined;
  const fields = new Map(
    value.split(";").map((item) => {
      const [key, ...rest] = item.trim().split("=");
      return [key?.toLowerCase(), rest.join("=")];
    }),
  );
  const uploadBytes = Number(fields.get("upload"));
  const downloadBytes = Number(fields.get("download"));
  const totalBytes = Number(fields.get("total"));
  const expires = Number(fields.get("expire"));
  if (
    ![uploadBytes, downloadBytes, totalBytes].every(
      (number) => Number.isFinite(number) && number >= 0,
    ) ||
    totalBytes <= 0 ||
    uploadBytes + downloadBytes > totalBytes
  )
    return undefined;
  return {
    uploadBytes,
    downloadBytes,
    totalBytes,
    ...(Number.isFinite(expires) && expires > 0
      ? { expireAt: expires * 1000 }
      : {}),
    refreshedAt,
  };
}

export async function fetchSubscription(
  url: string,
): Promise<SubscriptionFetchResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SUBSCRIPTION_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: {
        Accept:
          "text/plain, application/json, application/yaml, text/yaml, */*",
        "Accept-Encoding": "identity",
        "User-Agent": "BaryoVPN-Android",
      },
      signal: controller.signal,
    });
    if (!response.ok)
      throw new Error(`Subscription server returned HTTP ${response.status}.`);
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_SUBSCRIPTION_BYTES)
      throw new Error("Subscription is larger than the 2 MB safety limit.");
    const body = await response.text();
    if (new TextEncoder().encode(body).byteLength > MAX_SUBSCRIPTION_BYTES)
      throw new Error("Subscription is larger than the 2 MB safety limit.");
    return {
      ...parseSubscriptionPayload(body),
      quota: parseSubscriptionUserinfo(
        response.headers.get("subscription-userinfo"),
      ),
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError")
      throw new Error(
        `Subscription request timed out after ${SUBSCRIPTION_TIMEOUT_MS / 1000} seconds.`,
      );
    if (error instanceof TypeError)
      throw new Error(
        "Android could not reach this HTTPS subscription URL. Check the URL, network connection, TLS certificate, and provider availability.",
      );
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
