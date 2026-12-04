import { describe, expect, it } from "vitest";

import {
  buildXrayConfig,
  COMMUNITY_DNS_POOL,
  nativeOptions,
} from "../lib/vpn/config-builder";
import {
  applyGhostOverlay,
  auditXrayConfig,
  evaluateProbe,
  ghostLevel,
  ghostPosture,
  GHOST_STUN_PORTS,
  parseGeo,
  parseIpEcho,
  runPrivacyProbe,
  summarizeFindings,
  timeZonesDiffer,
  type ProbeResult,
} from "../lib/vpn/privacy";
import { DEFAULT_SETTINGS } from "../lib/vpn/types";
import type { ServerProfile, VpnSettings } from "../lib/vpn/types";

const profile: ServerProfile = {
  id: "p1",
  name: "Berlin",
  protocol: "vless",
  host: "edge.example.com",
  port: 443,
  createdAt: 1,
  updatedAt: 1,
  isDefault: true,
};

const outbound = {
  tag: "proxy",
  protocol: "vless",
  settings: {
    vnext: [
      {
        address: profile.host,
        port: profile.port,
        users: [
          {
            id: "11111111-1111-1111-1111-111111111111",
            encryption: "none",
            level: 8,
          },
        ],
      },
    ],
  },
  streamSettings: { network: "tcp", security: "tls", tlsSettings: {} },
};

const base: VpnSettings = { ...DEFAULT_SETTINGS, mode: "vpn" };
const ghost: VpnSettings = { ...base, ghostMode: true };

type Rule = {
  outboundTag?: string;
  ruleTag?: string;
  port?: string;
  network?: string;
};
const rulesOf = (settings: VpnSettings): Rule[] =>
  JSON.parse(buildXrayConfig(profile, outbound, settings)).routing.rules;

describe("Ghost Mode overlay", () => {
  it("is the identity when disabled, so existing behavior is untouched", () => {
    expect(applyGhostOverlay(base)).toBe(base);
    expect(
      buildXrayConfig(profile, outbound, base),
    ).toBe(buildXrayConfig(profile, outbound, { ...base, ghostMode: false }));
  });

  it("never rewrites the saved preferences, it only overlays them", () => {
    const saved: VpnSettings = {
      ...ghost,
      killSwitch: false,
      allowBypass: true,
      strictLeakProtection: false,
      appRoutingMode: "denylist",
      appPackages: ["com.bank.app"],
      dnsMode: "system",
    };
    const effective = applyGhostOverlay(saved);
    expect(effective.killSwitch).toBe(true);
    expect(effective.allowBypass).toBe(false);
    expect(effective.strictLeakProtection).toBe(true);
    expect(effective.appRoutingMode).toBe("all");
    expect(effective.appPackages).toEqual([]);
    expect(effective.dnsMode).toBe("doh");
    // The object the user saved is unchanged.
    expect(saved.killSwitch).toBe(false);
    expect(saved.appRoutingMode).toBe("denylist");
    expect(saved.dnsMode).toBe("system");
  });

  it("forces every native option that decides whether traffic can escape", () => {
    const options = JSON.parse(
      nativeOptions(profile, {
        ...ghost,
        killSwitch: false,
        allowBypass: true,
        strictLeakProtection: false,
        appRoutingMode: "allowlist",
        appPackages: ["com.example.one"],
      }),
    );
    expect(options.ghostMode).toBe(true);
    expect(options.killSwitch).toBe(true);
    expect(options.allowBypass).toBe(false);
    expect(options.strictLeakProtection).toBe(true);
    expect(options.appRoutingMode).toBe("all");
    expect(options.appPackages).toEqual([]);
  });

  it("does not turn Kill Switch on when Ghost Mode is off", () => {
    expect(JSON.parse(nativeOptions(profile, base)).killSwitch).toBe(false);
  });
});

describe("Ghost Mode DNS", () => {
  const dnsServers = (settings: VpnSettings) =>
    JSON.parse(buildXrayConfig(profile, outbound, settings)).dns.servers;

  it("replaces the ISP resolver with encrypted DNS", () => {
    const servers = dnsServers({ ...ghost, dnsMode: "system" });
    expect(JSON.stringify(servers)).not.toMatch(/localhost/);
    expect(servers[0]).toMatch(/^https:\/\//);
  });

  it("overrides the local resolver that Iran Network Assist installs", () => {
    const assist: VpnSettings = { ...base, iranNetworkAssist: true };
    expect(JSON.stringify(dnsServers(assist))).toMatch(/localhost/);
    expect(JSON.stringify(dnsServers({ ...assist, ghostMode: true }))).not.toMatch(
      /localhost/,
    );
  });

  it("drops the third-party plain-text resolver pool", () => {
    const pool: VpnSettings = {
      ...base,
      dnsMode: "custom",
      dnsServer: "9.9.9.9",
      dnsResolverPool: "community",
    };
    const community = COMMUNITY_DNS_POOL.map((address) => address);
    expect(dnsServers(pool)).toEqual(expect.arrayContaining(community.slice(0, 4)));
    const hardened = dnsServers({ ...pool, ghostMode: true });
    // The user's own primary/backup resolvers stay; only the pool is dropped.
    expect(hardened).toEqual(["9.9.9.9", "8.8.8.8"]);
    expect(hardened.some((server: string) => (community as string[]).includes(server))).toBe(
      false,
    );
  });
});

describe("Ghost Mode routing proof (audit of the generated config)", () => {
  it("passes every audit check for a default Ghost configuration", () => {
    const checks = auditXrayConfig(buildXrayConfig(profile, outbound, ghost));
    expect(checks.filter((check) => !check.ok)).toEqual([]);
  });

  it("passes the audit even when the user had opened every hole", () => {
    const hostile: VpnSettings = {
      ...ghost,
      strictLeakProtection: false,
      bypassPrivateNetworks: true,
      allowBypass: true,
      blockIpv6Leaks: false,
      killSwitch: false,
      dnsMode: "system",
      iranNetworkAssist: true,
    };
    const failed = auditXrayConfig(
      buildXrayConfig(profile, outbound, hostile),
    ).filter((check) => !check.ok);
    expect(failed).toEqual([]);
  });

  it("the audit really detects a leak (it is not a rubber stamp)", () => {
    const leaky: VpnSettings = {
      ...base,
      strictLeakProtection: false,
      bypassPrivateNetworks: true,
      blockIpv6Leaks: false,
      ipStackMode: "dual",
      accessStrategy: "manual",
      iranNetworkAssist: true,
    };
    const failed = auditXrayConfig(buildXrayConfig(profile, outbound, leaky))
      .filter((check) => !check.ok)
      .map((check) => check.id);
    expect(failed).toContain("no-direct-route");
    expect(failed).toContain("dns-not-local");
  });

  it("keeps the proxy-mode listeners on loopback under Ghost Mode", () => {
    const config = buildXrayConfig(profile, outbound, {
      ...ghost,
      mode: "proxy",
      shareProxyOnLan: false,
    });
    expect(auditXrayConfig(config).find((c) => c.id === "inbound-loopback")?.ok).toBe(
      true,
    );
  });
});

describe("Ghost Mode does not break normal traffic", () => {
  it("still routes ordinary traffic through the proxy", () => {
    const rules = rulesOf(ghost);
    expect(rules[rules.length - 1]).toMatchObject({ outboundTag: "proxy" });
  });

  it("does not add the STUN block unless the user asks for it", () => {
    expect(rulesOf(ghost).some((rule) => rule.ruleTag === "ghost-stun-block")).toBe(
      false,
    );
  });

  it("adds a UDP-only STUN block when requested, including outside Ghost Mode", () => {
    const withStun = rulesOf({ ...ghost, ghostBlockStun: true });
    const stun = withStun.find((rule) => rule.ruleTag === "ghost-stun-block");
    expect(stun).toMatchObject({
      outboundTag: "block",
      network: "udp",
      port: GHOST_STUN_PORTS,
    });
    // Placed after the DNS capture rule so DNS keeps working.
    expect(withStun[0].outboundTag).toBe("dns-out");
    expect(rulesOf({ ...base, ghostBlockStun: true })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleTag: "ghost-stun-block" }),
      ]),
    );
  });

  it("does not touch the generated config when the STUN guard is off", () => {
    const a = buildXrayConfig(profile, outbound, base);
    const b = buildXrayConfig(profile, outbound, {
      ...base,
      ghostBlockStun: false,
      webrtcPrivacyGuard: false,
    });
    expect(a).toBe(b);
  });

  it("hardens routing and blocks STUN when WebRTC Privacy Guard is enabled", () => {
    const guarded = { ...base, webrtcPrivacyGuard: true };
    const options = JSON.parse(nativeOptions(profile, guarded));
    expect(options.strictLeakProtection).toBe(true);
    expect(options.killSwitch).toBe(true);
    expect(options.allowBypass).toBe(false);
    expect(options.appRoutingMode).toBe("all");
    expect(rulesOf(guarded)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleTag: "ghost-stun-block",
          outboundTag: "block",
          network: "udp",
          port: GHOST_STUN_PORTS,
        }),
      ]),
    );
  });
});

describe("Ghost posture model", () => {
  it("reports Off, Partial or Full from the real effective state", () => {
    expect(ghostLevel(base)).toBe("off");
    expect(ghostLevel(ghost)).toBe("full");
    // Proxy mode cannot guarantee device-wide protection.
    expect(ghostLevel({ ...ghost, mode: "proxy" })).toBe("partial");
  });

  it("exposes the unprotected DNS resolver when Ghost Mode is off", () => {
    const items = ghostPosture({ ...base, dnsMode: "system" });
    expect(items.find((item) => item.id === "dns")?.state).toBe("off");
    expect(
      ghostPosture({ ...base, dnsMode: "system", ghostMode: true }).find(
        (item) => item.id === "dns",
      )?.state,
    ).toBe("on");
  });
});

describe("Privacy probe parsing", () => {
  it("reads the documented ipify and ipwho.is shapes", () => {
    expect(parseIpEcho({ ip: "203.0.113.7" })).toBe("203.0.113.7");
    expect(parseIpEcho(null)).toBeUndefined();
    expect(
      parseGeo({
        success: true,
        ip: "203.0.113.7",
        country: "Germany",
        country_code: "DE",
        city: "Frankfurt",
        connection: { isp: "Example Hosting" },
        timezone: { id: "Europe/Berlin" },
      }),
    ).toEqual({
      ip: "203.0.113.7",
      country: "Germany",
      countryCode: "DE",
      city: "Frankfurt",
      isp: "Example Hosting",
      timezone: "Europe/Berlin",
    });
    expect(parseGeo({ success: false, message: "limit" })).toBeUndefined();
  });

  it("collects partial results and never throws when a service fails", async () => {
    const answers: Record<string, unknown> = {
      "https://api.ipify.org?format=json": { ip: "203.0.113.7" },
      "https://ipwho.is/": {
        success: true,
        ip: "203.0.113.7",
        timezone: { id: "Europe/Berlin" },
      },
    };
    const probe = await runPrivacyProbe({
      now: () => 42,
      fetchImpl: async (url) => {
        if (!(url in answers)) throw new Error("offline");
        return { ok: true, status: 200, json: async () => answers[url] };
      },
    });
    expect(probe.checkedAt).toBe(42);
    expect(probe.ipv4).toBe("203.0.113.7");
    expect(probe.dualStack).toBeUndefined();
    expect(probe.geo?.timezone).toBe("Europe/Berlin");
    expect(probe.errors).toEqual(["IPv6 check: offline"]);
  });

  it("treats an HTTP error as a failure instead of trusting the body", async () => {
    const probe = await runPrivacyProbe({
      fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }),
    });
    expect(probe.ipv4).toBeUndefined();
    expect(probe.errors).toHaveLength(3);
  });
});

describe("Privacy findings", () => {
  const exit: ProbeResult = {
    checkedAt: 1,
    ipv4: "203.0.113.7",
    dualStack: "203.0.113.7",
    geo: {
      ip: "203.0.113.7",
      country: "Germany",
      city: "Frankfurt",
      timezone: "Europe/Berlin",
    },
    errors: [],
  };
  const ids = (findings: { id: string }[]) => findings.map((f) => f.id);

  it("says plainly that the VPN is off", () => {
    const findings = evaluateProbe({
      probe: exit,
      vpnConnected: false,
      settings: ghost,
    });
    expect(ids(findings)).toContain("not-connected");
    expect(summarizeFindings(findings).tone).toBe("bad");
  });

  it("flags the real IP when it equals the pre-connect address", () => {
    const findings = evaluateProbe({
      probe: exit,
      vpnConnected: true,
      baselineIp: "203.0.113.7",
      settings: ghost,
    });
    expect(ids(findings)).toContain("same-ip");
    expect(summarizeFindings(findings).title).toBe("Leak detected");
  });

  it("reports a clean tunnel with a matching time zone", () => {
    const findings = evaluateProbe({
      probe: exit,
      vpnConnected: true,
      baselineIp: "198.51.100.9",
      deviceTimeZone: "Europe/Berlin",
      settings: ghost,
    });
    expect(ids(findings)).toEqual(
      expect.arrayContaining(["exit-ip", "ipv6-closed", "timezone-ok"]),
    );
    expect(summarizeFindings(findings).tone).toBe("ok");
  });

  it("flags a visible IPv6 address as a leak when protection is on", () => {
    const findings = evaluateProbe({
      probe: { ...exit, dualStack: "2001:db8::1234" },
      vpnConnected: true,
      settings: ghost,
    });
    expect(findings.find((f) => f.id === "ipv6-visible")?.severity).toBe("bad");
  });

  it("warns about split exit addresses", () => {
    const findings = evaluateProbe({
      probe: { ...exit, dualStack: "198.51.100.77" },
      vpnConnected: true,
      settings: ghost,
    });
    expect(ids(findings)).toContain("split-path");
  });

  it("warns about a device time zone that contradicts the exit location", () => {
    const findings = evaluateProbe({
      probe: exit,
      vpnConnected: true,
      deviceTimeZone: "Asia/Tehran",
      settings: ghost,
      now: Date.UTC(2026, 0, 15),
    });
    const tz = findings.find((f) => f.id === "timezone");
    expect(tz?.severity).toBe("warn");
    expect(tz?.action).toBe("open-date-settings");
  });

  it("never claims GPS or system lockdown are solved", () => {
    const findings = evaluateProbe({
      probe: exit,
      vpnConnected: true,
      settings: ghost,
    });
    expect(findings.find((f) => f.id === "gps")?.severity).toBe("info");
    expect(findings.find((f) => f.id === "always-on")?.severity).toBe("info");
  });

  it("does not flag two zone names that share the same offset", () => {
    const at = Date.UTC(2026, 0, 15);
    expect(timeZonesDiffer("Europe/Berlin", "Europe/Paris", at)).toBe(false);
    expect(timeZonesDiffer("Europe/Berlin", "Asia/Tehran", at)).toBe(true);
  });
});
