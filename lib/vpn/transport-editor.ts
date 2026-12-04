import type { ProfileProtocol } from "./types";

type JsonRecord = Record<string, unknown>;

export const EDITOR_NETWORKS = [
  "tcp",
  "ws",
  "grpc",
  "httpupgrade",
  "xhttp",
  "kcp",
  "hysteria",
] as const;
export type EditorNetwork = (typeof EDITOR_NETWORKS)[number];
export type EditorSecurity = "none" | "tls" | "reality";
export type TlsVerificationMode = "strict" | "name" | "pin" | "legacy";

export type TransportEditorState = {
  network: EditorNetwork;
  security: EditorSecurity;
  path: string;
  host: string;
  mode: string;
  extraJson: string;
  scMaxEachPostBytes: string;
  xPaddingBytes: string;
  noGRPCHeader: boolean;
  sni: string;
  fingerprint: string;
  alpn: string;
  tlsVerificationMode: TlsVerificationMode;
  verificationName: string;
  pinnedPeerCertSha256: string;
  allowInsecure: boolean;
  publicKey: string;
  shortId: string;
  spiderX: string;
};

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeNetwork(value: unknown): EditorNetwork {
  const network = text(value).toLowerCase();
  return (EDITOR_NETWORKS as readonly string[]).includes(network)
    ? (network as EditorNetwork)
    : "tcp";
}

function normalizeSecurity(value: unknown): EditorSecurity {
  const security = text(value).toLowerCase();
  // XTLS is obsolete in current Xray; the compatible migration target is TLS.
  return security === "xtls" || security === "tls"
    ? "tls"
    : security === "reality"
      ? "reality"
      : "none";
}

export function readTransportEditorState(
  outbound: JsonRecord,
): TransportEditorState {
  const stream = record(outbound.streamSettings);
  const network = normalizeNetwork(stream.network);
  const security = normalizeSecurity(stream.security);
  const xhttp = record(stream.xhttpSettings);
  const ws = record(stream.wsSettings);
  const grpc = record(stream.grpcSettings);
  const upgrade = record(stream.httpupgradeSettings);
  const tls = record(stream.tlsSettings);
  const reality = record(stream.realitySettings);
  const transportSettings =
    network === "xhttp"
      ? xhttp
      : network === "ws"
        ? ws
        : network === "grpc"
          ? grpc
          : upgrade;
  const extra = transportSettings.extra;
  return {
    network,
    security,
    path: text(transportSettings.path || transportSettings.serviceName || "/"),
    host: text(
      transportSettings.host ||
        transportSettings.authority ||
        record(ws.headers).Host,
    ),
    mode: text(transportSettings.mode),
    extraJson:
      extra && typeof extra === "object" ? JSON.stringify(extra, null, 2) : "",
    scMaxEachPostBytes: text(xhttp.scMaxEachPostBytes),
    xPaddingBytes: text(xhttp.xPaddingBytes),
    noGRPCHeader: xhttp.noGRPCHeader === true,
    sni: text(security === "reality" ? reality.serverName : tls.serverName),
    fingerprint: text(
      security === "reality" ? reality.fingerprint : tls.fingerprint,
    ),
    alpn: Array.isArray(tls.alpn) ? tls.alpn.map(text).join(", ") : "",
    tlsVerificationMode:
      text(tls.pinnedPeerCertSha256).trim() && security === "tls"
        ? "pin"
        : text(tls.verifyPeerCertByName).trim() && security === "tls"
          ? "name"
          : tls.allowInsecure === true && security === "tls"
            ? "legacy"
            : "strict",
    verificationName: text(tls.verifyPeerCertByName),
    pinnedPeerCertSha256: text(tls.pinnedPeerCertSha256),
    allowInsecure: tls.allowInsecure === true,
    publicKey: text(reality.publicKey),
    shortId: text(reality.shortId),
    spiderX: text(reality.spiderX),
  };
}

function parseExtra(value: string): JsonRecord | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("XHTTP Extra must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("XHTTP Extra must be a JSON object.");
  return parsed as JsonRecord;
}

export function validateTransportEditorState(
  state: TransportEditorState,
  protocol: ProfileProtocol,
): void {
  if (!(EDITOR_NETWORKS as readonly string[]).includes(state.network))
    throw new Error("Unsupported transport selected.");
  if (
    state.security === "reality" &&
    !["tcp", "xhttp", "grpc"].includes(state.network)
  )
    throw new Error("REALITY is supported only with TCP, XHTTP or gRPC.");
  if (state.network === "hysteria" && state.security !== "tls")
    throw new Error("Hysteria requires TLS.");
  if (protocol === "socks" || protocol === "http")
    throw new Error("This proxy type does not support Xray transport editing.");
  if (state.network === "xhttp") {
    parseExtra(state.extraJson);
    if (
      state.scMaxEachPostBytes.length > 160 ||
      state.xPaddingBytes.length > 160
    )
      throw new Error("XHTTP byte ranges are too long.");
  }
  if (
    state.alpn
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .some((item) => item.length > 64)
  )
    throw new Error("ALPN values are too long.");
  if (state.security === "tls" && state.tlsVerificationMode === "name") {
    if (!(state.verificationName.trim() || state.sni.trim()))
      throw new Error(
        "Enter a verification name or SNI for TLS name verification.",
      );
  }
  if (state.security === "tls" && state.tlsVerificationMode === "pin") {
    const pins = state.pinnedPeerCertSha256
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (
      !pins.length ||
      pins.some(
        (pin) =>
          !/^(?:[0-9a-f]{64}|(?:[0-9a-f]{2}:){31}[0-9a-f]{2})$/i.test(pin),
      )
    )
      throw new Error(
        "Enter one or more valid SHA-256 certificate fingerprints separated by commas.",
      );
  }
}

export function applyTransportEditorState(
  outbound: JsonRecord,
  state: TransportEditorState,
  protocol: ProfileProtocol,
): JsonRecord {
  validateTransportEditorState(state, protocol);
  const next = clone(outbound);
  const oldStream = record(next.streamSettings);
  const stream: JsonRecord = {
    ...oldStream,
    network: state.network,
    security: state.security,
  };
  delete stream.wsSettings;
  delete stream.grpcSettings;
  delete stream.httpupgradeSettings;
  delete stream.xhttpSettings;
  delete stream.tcpSettings;
  delete stream.kcpSettings;
  delete stream.tlsSettings;
  delete stream.realitySettings;

  if (state.network === "xhttp") {
    stream.xhttpSettings = {
      path: state.path.trim() || "/",
      host: state.host.trim() || undefined,
      mode: state.mode.trim() || undefined,
      extra: parseExtra(state.extraJson),
      scMaxEachPostBytes: state.scMaxEachPostBytes.trim() || undefined,
      xPaddingBytes: state.xPaddingBytes.trim() || undefined,
      noGRPCHeader: state.noGRPCHeader,
    };
  } else if (state.network === "ws") {
    stream.wsSettings = {
      path: state.path.trim() || "/",
      headers: state.host.trim() ? { Host: state.host.trim() } : {},
    };
  } else if (state.network === "grpc") {
    stream.grpcSettings = {
      serviceName: state.path.trim() || undefined,
      authority: state.host.trim() || undefined,
      multiMode: state.mode.trim() === "multi" || undefined,
    };
  } else if (state.network === "httpupgrade") {
    stream.httpupgradeSettings = {
      path: state.path.trim() || "/",
      host: state.host.trim() || undefined,
    };
  } else if (state.network === "tcp") {
    stream.tcpSettings = { header: { type: "none" } };
  }

  const alpn = state.alpn
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (state.security === "tls") {
    stream.tlsSettings = {
      serverName: state.sni.trim() || undefined,
      fingerprint: state.fingerprint.trim() || undefined,
      alpn: alpn.length ? alpn : undefined,
      verifyPeerCertByName:
        state.tlsVerificationMode === "name"
          ? state.verificationName.trim() || state.sni.trim() || undefined
          : undefined,
      pinnedPeerCertSha256:
        state.tlsVerificationMode === "pin"
          ? state.pinnedPeerCertSha256
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
              .join(",") || undefined
          : undefined,
      allowInsecure:
        state.tlsVerificationMode === "legacy" ? true : undefined,
    };
  } else if (state.security === "reality") {
    stream.realitySettings = {
      show: false,
      serverName: state.sni.trim() || undefined,
      fingerprint: state.fingerprint.trim() || "chrome",
      publicKey: state.publicKey.trim() || undefined,
      shortId: state.shortId.trim() || undefined,
      spiderX: state.spiderX.trim() || undefined,
    };
  }
  next.streamSettings = stream;
  return next;
}

export function applyTransportEditorPatch(
  outbound: JsonRecord,
  state: TransportEditorState,
  protocol: ProfileProtocol,
): JsonRecord {
  return applyTransportEditorState(outbound, state, protocol);
}
