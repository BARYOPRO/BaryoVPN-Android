import type { VpnSettings } from "./types";

/**
 * Ghost Mode — the privacy layer.
 *
 * Design rules (they matter more than any individual switch):
 *
 *  1. It is an OVERLAY. `applyGhostOverlay` returns a new settings object that
 *     the config builders use at connect time. The user's saved preferences are
 *     never rewritten, so turning Ghost Mode off restores exactly what they had.
 *  2. It must not break connectivity. Nothing here blocks normal traffic.
 *     Kill Switch only engages when the tunnel itself fails, and the optional
 *     STUN rule is off by default because it can affect voice/video calls.
 *  3. It is honest. A VPN can hide the network address; it cannot hide GPS,
 *     the device time zone, Wi-Fi/cell-tower scans or logins. `evaluateProbe`
 *     reports those as "device signals" instead of pretending they are fixed.
 */

/** UDP ports used by STUN/TURN. Blocking them stops WebRTC address probing. */
export const GHOST_STUN_PORTS = "3478,5349,19302-19309";

export function isGhostMode(settings: Pick<VpnSettings, "ghostMode">): boolean {
  return settings.ghostMode === true;
}

/** Applies only the protections required for WebRTC network-leak reduction. */
export function applyWebRtcPrivacyOverlay(settings: VpnSettings): VpnSettings {
  if (settings.webrtcPrivacyGuard !== true) return settings;
  return {
    ...settings,
    strictLeakProtection: true,
    blockIpv6Leaks: true,
    allowBypass: false,
    bypassPrivateNetworks: false,
    killSwitch: true,
    appRoutingMode: "all",
    appPackages: [],
    appTriggerEnabled: false,
    ghostBlockStun: true,
  };
}

/** Settings as the runtime must see them. Identity when Ghost Mode is off. */
export function applyGhostOverlay(settings: VpnSettings): VpnSettings {
  const webrtcSettings = applyWebRtcPrivacyOverlay(settings);
  if (!isGhostMode(settings)) return webrtcSettings;
  return {
    ...webrtcSettings,
    strictLeakProtection: true,
    blockIpv6Leaks: true,
    allowBypass: false,
    bypassPrivateNetworks: false,
    killSwitch: true,
    // Apps excluded from the tunnel (or never included) talk to the internet
    // with the real address. Ghost Mode means every app goes through the tunnel.
    appRoutingMode: "all",
    appPackages: [],
    appTriggerEnabled: false,
    // Third-party plain-text resolver pools are not part of a no-trace setup.
    dnsResolverPool: "none",
    // "System" resolves through the ISP, outside the tunnel.
    dnsMode: settings.dnsMode === "system" ? "doh" : settings.dnsMode,
  };
}

export type PostureState = "on" | "off" | "warn";

export type PostureItem = {
  id: string;
  icon:
    | "vpn-lock"
    | "gpp-bad"
    | "dns"
    | "power-settings-new"
    | "apps"
    | "verified-user"
    | "podcasts";
  label: string;
  detail: string;
  state: PostureState;
  /** Counts toward the headline verdict. Optional extras do not. */
  critical: boolean;
};

export type GhostLevel = "off" | "partial" | "full";

function dnsKindLabel(settings: VpnSettings): string {
  switch (settings.dnsMode) {
    case "doh":
      return "DNS-over-HTTPS";
    case "dot":
      return "DNS-over-TLS";
    case "custom":
      return "Custom DNS";
    default:
      return "System DNS";
  }
}

/**
 * Describes what the runtime will actually do, derived from the same overlay
 * the config builders use. No hard-coded "all good".
 */
export function ghostPosture(settings: VpnSettings): PostureItem[] {
  const ghost = isGhostMode(settings);
  const effective = applyGhostOverlay(settings);
  const items: PostureItem[] = [];

  items.push(
    effective.mode === "vpn"
      ? {
          id: "tunnel",
          icon: "vpn-lock",
          label: "Device-wide tunnel",
          detail: "Every app is captured by the VPN interface.",
          state: "on",
          critical: true,
        }
      : {
          id: "tunnel",
          icon: "vpn-lock",
          label: "Device-wide tunnel",
          detail:
            "Local Proxy mode only protects apps that use the proxy. Switch to Device VPN.",
          state: "warn",
          critical: true,
        },
  );

  const ipv6Blocked =
    effective.strictLeakProtection === true || effective.blockIpv6Leaks;
  items.push({
    id: "ipv6",
    icon: "gpp-bad",
    label: "IPv6 leak shield",
    detail: ipv6Blocked
      ? "IPv6 packets are dropped instead of escaping the tunnel."
      : "IPv6 is not explicitly blocked.",
    state: ipv6Blocked ? "on" : "off",
    critical: true,
  });

  const localResolver =
    effective.dnsMode === "system" ||
    (!ghost && effective.iranNetworkAssist === true);
  items.push({
    id: "dns",
    icon: "dns",
    label: "Tunnelled DNS",
    detail: localResolver
      ? "Lookups use the ISP resolver outside the tunnel and reveal every site you visit."
      : `${dnsKindLabel(effective)} is resolved through the VPN, never the ISP.`,
    state: localResolver ? "off" : "on",
    critical: true,
  });

  items.push({
    id: "killswitch",
    icon: "power-settings-new",
    label: "Kill Switch",
    detail: effective.killSwitch
      ? "If the tunnel drops, traffic is blocked until it reconnects."
      : "If the tunnel drops, apps may fall back to your real connection.",
    state: effective.killSwitch ? "on" : "off",
    critical: true,
  });

  const allApps =
    effective.appRoutingMode === "all" &&
    !(effective.allowBypass && !effective.killSwitch);
  items.push({
    id: "apps",
    icon: "apps",
    label: "All apps tunnelled",
    detail: allApps
      ? "No app can skip the VPN."
      : "Some apps are excluded or may bypass the VPN and expose your real address.",
    state: allApps ? "on" : "off",
    critical: true,
  });

  items.push({
    id: "tls",
    icon: "verified-user",
    label: "Certificate validation",
    detail: effective.validateCertificates
      ? "The server certificate is verified."
      : "Validation is off; a network attacker could impersonate your server.",
    state: effective.validateCertificates ? "on" : "warn",
    critical: false,
  });

  items.push({
    id: "stun",
    icon: "podcasts",
    label: "WebRTC / STUN probes",
    detail:
      effective.ghostBlockStun === true
        ? "UDP STUN/TURN probes are dropped."
        : "Optional. Off by default because it can affect voice and video calls.",
    state: effective.ghostBlockStun === true ? "on" : "off",
    critical: false,
  });

  return items;
}

export function ghostLevel(settings: VpnSettings): GhostLevel {
  if (!isGhostMode(settings)) return "off";
  const critical = ghostPosture(settings).filter((item) => item.critical);
  return critical.every((item) => item.state === "on") ? "full" : "partial";
}

/* ------------------------------------------------------------------ */
/* Static audit of a generated Xray configuration                      */
/* ------------------------------------------------------------------ */

export type AuditCheck = { id: string; label: string; ok: boolean };

type XrayRule = {
  inboundTag?: string[];
  outboundTag?: string;
  ip?: string[];
  port?: string | number;
  network?: string;
  ruleTag?: string;
};

/**
 * Proves properties of the config that is about to be handed to Xray. Used by
 * the unit tests and safe to call at runtime. It inspects the real JSON, not
 * the settings that produced it.
 */
export function auditXrayConfig(configJson: string): AuditCheck[] {
  const config = JSON.parse(configJson) as {
    inbounds?: Array<{ tag?: string; listen?: string }>;
    routing?: { rules?: XrayRule[] };
    dns?: { servers?: Array<string | { address?: string }> };
    metrics?: { listen?: string };
  };
  const rules = config.routing?.rules ?? [];
  const checks: AuditCheck[] = [];

  checks.push({
    id: "no-direct-route",
    label: "No rule sends traffic outside the proxy (no 'direct' outbound rule)",
    ok: !rules.some((rule) => rule.outboundTag === "direct"),
  });
  checks.push({
    id: "ipv6-blocked",
    label: "IPv6 (::/0) is blackholed",
    ok: rules.some(
      (rule) =>
        rule.outboundTag === "block" && (rule.ip ?? []).includes("::/0"),
    ),
  });
  checks.push({
    id: "dns-captured",
    label: "DNS on port 53 is captured by the tunnel resolver",
    ok: rules.some(
      (rule) => rule.outboundTag === "dns-out" && String(rule.port) === "53",
    ),
  });
  const servers = (config.dns?.servers ?? []).map((server) =>
    typeof server === "string" ? server : (server.address ?? ""),
  );
  checks.push({
    id: "dns-not-local",
    label: "No DNS server points at localhost / the system resolver",
    ok: !servers.some((server) =>
      /(^|\/\/)(localhost|127\.|\[?::1\]?)/i.test(server.trim()),
    ),
  });
  const last = rules[rules.length - 1];
  checks.push({
    id: "default-proxy",
    label: "Everything that matches no rule goes through the proxy",
    ok: last?.outboundTag === "proxy",
  });
  checks.push({
    id: "metrics-loopback",
    label: "Statistics endpoint listens on loopback only",
    ok: (config.metrics?.listen ?? "").startsWith("127.0.0.1:"),
  });
  const exposedInbound = (config.inbounds ?? []).some(
    (inbound) => inbound.listen !== undefined && inbound.listen !== "127.0.0.1",
  );
  checks.push({
    id: "inbound-loopback",
    label: "Local proxy ports are not exposed to the network",
    ok: !exposedInbound,
  });
  return checks;
}

/* ------------------------------------------------------------------ */
/* Live probe                                                          */
/* ------------------------------------------------------------------ */

export type ProbeGeo = {
  ip: string;
  country?: string;
  countryCode?: string;
  city?: string;
  isp?: string;
  timezone?: string;
};

export type ProbeResult = {
  checkedAt: number;
  /** Address seen by an IPv4-only echo service. */
  ipv4?: string;
  /** Address seen by a dual-stack echo service; contains ":" if IPv6 is reachable. */
  dualStack?: string;
  geo?: ProbeGeo;
  errors: string[];
};

type FetchLike = (
  input: string,
  init?: { signal?: AbortSignal; cache?: "no-store" },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const PROBE_ENDPOINTS = {
  ipv4: "https://api.ipify.org?format=json",
  dualStack: "https://api64.ipify.org?format=json",
  geo: "https://ipwho.is/",
} as const;

async function getJson(
  fetchImpl: FetchLike,
  url: string,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function parseIpEcho(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  return readString((value as { ip?: unknown }).ip);
}

export function parseGeo(value: unknown): ProbeGeo | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (record.success === false) return undefined;
  const ip = readString(record.ip);
  if (!ip) return undefined;
  const connection =
    record.connection && typeof record.connection === "object"
      ? (record.connection as Record<string, unknown>)
      : {};
  const timezone =
    record.timezone && typeof record.timezone === "object"
      ? (record.timezone as Record<string, unknown>)
      : {};
  return {
    ip,
    country: readString(record.country),
    countryCode: readString(record.country_code),
    city: readString(record.city),
    isp: readString(connection.isp) ?? readString(connection.org),
    timezone: readString(timezone.id),
  };
}

/**
 * Asks public echo services what they see. It runs only when the user taps the
 * button, it sends no identifiers, and it goes through whatever route the
 * device currently has: through the tunnel when connected.
 */
export async function runPrivacyProbe(
  options: {
    fetchImpl?: FetchLike;
    timeoutMs?: number;
    now?: () => number;
  } = {},
): Promise<ProbeResult> {
  const fetchImpl =
    options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const timeoutMs = options.timeoutMs ?? 8000;
  const [v4, dual, geo] = await Promise.allSettled([
    getJson(fetchImpl, PROBE_ENDPOINTS.ipv4, timeoutMs),
    getJson(fetchImpl, PROBE_ENDPOINTS.dualStack, timeoutMs),
    getJson(fetchImpl, PROBE_ENDPOINTS.geo, timeoutMs),
  ]);
  const errors: string[] = [];
  const failure = (label: string, result: PromiseRejectedResult) =>
    errors.push(
      `${label}: ${
        result.reason instanceof Error && result.reason.name === "AbortError"
          ? "timed out"
          : result.reason instanceof Error
            ? result.reason.message
            : "request failed"
      }`,
    );
  if (v4.status === "rejected") failure("IPv4 check", v4);
  if (dual.status === "rejected") failure("IPv6 check", dual);
  if (geo.status === "rejected") failure("Location check", geo);
  return {
    checkedAt: (options.now ?? Date.now)(),
    ipv4: v4.status === "fulfilled" ? parseIpEcho(v4.value) : undefined,
    dualStack: dual.status === "fulfilled" ? parseIpEcho(dual.value) : undefined,
    geo: geo.status === "fulfilled" ? parseGeo(geo.value) : undefined,
    errors,
  };
}

/* ------------------------------------------------------------------ */
/* Interpretation                                                      */
/* ------------------------------------------------------------------ */

export type FindingSeverity = "ok" | "warn" | "bad" | "info";
export type FindingAction =
  | "open-vpn-settings"
  | "open-location-settings"
  | "open-date-settings";

export type Finding = {
  id: string;
  severity: FindingSeverity;
  title: string;
  detail: string;
  action?: FindingAction;
};

export function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Current UTC offset of an IANA zone in minutes, or null when unavailable. */
export function timeZoneOffsetMinutes(
  timeZone: string,
  at: number = Date.now(),
): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "longOffset",
    }).formatToParts(new Date(at));
    const name = parts.find((part) => part.type === "timeZoneName")?.value;
    if (!name) return null;
    if (name === "GMT" || name === "UTC") return 0;
    const match = /^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(name);
    if (!match) return null;
    const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
    return match[1] === "-" ? -minutes : minutes;
  } catch {
    return null;
  }
}

export function timeZonesDiffer(
  device: string,
  exit: string,
  at: number = Date.now(),
): boolean {
  if (device === exit) return false;
  const left = timeZoneOffsetMinutes(device, at);
  const right = timeZoneOffsetMinutes(exit, at);
  // Two zone names with the same current offset look identical to a website
  // that only compares the offset, so only flag a real offset difference. When
  // offsets cannot be computed, fall back to comparing the names.
  if (left === null || right === null) return true;
  return left !== right;
}

export function placeLabel(geo?: ProbeGeo): string {
  if (!geo) return "unknown location";
  return [geo.city, geo.country ?? geo.countryCode].filter(Boolean).join(", ") ||
    "unknown location";
}

export type EvaluateInput = {
  probe: ProbeResult;
  vpnConnected: boolean;
  /** Public address seen while the VPN was off in this app session, if any. */
  baselineIp?: string | null;
  deviceTimeZone?: string;
  settings: VpnSettings;
  now?: number;
};

export function evaluateProbe(input: EvaluateInput): Finding[] {
  const { probe, vpnConnected, baselineIp, settings } = input;
  const findings: Finding[] = [];
  const exitIp = probe.geo?.ip ?? probe.ipv4;

  if (!exitIp && !probe.dualStack) {
    findings.push({
      id: "no-answer",
      severity: "warn",
      title: "No answer from the check services",
      detail:
        probe.errors.join(" · ") ||
        "The device has no working internet path right now.",
    });
  } else if (!vpnConnected) {
    findings.push({
      id: "not-connected",
      severity: "bad",
      title: "Not protected: the VPN is off",
      detail: `Websites currently see ${exitIp ?? probe.dualStack}${
        probe.geo ? ` · ${placeLabel(probe.geo)}` : ""
      }. This is your real network address.`,
    });
  } else {
    if (baselineIp && exitIp === baselineIp) {
      findings.push({
        id: "same-ip",
        severity: "bad",
        title: "Your real IP address is visible",
        detail: `The address seen online (${exitIp}) is the same one you had before connecting. Traffic is not reaching the internet through the tunnel.`,
      });
    } else {
      findings.push({
        id: "exit-ip",
        severity: "ok",
        title: `Exit address ${exitIp ?? "unknown"}`,
        detail: `${placeLabel(probe.geo)}${probe.geo?.isp ? ` · ${probe.geo.isp}` : ""}${
          baselineIp ? ". Different from your real address." : "."
        }`,
      });
    }

    if (probe.dualStack?.includes(":")) {
      const blocked =
        isGhostMode(settings) ||
        settings.strictLeakProtection === true ||
        settings.blockIpv6Leaks;
      findings.push({
        id: "ipv6-visible",
        severity: blocked ? "bad" : "warn",
        title: "An IPv6 address is reachable",
        detail: `A dual-stack service saw ${probe.dualStack}. If this is not your VPN server's address, IPv6 is escaping the tunnel.`,
      });
    } else if (probe.dualStack) {
      findings.push({
        id: "ipv6-closed",
        severity: "ok",
        title: "No IPv6 path",
        detail: "A dual-stack service could only reach you over IPv4.",
      });
    }

    if (probe.ipv4 && probe.dualStack && !probe.dualStack.includes(":")) {
      if (probe.ipv4 !== probe.dualStack) {
        findings.push({
          id: "split-path",
          severity: "warn",
          title: "Two different exit addresses",
          detail: `${probe.ipv4} and ${probe.dualStack} were seen in the same check. Traffic may be leaving through more than one path.`,
        });
      }
    }
  }

  const exitZone = probe.geo?.timezone;
  const zone = input.deviceTimeZone;
  if (vpnConnected && exitZone && zone) {
    if (timeZonesDiffer(zone, exitZone, input.now)) {
      findings.push({
        id: "timezone",
        severity: "warn",
        title: "Device time zone does not match the exit location",
        detail: `Your phone reports ${zone}, the exit is in ${exitZone}. Any website can read the device time zone with JavaScript, and a VPN cannot change it.`,
        action: "open-date-settings",
      });
    } else {
      findings.push({
        id: "timezone-ok",
        severity: "ok",
        title: "Time zone matches the exit location",
        detail: `${zone} is consistent with the exit address.`,
      });
    }
  }

  findings.push({
    id: "gps",
    severity: "info",
    title: "GPS and Wi-Fi location are separate from the VPN",
    detail:
      "Apps that hold Location permission can read your position directly. Review which apps have it, or turn Location off while you need to stay hidden.",
    action: "open-location-settings",
  });
  findings.push({
    id: "always-on",
    severity: "info",
    title: "Lock the VPN at system level",
    detail:
      "Kill Switch works while this app is running. Android's Always-on VPN with 'Block connections without VPN' also covers reboots and the moment the app is killed.",
    action: "open-vpn-settings",
  });
  return findings;
}

/** One-line verdict from the findings that can actually be proven. */
export function summarizeFindings(findings: Finding[]): {
  tone: "ok" | "warn" | "bad";
  title: string;
} {
  if (findings.some((finding) => finding.severity === "bad"))
    return { tone: "bad", title: "Leak detected" };
  if (findings.some((finding) => finding.severity === "warn"))
    return { tone: "warn", title: "Mostly protected · review warnings" };
  return { tone: "ok", title: "No network leak detected" };
}
