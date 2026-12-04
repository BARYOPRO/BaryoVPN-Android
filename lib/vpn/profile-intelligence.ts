import type {
  ImportedProfile,
  ProfileKind,
  ProfileProtocol,
  VpnSettings,
} from "./types";

export type ProfileFinding = {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
};
export type ProfileInspection = {
  engine: ProfileKind;
  protocol: ProfileProtocol;
  transport: string;
  tls: "none" | "tls" | "reality";
  usesUdp: boolean;
  findings: ProfileFinding[];
};
export type SubscriptionDiff = {
  added: number;
  removed: number;
  changed: number;
  retained: number;
  retainedMissing?: number;
};
export type SecureProfileSnapshot = {
  profile: Pick<
    ImportedProfile,
    "protocol" | "kind" | "host" | "port" | "name"
  >;
  outbound: Record<string, unknown>;
};

const XRAY_PROTOCOLS = new Set<ProfileProtocol>([
  "vless",
  "vmess",
  "trojan",
  "hysteria2",
  "shadowsocks",
  "socks",
  "http",
]);

export function selectProfileEngine(
  profile: Pick<ImportedProfile, "protocol" | "kind">,
): ProfileKind {
  const declared = profile.kind;
  const expected = XRAY_PROTOCOLS.has(profile.protocol) ? "xray" : undefined;
  if (!expected)
    throw new Error(`Unsupported Xray protocol: ${profile.protocol}.`);
  if (declared && declared !== expected)
    throw new Error(
      `${profile.protocol.toUpperCase()} must use the Xray engine.`,
    );
  return expected;
}

export function inspectProfile(
  profile: Pick<ImportedProfile, "protocol" | "kind" | "outbound">,
): ProfileInspection {
  const engine = selectProfileEngine(profile);
  const outbound = profile.outbound || {};
  const stream = (outbound.streamSettings || {}) as Record<string, unknown>;
  const tlsSettings = (stream.tlsSettings || {}) as Record<string, unknown>;
  const reality = (stream.realitySettings || {}) as Record<string, unknown>;
  const transport = String(
    stream.method || stream.network || "raw",
  ).toLowerCase();
  const tls =
    stream.security === "reality"
      ? "reality"
      : stream.security === "tls"
        ? "tls"
        : "none";
  const usesUdp =
    transport === "kcp" || transport === "mkcp" || transport === "hysteria";
  const findings: ProfileFinding[] = [];
  const serverName = String(
    tls === "reality" ? reality.serverName || "" : tlsSettings.serverName || "",
  );
  const insecure = tlsSettings.allowInsecure === true;
  if (insecure)
    findings.push({
      severity: "warning",
      code: "tls-insecure",
      message:
        "This profile contains legacy allow-insecure metadata. Current Xray migrates it to certificate-name verification; add a certificate pin (PCS) for a private or self-signed certificate.",
    });
  if ((tls === "tls" || tls === "reality") && !serverName)
    findings.push({
      severity: "warning",
      code: "missing-sni",
      message: "TLS/REALITY has no explicit server name (SNI).",
    });
  if (tls === "reality" && !String(reality.publicKey || ""))
    findings.push({
      severity: "error",
      code: "missing-reality-key",
      message: "REALITY is missing a public key.",
    });
  if (tls === "reality" && !["raw", "tcp", "xhttp", "grpc"].includes(transport))
    findings.push({
      severity: "error",
      code: "reality-transport",
      message: "REALITY is valid only with RAW/TCP, XHTTP, or gRPC transport.",
    });
  if (
    tls === "tls" &&
    ![
      "raw",
      "tcp",
      "xhttp",
      "grpc",
      "ws",
      "websocket",
      "httpupgrade",
      "kcp",
      "mkcp",
      "hysteria",
    ].includes(transport)
  )
    findings.push({
      severity: "error",
      code: "tls-transport",
      message: "TLS is not valid with this transport value.",
    });
  if (usesUdp)
    findings.push({
      severity: "info",
      code: "udp-required",
      message: "This profile requires UDP availability.",
    });
  if (
    profile.protocol === "shadowsocks" &&
    /^(none|plain)$/i.test(
      String(
        (
          ((outbound.settings || {}) as Record<string, unknown>).servers as
            | Array<Record<string, unknown>>
            | undefined
        )?.[0]?.method || "",
      ),
    )
  )
    findings.push({
      severity: "error",
      code: "weak-cipher",
      message: "Shadowsocks encryption method is insecure.",
    });
  if (profile.protocol === "shadowsocks") {
    const server = ((
      ((outbound.settings || {}) as Record<string, unknown>).servers as
        | Array<Record<string, unknown>>
        | undefined
    )?.[0] || {}) as Record<string, unknown>;
    if (server.plugin || server.pluginOpts)
      findings.push({
        severity: "warning",
        code: "shadowsocks-plugin",
        message:
          "Shadowsocks plugin metadata is preserved for import/export, but execution requires the bundled Xray core to support that plugin.",
      });
  }
  return {
    engine,
    protocol: profile.protocol,
    transport,
    tls,
    usesUdp,
    findings,
  };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

function snapshotIdentity(snapshot: SecureProfileSnapshot) {
  return `${selectProfileEngine(snapshot.profile)}|${snapshot.profile.protocol}|${snapshot.profile.host.toLowerCase()}|${snapshot.profile.port}`;
}

function snapshotContent(snapshot: SecureProfileSnapshot) {
  // This value is transient: the raw outbound is compared in memory and never persisted or displayed.
  return `${snapshot.profile.name}\n${canonical(snapshot.outbound)}`;
}

export function diffSubscriptionProfiles(
  before: SecureProfileSnapshot[],
  after: SecureProfileSnapshot[],
): SubscriptionDiff {
  const remaining = new Map<string, SecureProfileSnapshot[]>();
  for (const item of before) {
    const key = snapshotIdentity(item);
    remaining.set(key, [...(remaining.get(key) ?? []), item]);
  }
  let added = 0;
  let changed = 0;
  let retained = 0;
  for (const item of after) {
    const key = snapshotIdentity(item);
    const candidates = remaining.get(key) ?? [];
    const matched = candidates.shift();
    if (!matched) added += 1;
    else if (snapshotContent(matched) === snapshotContent(item)) retained += 1;
    else changed += 1;
    if (candidates.length) remaining.set(key, candidates);
    else remaining.delete(key);
  }
  return {
    added,
    changed,
    retained,
    removed: [...remaining.values()].reduce(
      (count, entries) => count + entries.length,
      0,
    ),
  };
}

export function scanConfigSecurity(
  profile: Pick<ImportedProfile, "protocol" | "kind" | "outbound">,
  settings: VpnSettings,
): ProfileFinding[] {
  const inspection = inspectProfile(profile);
  const findings = [...inspection.findings];
  if (!settings.validateCertificates)
    findings.push({
      severity: "warning",
      code: "global-cert-validation-off",
      message:
        "Global certificate validation is disabled for the next connection.",
    });
  if (settings.dnsMode === "doh" && !settings.dohUrl.startsWith("https://"))
    findings.push({
      severity: "error",
      code: "invalid-doh",
      message: "DNS over HTTPS needs an HTTPS endpoint.",
    });
  if (
    settings.dnsMode === "dot" &&
    (!settings.dotHost || settings.dotPort < 1 || settings.dotPort > 65535)
  )
    findings.push({
      severity: "error",
      code: "invalid-dot",
      message: "DNS over TLS needs a hostname and a valid port.",
    });
  if (!settings.enableUdp && inspection.usesUdp)
    findings.push({
      severity: "error",
      code: "udp-disabled",
      message:
        "This profile needs UDP, but UDP is disabled in the active settings.",
    });
  if (
    inspection.tls === "none" &&
    !["shadowsocks", "socks"].includes(profile.protocol)
  )
    findings.push({
      severity: "warning",
      code: "no-transport-tls",
      message:
        "This transport has no TLS/REALITY layer; verify it is expected for this server.",
    });
  return findings;
}
