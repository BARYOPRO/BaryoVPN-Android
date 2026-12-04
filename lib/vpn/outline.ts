import { parse as parseYaml } from "yaml";

import { parseConfigInput } from "./parser";
import { parseSubscriptionPayload } from "./subscriptions";
import type {
  ImportedProfile,
  SubscriptionParseResult,
} from "./types";

const OUTLINE_SOURCE_FIELD = "__baryoOutlineSsconfSource";
const MAX_OUTLINE_CONFIG_BYTES = 2 * 1024 * 1024;
const OUTLINE_FETCH_TIMEOUT_MS = 15_000;
const SUPPORTED_OUTLINE_CIPHERS = new Set([
  "aes-128-gcm",
  "aes-256-gcm",
  "chacha20-ietf-poly1305",
  "chacha20-poly1305",
  "xchacha20-ietf-poly1305",
  "xchacha20-poly1305",
  "2022-blake3-aes-128-gcm",
  "2022-blake3-aes-256-gcm",
  "2022-blake3-chacha20-poly1305",
]);

type OutlineRecord = Record<string, unknown>;

function isRecord(value: unknown): value is OutlineRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function outlinePrefix(value: unknown, label: string): string | undefined {
  if (value == null || value === "") return undefined;
  if (typeof value !== "string")
    throw new Error(`${label} Outline prefix must be a YAML/JSON string.`);
  // Dynamic Outline providers commonly serialize prefixes in their YAML as
  // percent-encoded text (for example `POST%20...`). Xray needs the decoded
  // prefix bytes; forwarding the literal `%20` changes the Shadowsocks salt
  // prefix and can leave the tunnel apparently connected with no usable data.
  let normalized = value;
  if (/%[0-9a-f]{2}/i.test(value)) {
    try {
      normalized = decodeURIComponent(value);
    } catch {
      throw new Error(`${label} Outline prefix contains invalid percent encoding.`);
    }
  }
  const bytes = Array.from(normalized, (character) => character.codePointAt(0)!);
  if (bytes.length > 16 || bytes.some((byte) => byte > 0xff))
    throw new Error(
      `${label} Outline prefix must contain at most 16 bytes in the U+0000..U+00FF range.`,
    );
  return normalized;
}

function endpoint(value: unknown): { host: string; port: number } {
  if (
    isRecord(value) &&
    text(value.$type).toLowerCase() === "first-supported" &&
    Array.isArray(value.options)
  ) {
    const direct = value.options.find((option) => typeof option === "string");
    if (typeof direct === "string") return endpoint(direct);
    throw new Error(
      "Outline first-supported endpoint has no direct host:port fallback compatible with Xray.",
    );
  }
  if (typeof value !== "string")
    throw new Error(
      "This Outline key uses a composed, WebSocket, or multi-hop endpoint that the bundled Xray engine cannot run.",
    );
  const input = value.trim();
  const bracketed = input.match(/^\[([^\]]+)]:(\d+)$/);
  const match = bracketed ?? input.match(/^(.+):(\d+)$/);
  if (!match)
    throw new Error("Outline endpoint must be a host:port address.");
  const host = match[1].trim();
  const port = Number(match[2]);
  if (
    !host ||
    /[\s/@]/.test(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new Error("Outline key contains an invalid server address or port.");
  return { host, port };
}

function makeProfile(
  host: string,
  port: number,
  method: string,
  password: string,
  name: string,
  source?: string,
  tcpPrefix?: string,
  udpPrefix?: string,
): ImportedProfile {
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Outline key is missing a valid server address or port.");
  if (!method || !password)
    throw new Error("Outline key is missing its cipher or password.");
  if (!SUPPORTED_OUTLINE_CIPHERS.has(method.toLowerCase()))
    throw new Error(
      `Outline cipher “${method}” is not supported by the bundled Xray engine.`,
    );
  if ((tcpPrefix || udpPrefix) && method.toLowerCase().startsWith("2022-"))
    throw new Error(
      "Outline prefix salts are not supported with Shadowsocks 2022 ciphers.",
    );
  const maxPrefixBytes =
    method.toLowerCase() === "aes-128-gcm" ? 8 : 16;
  if (
    [tcpPrefix, udpPrefix].some(
      (prefix) => prefix && Array.from(prefix).length > maxPrefixBytes,
    )
  )
    throw new Error(
      "This Outline prefix is too long for the selected cipher while preserving random salt bytes.",
    );
  const [profile] = parseConfigInput(
    JSON.stringify({
      outbounds: [
        {
          tag: "proxy",
          protocol: "shadowsocks",
          settings: {
            servers: [
              {
                address: host,
                port,
                method,
                password,
                level: 8,
                ...(tcpPrefix ? { tcpPrefix } : {}),
                ...(udpPrefix ? { udpPrefix } : {}),
              },
            ],
          },
        },
      ],
    }),
  );
  return {
    ...profile,
    name: name || profile.name || `Outline · ${host}`,
    outbound: {
      ...profile.outbound,
      ...(source ? { [OUTLINE_SOURCE_FIELD]: source } : {}),
    },
  };
}

function outlineShadowsocks(
  value: unknown,
  name: string,
): {
  host: string;
  port: number;
  method: string;
  password: string;
  prefix?: string;
} {
  if (!isRecord(value))
    throw new Error(
      "This Outline key uses an unsupported transport. Only direct Shadowsocks endpoints are currently supported.",
    );
  const type = text(value.$type).toLowerCase();
  // New Outline dynamic keys may wrap the Shadowsocks endpoint in an
  // iptable transport and expose the usable endpoint as `fallback`.
  // Resolve that wrapper here while retaining the same Xray outbound model.
  const settings =
    type === "iptable" && isRecord(value.fallback) ? value.fallback : value;
  const settingsType = text(settings.$type).toLowerCase();
  if (settingsType !== "shadowsocks")
    throw new Error(
      "This Outline key uses an unsupported transport. Only direct Shadowsocks endpoints are currently supported.",
    );
  const address = endpoint(settings.endpoint);
  const method = text(settings.cipher || settings.method);
  const password = text(settings.secret || settings.password);
  const prefix = outlinePrefix(settings.prefix, name);
  if (!method || !password)
    throw new Error(`${name} Outline settings are missing cipher or secret.`);
  return { ...address, method, password, prefix };
}

function sourceLabel(source?: string): string {
  if (!source) return "";
  try {
    const url = new URL(source.replace(/^ssconf:/i, "https:"));
    const label = decodeURIComponent(url.hash.slice(1)).trim();
    return label;
  } catch {
    return "";
  }
}

/** Parse a dynamic Outline response without making any network requests. */
export function parseOutlineConfig(
  payload: string,
  source?: string,
): ImportedProfile[] {
  const input = payload.replace(/^\uFEFF/, "").trim();
  if (!input) throw new Error("Outline returned an empty access-key config.");
  if (input.length > MAX_OUTLINE_CONFIG_BYTES)
    throw new Error("Outline access-key config exceeds the 2 MB safety limit.");

  if (/^ss:\/\//i.test(input)) {
    const [profile] = parseConfigInput(input);
    const server = (
      (profile.outbound.settings as OutlineRecord).servers as OutlineRecord[]
    )[0];
    const name = sourceLabel(source) || profile.name || `Outline · ${profile.host}`;
    return [
      {
        ...profile,
        name,
        outbound: {
          ...profile.outbound,
          settings: {
            servers: [{ ...server }],
          },
          ...(source ? { [OUTLINE_SOURCE_FIELD]: source } : {}),
        },
      },
    ];
  }

  let document: unknown;
  try {
    document = input.startsWith("{") || input.startsWith("[")
      ? JSON.parse(input)
      : parseYaml(input);
  } catch {
    throw new Error("Outline access-key config is not valid JSON or YAML.");
  }
  if (!isRecord(document))
    throw new Error("Outline access-key config must be a JSON or YAML object.");

  if (isRecord(document.error)) {
    const message = text(document.error.message);
    throw new Error(message || "The Outline provider returned an access error.");
  }

  const preferredName = sourceLabel(source);
  const legacyServer = text(document.server);
  if (legacyServer) {
    const port = Number(document.server_port);
    return [
      makeProfile(
        legacyServer,
        port,
        text(document.method),
        text(document.password),
        preferredName || `Outline · ${legacyServer}`,
        source,
        outlinePrefix(document.prefix, "TCP"),
      ),
    ];
  }

  const transport = isRecord(document.transport) ? document.transport : null;
  const transportType = text(transport?.$type).toLowerCase();
  if (!transport || !["tcpudp", "iptable"].includes(transportType))
    throw new Error(
      "Unsupported Outline config. Expected a legacy Shadowsocks JSON object or a supported TCP/UDP transport config.",
    );
  const tcp = transport.tcp == null ? null : outlineShadowsocks(transport.tcp, "TCP");
  let udp: ReturnType<typeof outlineShadowsocks> | null = null;
  if (transport.udp != null) {
    if (isRecord(transport.udp) && Array.isArray(transport.udp.options)) {
      const option = transport.udp.options.find((candidate) => {
        try {
          outlineShadowsocks(candidate, "UDP");
          return true;
        } catch {
          return false;
        }
      });
      if (option == null)
        throw new Error("Outline UDP iptable transport has no usable Shadowsocks fallback.");
      udp = outlineShadowsocks(option, "UDP");
    } else {
      udp = outlineShadowsocks(transport.udp, "UDP");
    }
  }
  const selected = tcp || udp;
  if (!selected)
    throw new Error("Outline config does not define a TCP or UDP Shadowsocks endpoint.");
  if (
    tcp &&
    udp &&
    (tcp.host.toLowerCase() !== udp.host.toLowerCase() ||
      tcp.port !== udp.port ||
      tcp.method.toLowerCase() !== udp.method.toLowerCase() ||
      tcp.password !== udp.password)
  )
    throw new Error(
      "This Outline key uses different TCP and UDP servers or credentials. The bundled Xray Shadowsocks outbound requires one shared endpoint.",
    );
  return [
    makeProfile(
      selected.host,
      selected.port,
      selected.method,
      selected.password,
      preferredName || `Outline · ${selected.host}`,
      source,
      tcp?.prefix,
      udp?.prefix,
    ),
  ];
}

function httpsFetchUrl(source: string): URL {
  if (!/^ssconf:\/\//i.test(source.trim()))
    throw new Error("This is not an Outline ssconf:// dynamic access key.");
  let url: URL;
  try {
    url = new URL(source.trim().replace(/^ssconf:/i, "https:"));
  } catch {
    throw new Error("Outline ssconf key does not contain a valid URL.");
  }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password)
    throw new Error("Outline ssconf keys must resolve to a valid HTTPS URL.");
  url.hash = "";
  return url;
}

/** Fetch a dynamic Outline key over HTTPS and normalize it into an Xray profile. */
export async function fetchOutlineAccessKey(
  source: string,
): Promise<ImportedProfile[]> {
  const url = httpsFetchUrl(source);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OUTLINE_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json, application/yaml, text/yaml, text/plain" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!response.ok)
      throw new Error(`Outline config server returned HTTP ${response.status}.`);
    if (response.url) {
      const finalUrl = new URL(response.url);
      if (finalUrl.protocol !== "https:")
        throw new Error("Outline config redirect was not HTTPS; the key was not loaded.");
    }
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > MAX_OUTLINE_CONFIG_BYTES)
      throw new Error("Outline access-key config exceeds the 2 MB safety limit.");
    const body = await response.text();
    if (body.length > MAX_OUTLINE_CONFIG_BYTES)
      throw new Error("Outline access-key config exceeds the 2 MB safety limit.");
    const profiles = parseOutlineConfig(body, source);
    if (!profiles.length) throw new Error("Outline key contains no usable server.");
    return profiles;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError")
      throw new Error("Timed out while loading the Outline ssconf key.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export function outlineSourceFromOutbound(
  outbound: Record<string, unknown>,
): string | null {
  const value = outbound[OUTLINE_SOURCE_FIELD];
  return typeof value === "string" && /^ssconf:\/\//i.test(value)
    ? value
    : null;
}

/** Resolve ssconf links in the manual import field; normal links remain synchronous. */
export async function parseImportPayload(
  payload: string,
): Promise<SubscriptionParseResult> {
  const source = payload.replace(/^\uFEFF/, "").trim();
  if (!/ssconf:\/\//i.test(source)) {
    if (/^transport\s*:/im.test(source)) {
      const profiles = parseOutlineConfig(source);
      return importResult(profiles);
    }
    if (source.startsWith("{")) {
      try {
        const object = JSON.parse(source) as OutlineRecord;
        if (text(object.server) || isRecord(object.transport))
          return importResult(parseOutlineConfig(source));
      } catch {
        // Let the general importer return its normal JSON parse diagnostics.
      }
    }
    return parseSubscriptionPayload(payload);
  }
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.every((line) => /^[a-z][a-z0-9+.-]*:\/\//i.test(line)))
    throw new Error(
      "When importing ssconf:// keys, use one dynamic key per line and do not mix them with JSON or subscription data.",
    );

  const profiles: ImportedProfile[] = [];
  for (const line of lines) {
    if (/^ssconf:\/\//i.test(line))
      profiles.push(...(await fetchOutlineAccessKey(line)));
    else
      profiles.push(...parseSubscriptionPayload(line).profiles);
  }
  if (!profiles.length) throw new Error("No supported Outline keys were found.");
  return importResult(profiles);
}

function importResult(profiles: ImportedProfile[]): SubscriptionParseResult {
  if (!profiles.length) throw new Error("No supported Outline keys were found.");
  return {
    profiles,
    format: "uri-list",
    importedCount: profiles.length,
    skippedCount: 0,
    duplicateCount: 0,
    unsupportedCount: 0,
    invalidCount: 0,
    totalCount: profiles.length,
    skippedReasons: [],
    skipped: 0,
  };
}
