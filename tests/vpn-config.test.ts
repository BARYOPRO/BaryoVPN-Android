import { describe, expect, it, vi } from "vitest";

import {
  buildXrayConfig,
  nativeOptions,
  COMMUNITY_DNS_POOL,
} from "../lib/vpn/config-builder";
import { buildStandardShareUri } from "../lib/vpn/profile-share";
import {
  checkPingEndpoint,
  normalizePingExpectedStatus,
  normalizePingUrl,
} from "../lib/vpn/ping";
import { parseConfigInput } from "../lib/vpn/parser";
import {
  fetchOutlineAccessKey,
  outlineSourceFromOutbound,
  parseImportPayload,
  parseOutlineConfig,
} from "../lib/vpn/outline";
import {
  inspectProfile,
  selectProfileEngine,
} from "../lib/vpn/profile-intelligence";
import {
  backupHealth,
  createSafeProfileShare,
  recommendProfile,
} from "../lib/vpn/reliability";
import { resolveNetworkProfile } from "../lib/vpn/network-profiles";
import {
  resolveActiveTabKey,
  resolveSelectedProfileId,
  resolveSubscriptionRefreshSelection,
  sortProfilesNewestFirst,
} from "../lib/vpn/selection";
import {
  effectiveStartupDestination,
  startupDestinationPath,
} from "../lib/vpn/startup";
import {
  isSubscriptionUrlCandidate,
  parseSubscriptionPayload,
  parseSubscriptionUserinfo,
  suggestUniqueSubscriptionName,
} from "../lib/vpn/subscriptions";
import {
  applyTransportEditorState,
  readTransportEditorState,
} from "../lib/vpn/transport-editor";
import { applyTransportSafety } from "../lib/vpn/transport-safety";
import { EMPTY_STATUS } from "../lib/vpn/types";
import type { ServerProfile, VpnSettings } from "../lib/vpn/types";

const profile: ServerProfile = {
  id: "profile-test",
  name: "Test server",
  protocol: "vless",
  host: "edge.example.com",
  port: 443,
  createdAt: 1,
  updatedAt: 1,
  isDefault: true,
};

const settings: VpnSettings = {
  theme: "system",
  startupDestination: "home",
  mode: "vpn",
  connectionPreset: "compatibility",
  accessStrategy: "manual",
  autoOptimize: true,
  dnsServer: "1.1.1.1",
  backupDnsServer: "8.8.8.8",
  dnsMode: "custom",
  dohUrl: "https://cloudflare-dns.com/dns-query",
  dotHost: "cloudflare-dns.com",
  dotPort: 853,
  blockIpv6Leaks: true,
  validateCertificates: true,
  tlsMinVersion: "1.2",
  networkProfile: "compatibility",
  ipv6: true,
  autoReconnect: true,
  killSwitch: false,
  startOnBoot: false,
  mtu: 1500,
  domainStrategy: "AsIs",
  dnsQueryStrategy: "UseIP",
  enableFakeDns: false,
  fakeDnsPoolSize: 16384,
  enableSniffing: true,
  sniffingMode: "route-only",
  sniffingProtocols: ["http", "tls", "quic", "fakedns"],
  enableDnsCache: true,
  parallelDnsQueries: true,
  bypassPrivateNetworks: false,
  allowBypass: false,
  enableUdp: true,
  quicMode: "force-tcp",
  youtubeQuicEnabled: true,
  connectionIdleSeconds: 300,
  enableMux: false,
  muxConcurrency: 8,
  fragmentPackets: "off",
  fragmentLength: "100-200",
  fragmentInterval: "10-20",
  transportSafetyGuard: true,
  appRoutingMode: "all",
  appPackages: [],
  pingUrl: "https://www.google.com/gen_204",
  pingExpectedStatus: 204,
};

describe("Transport Safety Guard", () => {
  it("does not mutate saved settings while disabling incompatible XHTTP Mux", () => {
    const requested = { ...settings, enableMux: true };
    const decision = applyTransportSafety(
      profile,
      {
        protocol: "vless",
        streamSettings: { network: "xhttp" },
      },
      requested,
    );
    expect(decision.settings.enableMux).toBe(false);
    expect(requested.enableMux).toBe(true);
    expect(decision.reasons.join(" ")).toMatch(/mux disabled/i);
  });

  it("falls back to TCP when UDP is disabled", () => {
    const decision = applyTransportSafety(
      profile,
      {
        protocol: "vless",
        streamSettings: { network: "tcp" },
      },
      { ...settings, enableUdp: false, videoTransportMode: "both" },
    );
    expect(decision.settings.videoTransportMode).toBe("tcp");
    expect(decision.settings.quicMode).toBe("force-tcp");
  });

  it("disables Fragment for QUIC-native transports", () => {
    const decision = applyTransportSafety(
      profile,
      {
        protocol: "vless",
        streamSettings: { network: "kcp" },
      },
      { ...settings, fragmentPackets: "tlshello" },
    );
    expect(decision.settings.fragmentPackets).toBe("off");
  });
});

describe("Hotspot Gateway authentication", () => {
  const gatewaySettings = {
    ...settings,
    mode: "vpn" as const,
    hotspotGatewayEnabled: true,
  };
  const gatewayInbounds = (config: string) =>
    JSON.parse(config).inbounds.filter(
      (item: { tag?: string }) =>
        item.tag === "socks-in" || item.tag === "http-in",
    );

  it("applies independently selected Gateway ports only to the LAN proxy inbounds", () => {
    const inbounds = gatewayInbounds(
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: {} },
        {
          ...gatewaySettings,
          hotspotGatewaySocksPort: 23456,
          hotspotGatewayHttpPort: 34567,
        },
      ),
    );
    expect(
      inbounds.find((item: { tag: string }) => item.tag === "socks-in").port,
    ).toBe(23456);
    expect(
      inbounds.find((item: { tag: string }) => item.tag === "http-in").port,
    ).toBe(34567);
  });

  it("keeps legacy UDP behavior unless the Gateway SOCKS policy is explicitly saved", () => {
    const oldSettings = { ...gatewaySettings, enableUdp: false };
    const config = JSON.parse(
      buildXrayConfig(profile, { protocol: "vless", settings: {} }, oldSettings),
    );
    const inbounds = gatewayInbounds(JSON.stringify(config));
    expect(inbounds.find((item: { tag: string }) => item.tag === "socks-in").settings.udp).toBe(false);

    const enabledConfig = JSON.parse(
      buildXrayConfig(profile, { protocol: "vless", settings: {} }, {
        ...oldSettings,
        hotspotGatewayUdpEnabled: true,
        youtubeQuicEnabled: false,
      }),
    );
    const enabledInbounds = gatewayInbounds(JSON.stringify(enabledConfig));
    expect(enabledInbounds.find((item: { tag: string }) => item.tag === "socks-in").settings.udp).toBe(true);
    expect(enabledInbounds.find((item: { tag: string }) => item.tag === "http-in").settings.udp).toBeUndefined();
    const udpBlock = enabledConfig.routing.rules.find(
      (rule: { ruleTag?: string }) => rule.ruleTag === "udp-disabled-by-setting",
    );
    expect(udpBlock.inboundTag).toContain("tun-in");
    expect(udpBlock.inboundTag).not.toContain("socks-in");
  });

  it("lets the global UDP setting control SOCKS5 when no Gateway override exists", () => {
    const enabled = gatewayInbounds(
      buildXrayConfig(profile, { protocol: "vless", settings: {} }, {
        ...gatewaySettings,
        enableUdp: true,
      }),
    ).find((item: { tag: string }) => item.tag === "socks-in");
    const disabled = gatewayInbounds(
      buildXrayConfig(profile, { protocol: "vless", settings: {} }, {
        ...gatewaySettings,
        enableUdp: false,
      }),
    ).find((item: { tag: string }) => item.tag === "socks-in");
    expect(enabled.settings.udp).toBe(true);
    expect(disabled.settings.udp).toBe(false);
  });

  it("rejects duplicate and out-of-range Gateway ports", () => {
    expect(() =>
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: {} },
        {
          ...gatewaySettings,
          hotspotGatewaySocksPort: 23456,
          hotspotGatewayHttpPort: 23456,
        },
      ),
    ).toThrow(/must be different/i);
    expect(() =>
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: {} },
        { ...gatewaySettings, hotspotGatewaySocksPort: 1000 },
      ),
    ).toThrow(/1024 to 65535/i);
  });

  it("preserves unauthenticated behavior by default", () => {
    const inbounds = gatewayInbounds(
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: {} },
        gatewaySettings,
      ),
    );
    expect(
      inbounds.find((item: { tag: string }) => item.tag === "socks-in")
        .settings,
    ).toMatchObject({ auth: "noauth" });
    expect(
      inbounds.find((item: { tag: string }) => item.tag === "http-in").settings
        .users,
    ).toBeUndefined();
  });

  it("refuses to build an open Gateway when authentication is enabled but credentials are absent", () => {
    expect(() =>
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: {} },
        { ...gatewaySettings, hotspotGatewayAuthEnabled: true },
      ),
    ).toThrow(/credentials are missing/i);
  });

  it("protects both SOCKS5 and HTTP inbound with the same Xray user credentials when enabled", () => {
    const inbounds = gatewayInbounds(
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: {} },
        {
          ...gatewaySettings,
          hotspotGatewayAuthEnabled: true,
          hotspotGatewayUsername: "alice",
        },
        { username: "alice", password: "a-very-strong-passphrase" },
      ),
    );
    expect(
      inbounds.find((item: { tag: string }) => item.tag === "socks-in")
        .settings,
    ).toMatchObject({
      auth: "password",
      users: [{ user: "alice", pass: "a-very-strong-passphrase" }],
    });
    expect(
      inbounds.find((item: { tag: string }) => item.tag === "http-in").settings,
    ).toMatchObject({
      users: [{ user: "alice", pass: "a-very-strong-passphrase" }],
    });
  });
});

describe("Standard QR share links", () => {
  it("blocks unsupported outbound data before it reaches the native Xray validator", () => {
    expect(() =>
      buildXrayConfig(
        profile,
        { protocol: "unsupported", settings: {} },
        settings,
      ),
    ).toThrow(/unsupported protocol data/i);
  });

  it("produces a VLESS URI that the normal parser can import", () => {
    const share = buildStandardShareUri(profile, {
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
      streamSettings: {
        network: "ws",
        security: "tls",
        wsSettings: { path: "/vpn", headers: { Host: "cdn.example.com" } },
        tlsSettings: { serverName: "cdn.example.com" },
      },
    });
    expect(share).toMatch(/^vless:\/\//);
    expect(parseConfigInput(share!)[0]).toMatchObject({
      protocol: "vless",
      host: profile.host,
      port: profile.port,
    });
  });

  it("exports standard SOCKS5 and HTTP proxy links with credentials", () => {
    const socks = buildStandardShareUri(
      { ...profile, protocol: "socks", host: "socks.example.com", port: 1080 },
      {
        tag: "proxy",
        protocol: "socks",
        settings: {
          address: "socks.example.com",
          port: 1080,
          user: "alice",
          pass: "secret",
        },
      },
    );
    const http = buildStandardShareUri(
      { ...profile, protocol: "http", host: "http.example.com", port: 8080 },
      {
        tag: "proxy",
        protocol: "http",
        settings: {
          address: "http.example.com",
          port: 8080,
          user: "alice",
          pass: "secret",
        },
      },
    );
    expect(socks).toBe(
      "socks5://alice:secret@socks.example.com:1080#Test%20server",
    );
    expect(http).toBe(
      "http://alice:secret@http.example.com:8080#Test%20server",
    );
    expect(parseConfigInput(socks!)[0]).toMatchObject({
      protocol: "socks",
      host: "socks.example.com",
      port: 1080,
    });
    expect(parseConfigInput(http!)[0]).toMatchObject({
      protocol: "http",
      host: "http.example.com",
      port: 8080,
    });
  });

  it("brackets IPv6 authorities in every supported share format", () => {
    const ipv6 = "2001:db8::20";
    const vless = buildStandardShareUri(
      { ...profile, host: ipv6 },
      {
        tag: "proxy",
        protocol: "vless",
        settings: {
          vnext: [
            {
              address: ipv6,
              port: 443,
              users: [
                {
                  id: "11111111-1111-1111-1111-111111111111",
                  encryption: "none",
                },
              ],
            },
          ],
        },
      },
    );
    const trojan = buildStandardShareUri(
      { ...profile, protocol: "trojan", host: ipv6 },
      {
        tag: "proxy",
        protocol: "trojan",
        settings: {
          servers: [{ address: ipv6, port: 443, password: "secret" }],
        },
      },
    );
    const shadowsocks = buildStandardShareUri(
      { ...profile, protocol: "shadowsocks", host: ipv6 },
      {
        tag: "proxy",
        protocol: "shadowsocks",
        settings: {
          servers: [
            {
              address: ipv6,
              port: 8388,
              method: "aes-128-gcm",
              password: "secret",
            },
          ],
        },
      },
    );
    const socks = buildStandardShareUri(
      { ...profile, protocol: "socks", host: ipv6 },
      {
        tag: "proxy",
        protocol: "socks",
        settings: { address: ipv6, port: 1080 },
      },
    );
    const http = buildStandardShareUri(
      { ...profile, protocol: "http", host: ipv6 },
      {
        tag: "proxy",
        protocol: "http",
        settings: { address: ipv6, port: 8080 },
      },
    );

    expect(vless).toContain("@[2001:db8::20]:443");
    expect(trojan).toContain("@[2001:db8::20]:443");
    expect(socks).toContain("://[2001:db8::20]:1080");
    expect(http).toContain("://[2001:db8::20]:8080");
    expect(parseConfigInput(vless!)[0]).toMatchObject({
      host: ipv6,
      port: 443,
    });
    expect(parseConfigInput(trojan!)[0]).toMatchObject({
      host: ipv6,
      port: 443,
    });
    expect(parseConfigInput(shadowsocks!)[0]).toMatchObject({
      host: ipv6,
      port: 8388,
    });
    expect(parseConfigInput(socks!)[0]).toMatchObject({
      host: ipv6,
      port: 1080,
    });
    expect(parseConfigInput(http!)[0]).toMatchObject({
      host: ipv6,
      port: 8080,
    });
  });
});

describe("Editable ping target", () => {
  it("validates the URL and HTTP status range", () => {
    expect(normalizePingUrl("https://www.google.com/gen_204")).toBe(
      "https://www.google.com/gen_204",
    );
    expect(normalizePingExpectedStatus(204)).toBe(204);
    expect(() => normalizePingUrl("google.com/gen_204")).toThrow(
      "http:// or https://",
    );
    expect(() => normalizePingExpectedStatus(99)).toThrow("100 to 599");
  });

  it("accepts only the configured real response status", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(null, { status: 204 })) as typeof fetch;
    await expect(
      checkPingEndpoint("https://www.google.com/gen_204", 204),
    ).resolves.toMatchObject({ ok: true, status: 204 });
    await expect(
      checkPingEndpoint("https://www.google.com/gen_204", 200),
    ).resolves.toMatchObject({ ok: false, status: 204 });
    globalThis.fetch = originalFetch;
  });
});

describe("Profile ordering", () => {
  it("keeps the newest profile first with stable ordering for equal timestamps", () => {
    const ordered = sortProfilesNewestFirst([
      { id: "old", createdAt: 10 },
      { id: "new", createdAt: 20 },
      { id: "same-a", createdAt: 20 },
      { id: "same-b", createdAt: 20 },
    ]);
    expect(ordered.map((item) => item.id)).toEqual([
      "new",
      "same-a",
      "same-b",
      "old",
    ]);
  });
});

describe("Network Profile resolution", () => {
  it("applies only the matching enabled override while retaining the global settings object unchanged", () => {
    const resolved = resolveNetworkProfile(
      {
        ...settings,
        wifiOverride: {
          enabled: true,
          dnsServer: "9.9.9.9",
          mtu: 1360,
          quicMode: "auto",
          defaultProfileId: "wifi-server",
        },
      },
      "wifi",
    );
    expect(resolved).toMatchObject({
      applied: true,
      profileId: "wifi-server",
      label: "Wi‑Fi",
    });
    expect(resolved.settings).toMatchObject({
      dnsServer: "9.9.9.9",
      mtu: 1360,
      quicMode: "auto",
    });
    expect(
      resolveNetworkProfile(
        { ...settings, wifiOverride: { enabled: true, dnsServer: "9.9.9.9" } },
        "mobile",
      ),
    ).toMatchObject({ applied: false, settings });
  });
});

describe("Subscription quota metadata", () => {
  it("parses valid server-provided usage and expiry without estimating missing values", () => {
    expect(
      parseSubscriptionUserinfo(
        "upload=1024; download=2048; total=8192; expire=2000000000",
        10,
      ),
    ).toEqual({
      uploadBytes: 1024,
      downloadBytes: 2048,
      totalBytes: 8192,
      expireAt: 2_000_000_000_000,
      refreshedAt: 10,
    });
    expect(
      parseSubscriptionUserinfo("upload=1024; download=2048; total=2000"),
    ).toBeUndefined();
    expect(parseSubscriptionUserinfo(null)).toBeUndefined();
  });

  it("keeps ordinary provider URLs out of manual configuration import while allowing credentialed HTTP proxies", () => {
    expect(
      isSubscriptionUrlCandidate(
        "https://provider.example/subscription?token=abc",
      ),
    ).toBe(true);
    expect(isSubscriptionUrlCandidate("http://provider.example/list")).toBe(
      false,
    );
    expect(
      isSubscriptionUrlCandidate("https://alice:secret@proxy.example:8443"),
    ).toBe(false);
    expect(isSubscriptionUrlCandidate("vless://id@edge.example:443")).toBe(
      false,
    );
    expect(
      isSubscriptionUrlCandidate(
        "https://provider.example/list\nhttps://other.example/list",
      ),
    ).toBe(false);
  });

  it("suggests a non-duplicate name for a scanned subscription", () => {
    const first = suggestUniqueSubscriptionName(
      ["Aurora Route", "Cobalt Link"],
      "provider.example",
    );
    const second = suggestUniqueSubscriptionName(
      [first, "Aurora Route", "Cobalt Link"],
      "provider.example",
    );
    expect(first).not.toBe("Aurora Route");
    expect(second.toLocaleLowerCase()).not.toBe(first.toLocaleLowerCase());
  });
});

describe("Reliability helpers", () => {
  it("recommends only measured eligible servers and redacts safe-share credentials by construction", () => {
    const candidate = {
      ...profile,
      id: "fast",
      lastPing: 42,
      lastTestedAt: 20,
    };
    expect(
      recommendProfile([{ ...profile, id: "untested" }, candidate], [], "wifi")
        ?.id,
    ).toBe("fast");
    expect(createSafeProfileShare(candidate)).not.toContain("outbound");
    expect(
      backupHealth({
        format: "baryo-backup",
        version: 2,
        profiles: [],
        subscriptions: [],
      }),
    ).toMatchObject({ valid: true, profileCount: 0 });
  });
});

describe("V2Ray configuration parsing", () => {
  it("selects Xray as the only executable engine and reports unsafe TLS settings", () => {
    const [vless] = parseConfigInput(
      "vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@example.com:443?security=tls&sni=edge.example.com#VLESS",
    );
    expect(selectProfileEngine(vless)).toBe("xray");
    expect(inspectProfile(vless)).toMatchObject({ engine: "xray", tls: "tls" });
    const insecure = {
      ...vless,
      outbound: {
        ...vless.outbound,
        streamSettings: {
          ...(vless.outbound.streamSettings as Record<string, unknown>),
          tlsSettings: { allowInsecure: true },
        },
      },
    };
    expect(
      inspectProfile(insecure).findings.some(
        (finding) => finding.code === "tls-insecure",
      ),
    ).toBe(true);
  });

  it("migrates legacy XTLS links to TLS while preserving Vision flow", () => {
    const [parsed] = parseConfigInput(
      "vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@legacy.example.com:443?security=xtls&sni=legacy.example.com&flow=xtls-rprx-vision&type=tcp#Legacy%20XTLS",
    );
    expect(parsed.outbound.streamSettings).toMatchObject({
      network: "tcp",
      security: "tls",
      tlsSettings: { serverName: "legacy.example.com" },
    });
    expect(
      (
        parsed.outbound.settings as {
          vnext: Array<{ users: Array<{ flow?: string }> }>;
        }
      ).vnext[0].users[0].flow,
    ).toBe("xtls-rprx-vision");
  });
  it("parses a VLESS Reality URI without exposing it as metadata", () => {
    const [parsed] = parseConfigInput(
      "vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@edge.example.com:443?encryption=none&security=reality&sni=www.cloudflare.com&fp=chrome&pbk=public-key&sid=abcd&type=tcp#Edge",
    );
    expect(parsed.protocol).toBe("vless");
    expect(parsed.host).toBe("edge.example.com");
    expect(parsed.port).toBe(443);
    expect(
      (
        parsed.outbound.settings as {
          vnext: Array<{ users: Array<{ id: string }> }>;
        }
      ).vnext[0].users[0].id,
    ).toBe("b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222");
  });

  it("does not layer automatic Web Turbo Mux over VLESS Reality", () => {
    const [parsed] = parseConfigInput(
      "vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@edge.example.com:443?encryption=none&security=reality&sni=www.cloudflare.com&fp=chrome&pbk=public-key&sid=abcd&type=tcp&flow=xtls-rprx-vision#Reality",
    );
    const config = JSON.parse(
      buildXrayConfig({ ...profile, host: parsed.host, port: parsed.port }, parsed.outbound, {
        ...settings,
        webTurboMode: "balanced",
        enableMux: false,
      }),
    );
    const proxy = config.outbounds.find(
      (item: { tag: string }) => item.tag === "proxy",
    );
    expect(proxy.mux).toEqual({ enabled: false });
    expect(proxy.streamSettings).toMatchObject({
      security: "reality",
      realitySettings: {
        serverName: "www.cloudflare.com",
        fingerprint: "chrome",
        publicKey: "public-key",
        shortId: "abcd",
      },
    });
  });

  it("migrates legacy XTLS JSON without dropping xtlsSettings or Vision flow", () => {
    const [parsed] = parseConfigInput(
      JSON.stringify({
        protocol: "vless",
        settings: {
          vnext: [
            {
              address: "json-legacy.example.com",
              port: 443,
              users: [
                {
                  id: "b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222",
                  encryption: "none",
                  flow: "xtls-rprx-vision",
                },
              ],
            },
          ],
        },
        streamSettings: {
          network: "tcp",
          security: "xtls",
          xtlsSettings: { serverName: "json-legacy.example.com" },
        },
      }),
    );
    expect(parsed.outbound.streamSettings).toMatchObject({
      security: "tls",
      tlsSettings: { serverName: "json-legacy.example.com" },
    });
    expect((parsed.outbound.settings as any).vnext[0].users[0].flow).toBe(
      "xtls-rprx-vision",
    );
  });
  it("rejects unknown configuration schemes clearly", () => {
    expect(() => parseConfigInput("unknown://configuration")).toThrow(
      "Paste a VLESS",
    );
  });

  it("imports every supported link from a mixed Telegram-style text block", () => {
    const input = [
      "trojan://secret@trojan.example.com:443?security=tls&sni=cdn.example.com#Trojan",
      "bless://unsupported-example",
      "vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@vless.example.com:443?security=tls&sni=cdn.example.com#VLESS",
      "ss://YWVzLTEyOC1nY206cGFzcw==@ss.example.com:8388#Shadowsocks",
    ].join("\n");
    const parsed = parseConfigInput(input);
    expect(parsed.map((item) => item.protocol)).toEqual([
      "trojan",
      "vless",
      "shadowsocks",
    ]);
  });

  it("parses a Trojan URI", () => {
    const [parsed] = parseConfigInput(
      "trojan://correct-horse-battery-staple@vpn.example.net:8443?security=tls&sni=vpn.example.net#Trojan",
    );
    expect(parsed.protocol).toBe("trojan");
    expect(parsed.host).toBe("vpn.example.net");
    expect(parsed.port).toBe(8443);
  });

  it("imports a single Hysteria2 URI and maps it to Xray hysteria v2", () => {
    const [parsed] = parseConfigInput(
      "hysteria2://p%40ss%3Aword@hy2.example.net:443/?insecure=1&sni=www.example.com#Hy2",
    );
    expect(parsed).toMatchObject({
      protocol: "hysteria2",
      host: "hy2.example.net",
      port: 443,
    });
    expect(parsed.outbound).toMatchObject({
      protocol: "hysteria",
      settings: { version: 2, address: "hy2.example.net", port: 443 },
      streamSettings: {
        method: "hysteria",
        security: "tls",
        tlsSettings: {
          serverName: "www.example.com",
          allowInsecure: true,
        },
        hysteriaSettings: { version: 2, auth: "p@ss:word" },
      },
    });
    expect(selectProfileEngine(parsed)).toBe("xray");
  });

  it("accepts a Hysteria2 Xray JSON outbound and exports it as a URI", () => {
    const [parsed] = parseConfigInput(
      JSON.stringify({
        tag: "Hy2 JSON",
        protocol: "hysteria",
        settings: { version: 2, address: "hy2.example.net", port: 443 },
        streamSettings: {
          method: "hysteria",
          security: "tls",
          tlsSettings: { serverName: "www.example.com" },
          hysteriaSettings: { version: 2, auth: "secret" },
        },
      }),
    );
    expect(parsed.protocol).toBe("hysteria2");
    expect(
      buildStandardShareUri(
        {
          ...profile,
          protocol: parsed.protocol,
          host: parsed.host,
          port: parsed.port,
        },
        parsed.outbound,
      ),
    ).toContain("hysteria2://secret@hy2.example.net:443/");
  });

  it("migrates Hysteria2 insecure metadata to VCN and never emits allowInsecure", () => {
    const [parsed] = parseConfigInput(
      "hysteria2://secret@hy2.example.net:443/?insecure=1&sni=www.example.com#Hy2",
    );
    const built = JSON.parse(
      buildXrayConfig(
        {
          ...profile,
          protocol: "hysteria2",
          host: parsed.host,
          port: parsed.port,
        },
        parsed.outbound,
        settings,
      ),
    );
    const outbound = built.outbounds.find(
      (item: { tag?: string }) => item.tag === "proxy",
    );
    expect(outbound).toMatchObject({
      protocol: "hysteria",
      settings: { version: 2, address: "hy2.example.net", port: 443 },
      streamSettings: {
        method: "hysteria",
        hysteriaSettings: { version: 2, auth: "secret" },
        tlsSettings: { verifyPeerCertByName: "www.example.com" },
      },
    });
    expect(JSON.stringify(outbound)).not.toContain("allowInsecure");
  });

  it("adds safe TLS defaults to Trojan and decodes escaped passwords", () => {
    const [parsed] = parseConfigInput(
      "trojan://p%40ss%3Aword@trojan.example.com:443#Trojan",
    );
    expect(parsed.outbound).toMatchObject({
      protocol: "trojan",
      settings: { servers: [{ password: "p@ss:word" }] },
      streamSettings: {
        network: "tcp",
        security: "tls",
        tlsSettings: { serverName: "trojan.example.com" },
      },
    });
  });

  it("imports SIP002 Shadowsocks links with encoded credentials and IPv6 endpoints", () => {
    const [parsed] = parseConfigInput(
      "ss://YWVzLTEyOC1nY206cGFzcw%3D%3D@[2001:db8::20]:8388#SS",
    );
    expect(parsed).toMatchObject({
      protocol: "shadowsocks",
      host: "2001:db8::20",
      port: 8388,
    });
    expect(parsed.outbound).toMatchObject({
      settings: { servers: [{ method: "aes-128-gcm", password: "pass" }] },
    });
  });

  it("preserves advanced WebSocket path, Host, and early-data metadata", () => {
    const [parsed] = parseConfigInput(
      "vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@edge.example.com:443?security=tls&type=websocket&host=cdn.example.com&path=%2Fedge%3Fed%3D1&ed=1024&eh=x-websocket-early-data&acceptProxyProtocol=true&sni=cdn.example.com#WebSocket",
    );
    expect(parsed.outbound.streamSettings).toMatchObject({
      network: "ws",
      wsSettings: {
        path: "/edge?ed=1",
        headers: { Host: "cdn.example.com" },
        maxEarlyData: 1024,
        earlyDataHeaderName: "x-websocket-early-data",
        acceptProxyProtocol: true,
      },
    });
  });

  it("accepts modern aliases and transport metadata for VMess and Shadowsocks", () => {
    const vmessPayload = btoa(
      JSON.stringify({
        v: "2",
        ps: "Modern VMess",
        add: "vmess.example.net",
        port: "443",
        id: "11111111-2222-3333-4444-555555555555",
        aid: "0",
        scy: "auto",
        net: "ws",
        tls: "tls",
        host: "cdn.example.net",
        path: "/edge",
        sni: "cdn.example.net",
        fp: "chrome",
      }),
    );
    const [vmess] = parseConfigInput(`vmess://${vmessPayload}`);
    expect(vmess.protocol).toBe("vmess");
    expect(
      (vmess.outbound.streamSettings as Record<string, unknown>).network,
    ).toBe("ws");
    const [shadowsocks] = parseConfigInput(
      "ss://YWVzLTI1Ni1nY206c2VjcmV0@ss.example.net:443?plugin=v2ray-plugin&plugin-opts=mode%3Dwebsocket#Modern%20SS",
    );
    expect(shadowsocks.protocol).toBe("shadowsocks");
    expect(
      (
        shadowsocks.outbound.settings as {
          servers: Array<{ plugin?: string; pluginOpts?: string }>;
        }
      ).servers[0],
    ).toMatchObject({ plugin: "v2ray-plugin", pluginOpts: "mode=websocket" });
  });

  it("parses SOCKS5 and HTTP proxy URIs without dropping credentials", () => {
    const [socks] = parseConfigInput(
      "socks5://user:password@proxy.example.net:1080#SOCKS%205",
    );
    const [http] = parseConfigInput(
      "https://alice:secret@http.example.net:8443#HTTPS%20proxy",
    );
    expect(socks.protocol).toBe("socks");
    expect(socks.outbound.settings).toMatchObject({
      address: "proxy.example.net",
      port: 1080,
      user: "user",
      pass: "password",
    });
    expect(http.protocol).toBe("http");
    expect(http.outbound.streamSettings).toMatchObject({
      security: "tls",
      tlsSettings: { serverName: "http.example.net" },
    });
  });

  it("parses current XHTTP controls and uTLS aliases", () => {
    const extra = encodeURIComponent(
      JSON.stringify({ scStreamUpServerSecs: "20-40" }),
    );
    const [parsed] = parseConfigInput(
      `vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@edge.example.com:443?security=tls&type=xhttp&host=cdn.example.com&path=%2Fapi&mode=auto&extra=${extra}&xPaddingBytes=50-500&noGRPCHeader=true&sni=cdn.example.com&utls=chrome&alpn=h2%2Chttp%2F1.1#XHTTP`,
    );
    expect(parsed.outbound.streamSettings).toMatchObject({
      network: "xhttp",
      xhttpSettings: {
        path: "/api",
        host: "cdn.example.com",
        mode: "auto",
        extra: { scStreamUpServerSecs: "20-40" },
        xPaddingBytes: "50-500",
        noGRPCHeader: true,
      },
      security: "tls",
      tlsSettings: {
        serverName: "cdn.example.com",
        fingerprint: "chrome",
        alpn: ["h2", "http/1.1"],
      },
    });
  });

  it("round-trips all advanced XHTTP fields through a VLESS share link", () => {
    const outbound = {
      protocol: "vless",
      settings: {
        vnext: [
          {
            address: "edge.example.com",
            port: 443,
            users: [
              {
                id: "b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222",
                encryption: "none",
                level: 8,
              },
            ],
          },
        ],
      },
      streamSettings: {
        network: "xhttp",
        security: "tls",
        tlsSettings: {
          serverName: "cdn.example.com",
          fingerprint: "chrome",
          alpn: ["h2"],
        },
        xhttpSettings: {
          path: "/api",
          host: "cdn.example.com",
          mode: "auto",
          extra: { scStreamUpServerSecs: "20-40" },
          scMaxEachPostBytes: "1000000-2000000",
          xPaddingBytes: "50-500",
          noGRPCHeader: true,
        },
      },
    };
    const shared = buildStandardShareUri(profile, outbound);
    expect(shared).toContain("scMaxEachPostBytes=1000000-2000000");
    expect(shared).toContain("xPaddingBytes=50-500");
    expect(shared).toContain("noGRPCHeader=true");
    const [roundTripped] = parseConfigInput(shared!);
    expect(roundTripped.outbound.streamSettings).toMatchObject({
      xhttpSettings: outbound.streamSettings.xhttpSettings,
    });
  });

  it("edits only stream settings and preserves UUID, flow and every credential field", () => {
    const outbound = {
      protocol: "vless",
      settings: {
        vnext: [
          {
            address: "edge.example.com",
            port: 443,
            users: [
              {
                id: "11111111-2222-3333-4444-555555555555",
                encryption: "none",
                flow: "xtls-rprx-vision",
                level: 8,
                email: "private@example.com",
              },
            ],
          },
        ],
      },
      streamSettings: {
        network: "xhttp",
        security: "reality",
        xhttpSettings: {
          path: "/old",
          host: "old.example.com",
          mode: "auto",
          extra: { keep: true },
        },
        realitySettings: {
          publicKey: "public-key",
          shortId: "abcd",
          serverName: "old.example.com",
          fingerprint: "chrome",
        },
      },
    };
    const beforeCredentials = JSON.stringify(outbound.settings);
    const state = readTransportEditorState(outbound);
    const updated = applyTransportEditorState(
      outbound,
      {
        ...state,
        path: "/new",
        host: "new.example.com",
        mode: "stream-up",
        extraJson: '{"scStreamUpServerSecs":"20-40"}',
        publicKey: "new-public-key",
      },
      "vless",
    );
    expect(JSON.stringify(updated.settings)).toBe(beforeCredentials);
    expect(updated.streamSettings).toMatchObject({
      network: "xhttp",
      xhttpSettings: {
        path: "/new",
        host: "new.example.com",
        mode: "stream-up",
        extra: { scStreamUpServerSecs: "20-40" },
      },
      realitySettings: { publicKey: "new-public-key" },
    });
  });

  it("rejects unsafe REALITY transport combinations before writing a config", () => {
    const outbound = {
      protocol: "vless",
      settings: {
        vnext: [{ users: [{ id: "11111111-2222-3333-4444-555555555555" }] }],
      },
      streamSettings: { network: "ws", security: "tls" },
    };
    const state = readTransportEditorState(outbound);
    expect(() =>
      applyTransportEditorState(
        outbound,
        { ...state, network: "ws", security: "reality" },
        "vless",
      ),
    ).toThrow("REALITY");
    expect(() =>
      applyTransportEditorState(
        outbound,
        { ...state, network: "xhttp", security: "tls", extraJson: "{broken" },
        "vless",
      ),
    ).toThrow("valid JSON");
  });

  it("maps Advanced TLS verification modes to current Xray fields", () => {
    const outbound = {
      protocol: "vless",
      settings: {
        vnext: [{ users: [{ id: "11111111-2222-3333-4444-555555555555" }] }],
      },
      streamSettings: {
        network: "ws",
        security: "tls",
        tlsSettings: { serverName: "edge.example.com", allowInsecure: true },
      },
    };
    const state = readTransportEditorState(outbound);
    const tlsOf = (value: unknown) =>
      (value as { streamSettings: { tlsSettings: Record<string, unknown> } })
        .streamSettings.tlsSettings;
    expect(state.tlsVerificationMode).toBe("legacy");
    const name = applyTransportEditorState(
      outbound,
      {
        ...state,
        tlsVerificationMode: "name",
        verificationName: "verify.example.com",
      },
      "vless",
    );
    expect(tlsOf(name)).toMatchObject({
      verifyPeerCertByName: "verify.example.com",
    });
    expect(tlsOf(name).allowInsecure).toBeUndefined();

    const pin = applyTransportEditorState(
      outbound,
      {
        ...state,
        tlsVerificationMode: "pin",
        pinnedPeerCertSha256: "a".repeat(64),
      },
      "vless",
    );
    expect(tlsOf(pin)).toMatchObject({ pinnedPeerCertSha256: "a".repeat(64) });
    expect(tlsOf(pin).allowInsecure).toBeUndefined();

    const strict = applyTransportEditorState(
      outbound,
      { ...state, tlsVerificationMode: "strict" },
      "vless",
    );
    expect(tlsOf(strict).allowInsecure).toBeUndefined();
    expect(() =>
      applyTransportEditorState(
        outbound,
        { ...state, tlsVerificationMode: "pin", pinnedPeerCertSha256: "bad" },
        "vless",
      ),
    ).toThrow("SHA-256");
  });

  it("accepts protected share backups and preserves immutable policy plus advertisement metadata", async () => {
    const protectedPolicy = {
      locked: true as const,
      networkPolicy: "wifi-only" as const,
      allowEditing: false as const,
      allowTransportEditing: false as const,
      allowSettingsEditing: false as const,
      allowReexport: false,
      adTitle: "Official group",
      adBody: "Use this profile for the community network.",
      adLink: "https://example.com/group",
    };
    const backup = {
      format: "baryo-backup" as const,
      version: 3 as const,
      exportedAt: Date.now(),
      protectedShare: protectedPolicy,
      subscriptions: [],
      profiles: [
        {
          metadata: {
            ...profile,
            networkPolicy: "wifi-only" as const,
            protectedPolicy,
          },
          outbound: {},
        },
      ],
      settings,
    };
    const parsed = JSON.parse(JSON.stringify(backup)) as typeof backup;
    expect(parsed.version).toBe(3);
    expect(parsed.protectedShare).toEqual(protectedPolicy);
    expect(parsed.profiles[0].metadata.protectedPolicy).toEqual(
      protectedPolicy,
    );
  });

  it("keeps HTTPS proxy SNI, uTLS fingerprint and ALPN metadata", () => {
    const [parsed] = parseConfigInput(
      "https://alice:secret@proxy.example.net:443?sni=edge.example.com&utls=chrome&alpn=h2%2Chttp%2F1.1#HTTPS",
    );
    expect(parsed.outbound.streamSettings).toMatchObject({
      security: "tls",
      tlsSettings: {
        serverName: "edge.example.com",
        fingerprint: "chrome",
        alpn: ["h2", "http/1.1"],
      },
    });
  });

  it("preserves gRPC transport details and enforces TLS validation", () => {
    const [parsed] = parseConfigInput(
      "vless://b9c3e6e9-4a59-4b94-8de8-e4a0d1d22222@edge.example.com:443?encryption=none&security=tls&type=grpc&serviceName=grpc-service&authority=cdn.example.com&sni=cdn.example.com#Grpc",
    );
    expect(parsed.outbound.streamSettings).toMatchObject({
      network: "grpc",
      grpcSettings: {
        serviceName: "grpc-service",
        authority: "cdn.example.com",
      },
    });
    const [insecure] = parseConfigInput(
      "trojan://password@edge.example.com:443?security=tls&insecure=1",
    );
    expect(insecure.outbound.streamSettings).toMatchObject({
      tlsSettings: { allowInsecure: true },
    });
  });

  it("imports supported outbounds from Xray JSON", () => {
    const entries = parseConfigInput(
      JSON.stringify({
        outbounds: [
          {
            tag: "json-server",
            protocol: "shadowsocks",
            settings: {
              servers: [
                {
                  address: "ss.example.org",
                  port: 8388,
                  method: "aes-128-gcm",
                  password: "secret",
                },
              ],
            },
          },
          { tag: "direct", protocol: "freedom" },
        ],
      }),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].protocol).toBe("shadowsocks");
    expect(entries[0].name).toBe("json-server");
  });

  it("imports Xray JSON SOCKS and HTTP outbounds", () => {
    const entries = parseConfigInput(
      JSON.stringify({
        outbounds: [
          {
            tag: "http-proxy",
            protocol: "http",
            settings: {
              address: "http.example.org",
              port: 8080,
              user: "alice",
              pass: "secret",
            },
          },
          {
            tag: "socks-proxy",
            protocol: "socks",
            settings: { address: "socks.example.org", port: 1080 },
          },
        ],
      }),
    );
    expect(entries.map((item) => item.protocol)).toEqual(["http", "socks"]);
  });

  it("builds an Android TUN Xray config with a proxy outbound", () => {
    const built = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        settings,
      ),
    );
    expect(built.inbounds[0].protocol).toBe("tun");
    expect(built.inbounds[0].settings.gateway).toContain(
      "fd42:4242:4242::1/64",
    );
    expect(built.outbounds[0].tag).toBe("proxy");
    expect(built.dns.servers).toEqual(["1.1.1.1", "8.8.8.8"]);
    expect(built.dns.queryStrategy).toBe("UseIPv4");
    expect(built.dns.disableCache).toBe(false);
    expect(built.dns.enableParallelQuery).toBe(true);
    expect(
      built.outbounds.some(
        (outbound: { tag?: string; protocol?: string }) =>
          outbound.tag === "dns-out" && outbound.protocol === "dns",
      ),
    ).toBe(true);
    expect(
      built.routing.rules.some(
        (rule: { port?: number; outboundTag?: string }) =>
          rule.port === 53 && rule.outboundTag === "dns-out",
      ),
    ).toBe(true);
    expect(
      built.routing.rules.some((rule: { inboundTag?: string[] }) =>
        rule.inboundTag?.includes("baryo-dns"),
      ),
    ).toBe(false);
    expect(
      built.routing.rules.some(
        (rule: { ip?: string[]; outboundTag?: string }) =>
          rule.ip?.includes("::/0") && rule.outboundTag === "block",
      ),
    ).toBe(true);
    expect(
      built.routing.rules.some(
        (rule: { network?: string; port?: number; ruleTag?: string }) =>
          rule.network === "udp" &&
          rule.port === 443 &&
          rule.ruleTag === "video-tcp-fallback",
      ),
    ).toBe(true);
    expect(built.policy.levels["8"]).toMatchObject({
      handshake: 12,
      connIdle: 300,
    });
    expect(built.policy.system).toMatchObject({
      statsInboundUplink: true,
      statsInboundDownlink: true,
      statsOutboundUplink: true,
      statsOutboundDownlink: true,
    });
    expect(built.stats).toEqual({});
    expect(built.metrics).toEqual({ listen: "127.0.0.1:49227" });
  });

  it("builds local-only SOCKS5 and HTTP proxy endpoints with shared routing", () => {
    const localProxy = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        { ...settings, mode: "proxy", networkProfile: "full" },
      ),
    );
    expect(localProxy.inbounds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: "socks-in",
          listen: "127.0.0.1",
          port: 10808,
          protocol: "socks",
          settings: expect.objectContaining({
            auth: "noauth",
            udp: true,
            userLevel: 8,
          }),
        }),
        expect.objectContaining({
          tag: "http-in",
          listen: "127.0.0.1",
          port: 8080,
          protocol: "http",
          settings: expect.objectContaining({
            allowTransparent: false,
            userLevel: 8,
          }),
        }),
      ]),
    );
    expect(
      localProxy.routing.rules.some(
        (rule: { inboundTag?: string[]; outboundTag?: string }) =>
          rule.inboundTag?.includes("socks-in") &&
          rule.inboundTag?.includes("http-in") &&
          rule.outboundTag === "proxy",
      ),
    ).toBe(true);
  });

  it("exposes proxy endpoints to trusted LAN clients only when explicitly enabled", () => {
    const shared = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        { ...settings, mode: "proxy", shareProxyOnLan: true },
      ),
    );
    expect(shared.inbounds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tag: "socks-in",
          listen: "0.0.0.0",
          port: 10808,
        }),
        expect.objectContaining({
          tag: "http-in",
          listen: "0.0.0.0",
          port: 8080,
        }),
      ]),
    );
    const vpn = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        { ...settings, mode: "vpn", shareProxyOnLan: true },
      ),
    );
    expect(vpn.inbounds[0].protocol).toBe("tun");
    expect(
      vpn.inbounds.some(
        (inbound: { listen?: string }) => inbound.listen === "0.0.0.0",
      ),
    ).toBe(false);
  });

  it("keeps the Android TUN and exposes trusted hotspot proxy listeners together", () => {
    const gateway = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        { ...settings, mode: "vpn", hotspotGatewayEnabled: true },
      ),
    );
    expect(gateway.inbounds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tag: "tun-in", protocol: "tun" }),
        expect.objectContaining({
          tag: "socks-in",
          listen: "0.0.0.0",
          port: 10808,
        }),
        expect.objectContaining({
          tag: "http-in",
          listen: "0.0.0.0",
          port: 8080,
          protocol: "http",
          settings: expect.objectContaining({ allowTransparent: false }),
        }),
      ]),
    );
    expect(
      gateway.routing.rules.some(
        (rule: { inboundTag?: string[]; outboundTag?: string }) =>
          rule.inboundTag?.includes("tun-in") &&
          rule.inboundTag?.includes("socks-in") &&
          rule.inboundTag?.includes("http-in") &&
          rule.outboundTag === "proxy",
      ),
    ).toBe(true);
  });

  it("normalizes Base64 URI-list subscriptions", () => {
    const uri =
      "trojan://test-password@sub.example.net:443?security=tls&sni=sub.example.net#Subscription";
    const parsed = parseSubscriptionPayload(globalThis.btoa(uri));
    expect(parsed.format).toBe("base64-uri-list");
    expect(parsed.profiles).toHaveLength(1);
    expect(parsed.profiles[0].protocol).toBe("trojan");
  });

  it("normalizes supported Clash YAML proxies and skips unsupported entries", () => {
    const parsed = parseSubscriptionPayload(
      "proxies:\n  - name: Clash VLESS\n    type: vless\n    server: clash.example.net\n    port: 443\n    uuid: 11111111-2222-3333-4444-555555555555\n    tls: true\n    servername: clash.example.net\n  - name: Not supported\n    type: unsupported\n    server: ignored.example.net\n    port: 443",
    );
    expect(parsed.format).toBe("clash-yaml");
    expect(parsed.profiles).toHaveLength(1);
    expect(parsed.profiles[0].name).toBe("Clash VLESS");
    expect(parsed.skipped).toBe(1);
  });
  it("writes advanced sniffing, FakeDNS pool and Fragment settings safely", () => {
    const advanced = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          networkProfile: "full",
          enableFakeDns: true,
          fakeDnsPoolSize: 8192,
          sniffingMode: "full",
          sniffingProtocols: ["http", "tls", "quic", "fakedns"],
          fragmentPackets: "tlshello",
          fragmentLength: "100-200",
          fragmentInterval: "10-20",
        },
      ),
    );
    expect(advanced.inbounds[0].sniffing).toMatchObject({
      enabled: true,
      routeOnly: false,
      destOverride: ["http", "tls", "quic", "fakedns"],
    });
    expect(advanced.fakedns[0]).toMatchObject({
      ipPool: "198.18.0.0/15",
      poolSize: 8192,
    });
    expect(
      advanced.outbounds.find(
        (outbound: { tag?: string }) => outbound.tag === "direct",
      ).settings.fragment,
    ).toEqual({ packets: "tlshello", length: "100-200", interval: "10-20" });
    const routeOnly = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        { ...settings, sniffingMode: "route-only", sniffingProtocols: ["tls"] },
      ),
    );
    expect(routeOnly.inbounds[0].sniffing).toMatchObject({
      enabled: true,
      routeOnly: true,
      destOverride: ["tls"],
    });
  });

  it("passes the Kill Switch policy to nativeOptions", () => {
    const protectedOptions = JSON.parse(
      nativeOptions(profile, { ...settings, killSwitch: true }),
    );
    expect(protectedOptions.killSwitch).toBe(true);
  });

  it("passes per-app routing settings to nativeOptions without mixing policies", () => {
    const routed = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        appRoutingMode: "denylist",
        appPackages: ["org.telegram.messenger", "com.google.android.youtube"],
      }),
    );
    expect(routed.appRoutingMode).toBe("denylist");
    expect(routed.appPackages).toEqual([
      "org.telegram.messenger",
      "com.google.android.youtube",
    ]);
  });

  it("coordinates Adaptive Access for restricted or unstable networks", () => {
    const adaptive = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          accessStrategy: "adaptive",
          dnsMode: "custom",
          dnsQueryStrategy: "UseSystem",
          videoTransportMode: "both",
          ipStackMode: "dual",
          mtu: 1500,
        },
      ),
    );
    expect(adaptive.dns.servers[0]).toBe("1.1.1.1");
    // Adaptive may optimize the legacy UseIP default, but must not overwrite
    // an explicit resolver choice shown in Settings.
    expect(adaptive.dns.queryStrategy).toBe("UseSystem");
    expect(adaptive.inbounds[0].settings.mtu).toBe(1400);
    expect(adaptive.inbounds[0].settings.gateway).toEqual([
      "10.8.0.1/24",
      "fd42:4242:4242::1/64",
    ]);
    expect(
      adaptive.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "video-udp-proxy",
      ),
    ).toBe(true);
    const options = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        accessStrategy: "adaptive",
        ipStackMode: "dual",
        mtu: 1500,
      }),
    );
    expect(options.accessStrategy).toBe("adaptive");
    expect(options.ipStackMode).toBe("dual");
    expect(options.mtu).toBe(1400);
    expect(options.autoReconnect).toBe(true);
  });

  it("does not re-enable Auto Reconnect when the user disabled it", () => {
    const options = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        accessStrategy: "adaptive",
        autoReconnect: false,
      }),
    );
    expect(options.autoReconnect).toBe(false);
  });

  it("keeps Safe Video Turbo TCP-first in Auto without removing explicit UDP", () => {
    const turbo = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          videoTurboSafe: true,
          videoTransportMode: "auto",
          enableUdp: true,
          enableDnsCache: false,
          parallelDnsQueries: false,
        },
      ),
    );
    expect(turbo.dns.disableCache).toBe(false);
    expect(turbo.dns.enableParallelQuery).toBe(true);
    expect(
      turbo.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "video-udp-proxy",
      ),
    ).toBe(false);
    expect(
      turbo.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "video-tcp-fallback",
      ),
    ).toBe(true);
  });

  it("keeps Iran Network Assist authoritative and uses the DNS mode shown in its UI", () => {
    const iran = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          iranNetworkAssist: true,
          accessStrategy: "adaptive",
          dnsMode: "doh",
          dohUrl: "https://cloudflare-dns.com/dns-query",
          videoTransportMode: "both",
          ipStackMode: "dual",
          enableMux: true,
          mtu: 1500,
        },
      ),
    );
    expect(iran.dns.servers[0]).toBe("tcp://localhost");
    expect(iran.dns.queryStrategy).toBe("UseSystem");
    expect(iran.inbounds[0].settings.mtu).toBe(1400);
    expect(iran.inbounds[0].settings.gateway).toEqual(["10.8.0.1/24"]);
    expect(iran.outbounds[0].mux).toEqual({ enabled: false });
    expect(
      iran.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "video-tcp-fallback",
      ),
    ).toBe(true);
    const options = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        iranNetworkAssist: true,
        ipStackMode: "dual",
        mtu: 1500,
      }),
    );
    expect(options.ipStackMode).toBe("ipv4");
    expect(options.ipv6).toBe(false);
    expect(options.mtu).toBe(1400);
  });

  it("writes FakeDNS, UDP block, routing strategy and Mux only when enabled", () => {
    const advanced = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          networkProfile: "full",
          domainStrategy: "IPIfNonMatch",
          dnsQueryStrategy: "UseIPv4",
          enableFakeDns: true,
          enableUdp: false,
          enableMux: true,
          muxConcurrency: 12,
        },
      ),
    );
    expect(advanced.dns.servers[0]).toBe("fakedns");
    expect(advanced.dns.queryStrategy).toBe("UseIPv4");
    expect(advanced.fakedns).toBeDefined();
    expect(advanced.outbounds[0].mux).toEqual({
      enabled: true,
      concurrency: 12,
    });
    expect(advanced.routing.domainStrategy).toBe("IPIfNonMatch");
    expect(
      advanced.routing.rules.some(
        (rule: { ruleTag?: string }) =>
          rule.ruleTag === "fakedns-proxy-restore",
      ),
    ).toBe(true);
    expect(
      advanced.routing.rules.some(
        (rule: { outboundTag?: string }) => rule.outboundTag === "dns-out",
      ),
    ).toBe(true);
    expect(
      advanced.routing.rules.some(
        (rule: { outboundTag?: string; network?: string }) =>
          rule.outboundTag === "block" && rule.network === "udp",
      ),
    ).toBe(true);
    expect(
      advanced.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "video-tcp-fallback",
      ),
    ).toBe(true);
    const playTcp = advanced.routing.rules.find(
      (rule: { ruleTag?: string }) => rule.ruleTag === "play-store-tcp-proxy",
    ) as {
      domain?: string[];
      network?: string;
      port?: number;
      outboundTag?: string;
    };
    const playUdp = advanced.routing.rules.find(
      (rule: { ruleTag?: string }) =>
        rule.ruleTag === "play-store-udp-fallback",
    ) as {
      domain?: string[];
      network?: string;
      port?: number;
      outboundTag?: string;
    };
    expect(playTcp).toMatchObject({
      network: "tcp",
      port: 443,
      outboundTag: "proxy",
    });
    expect(playTcp.domain).toContain("domain:play.googleapis.com");
    expect(playTcp.domain).toContain("domain:play-lh.googleusercontent.com");
    expect(playUdp).toMatchObject({
      network: "udp",
      port: 443,
      outboundTag: "block",
    });
    const videoFallback = advanced.routing.rules.find(
      (rule: { ruleTag?: string }) => rule.ruleTag === "video-tcp-fallback",
    ) as {
      domain?: string[];
      network?: string;
      port?: number;
      outboundTag?: string;
    };
    expect(videoFallback).toMatchObject({
      network: "udp",
      port: 443,
      outboundTag: "block",
    });
    expect(videoFallback.domain).toContain("domain:youtube.com");
    expect(videoFallback.domain).toContain("domain:instagram.com");
    const directQuic = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          autoOptimize: false,
          networkProfile: "full",
          quicMode: "auto",
        },
      ),
    );
    expect(
      directQuic.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "video-tcp-fallback",
      ),
    ).toBe(true);
    const bothVideo = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          videoTransportMode: "both",
          enableUdp: true,
          networkProfile: "full",
        },
      ),
    );
    expect(
      bothVideo.routing.rules.some(
        (rule: { ruleTag?: string; network?: string }) =>
          rule.ruleTag === "video-udp-proxy" && rule.network === "udp",
      ),
    ).toBe(true);
    expect(
      bothVideo.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "video-tcp-fallback",
      ),
    ).toBe(false);
    const ipv4Only = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        { ...settings, ipStackMode: "ipv4", ipv6: false },
      ),
    );
    expect(ipv4Only.inbounds[0].settings.gateway).toEqual(["10.8.0.1/24"]);
    expect(
      ipv4Only.routing.rules.some(
        (rule: { ruleTag?: string; ip?: string[] }) =>
          rule.ruleTag === "ipv4-leak-protection" &&
          rule.ip?.includes("0.0.0.0/0"),
      ),
    ).toBe(false);
    const flexible = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          strictLeakProtection: false,
          dnsQueryStrategy: "UseSystem",
          enableDnsCache: false,
          parallelDnsQueries: false,
          enableSniffing: false,
          bypassPrivateNetworks: true,
          connectionIdleSeconds: 600,
        },
      ),
    );
    expect(flexible.dns.queryStrategy).toBe("UseSystem");
    expect(flexible.dns).toMatchObject({
      disableCache: true,
      serveStale: false,
      enableParallelQuery: false,
    });
    expect(flexible.inbounds[0].sniffing).toBeUndefined();
    const privateRule = flexible.routing.rules.find(
      (rule: { ruleTag?: string }) => rule.ruleTag === "private-network-direct",
    ) as { outboundTag?: string; ip?: string[] };
    expect(privateRule).toMatchObject({ outboundTag: "direct" });
    expect(privateRule.ip).toContain("192.168.0.0/16");
    expect(privateRule.ip).not.toContain("geoip:private");
    expect(flexible.policy.levels["8"].connIdle).toBe(600);
  });

  it("keeps Android bypass disabled in strict leak protection mode", () => {
    const options = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        strictLeakProtection: true,
        allowBypass: true,
      }),
    );
    expect(options.strictLeakProtection).toBe(true);
    expect(options.allowBypass).toBe(false);
  });

  it("emits Android bypass when the user explicitly disables strict leak protection", () => {
    const options = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        strictLeakProtection: false,
        allowBypass: true,
        killSwitch: false,
      }),
    );
    expect(options.strictLeakProtection).toBe(false);
    expect(options.allowBypass).toBe(true);
  });

  it("keeps app routing modes and suppresses Android bypass under Kill Switch", () => {
    const denylist = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        appRoutingMode: "denylist",
        appPackages: ["com.instagram.android", "com.google.android.youtube"],
        strictLeakProtection: false,
        allowBypass: true,
        killSwitch: true,
      }),
    );
    expect(denylist.appRoutingMode).toBe("denylist");
    expect(denylist.appPackages).toEqual([
      "com.instagram.android",
      "com.google.android.youtube",
    ]);
    expect(denylist.allowBypass).toBe(false);

    const allowlist = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        appRoutingMode: "allowlist",
        appPackages: ["com.instagram.android"],
      }),
    );
    expect(allowlist.appRoutingMode).toBe("allowlist");
    expect(allowlist.appPackages).toEqual(["com.instagram.android"]);
  });

  it("emits explicit Auto TUN native options and can disable FakeDNS restore", () => {
    const options = JSON.parse(
      nativeOptions(profile, {
        ...settings,
        autoTunEnabled: true,
        fakeDnsAutoRestore: false,
      }),
    );
    expect(options.autoTunEnabled).toBe(true);
    expect(options.fakeDnsAutoRestore).toBe(false);
    const config = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        { ...settings, enableFakeDns: true, fakeDnsAutoRestore: false },
      ),
    );
    expect(
      config.routing.rules.some(
        (rule: { ruleTag?: string }) =>
          rule.ruleTag === "fakedns-proxy-restore",
      ),
    ).toBe(false);
  });
});

describe("Session traffic integrity", () => {
  it("starts with no live traffic and no stale session state", () => {
    expect(EMPTY_STATUS.downloadBytes).toBe(0);
    expect(EMPTY_STATUS.uploadBytes).toBe(0);
    expect(EMPTY_STATUS.trafficSessionId).toBe("");
  });
});

describe("Selected profile persistence", () => {
  it("restores a valid saved subscription profile before considering a default fallback", () => {
    const saved = {
      ...profile,
      id: "saved-subscription-profile",
      sourceId: "subscription-1",
      isDefault: false,
    };
    const fallback = { ...profile, id: "default-profile", isDefault: true };
    expect(resolveSelectedProfileId([fallback, saved], saved.id)).toBe(
      saved.id,
    );
    expect(resolveSelectedProfileId([fallback], saved.id)).toBe(fallback.id);
    expect(resolveSelectedProfileId([], saved.id)).toBeNull();
  });

  it("keeps the selected Subscription endpoint after refresh even if its profile record is replaced", () => {
    const manual = { ...profile, id: "manual-default", isDefault: true };
    const previousSubscription = {
      ...profile,
      id: "subscription-old",
      sourceId: "subscription-1",
      isDefault: false,
    };
    const replacement = { ...previousSubscription, id: "subscription-new" };
    expect(
      resolveSubscriptionRefreshSelection(
        [manual, replacement],
        previousSubscription,
        "subscription-1",
      ),
    ).toBe(replacement.id);
    const changedPayload = {
      ...replacement,
      id: "subscription-first",
      host: "new.example.com",
    };
    expect(
      resolveSubscriptionRefreshSelection(
        [manual, changedPayload],
        previousSubscription,
        "subscription-1",
      ),
    ).toBe(changedPayload.id);
    expect(
      resolveSubscriptionRefreshSelection(
        [manual, replacement],
        manual,
        "subscription-1",
      ),
    ).toBe(manual.id);
  });

  it("does not leave the Subscription tab during Ping or a result Modal when a Manual profile is selected", () => {
    const manual = { ...profile, id: "manual-selected", isDefault: true };
    expect(
      resolveActiveTabKey(
        ["manual", "subscription-1"],
        "subscription-1",
        manual,
      ),
    ).toBe("subscription-1");
    expect(resolveActiveTabKey(["manual"], "subscription-1", manual)).toBe(
      "manual",
    );
  });
});

describe("Startup destination", () => {
  it("maps a persisted tab choice to its safe app route", () => {
    expect(startupDestinationPath("home")).toBe("/");
    expect(startupDestinationPath("servers")).toBe("/servers");
    expect(startupDestinationPath("settings")).toBe("/settings");
  });

  it("keeps Proxy as the startup destination only when Proxy mode is active", () => {
    expect(effectiveStartupDestination("proxy", "vpn")).toBe("home");
    expect(startupDestinationPath("proxy", "vpn")).toBe("/");
    expect(effectiveStartupDestination("proxy", "proxy")).toBe("proxy");
    expect(startupDestinationPath("proxy", "proxy")).toBe("/proxy");
  });
});

describe("Protocol compatibility matrix", () => {
  it("round-trips VMess REALITY metadata through the standard share format", () => {
    const source = parseConfigInput(
      "vmess://" +
        btoa(
          JSON.stringify({
            v: "2",
            ps: "Reality VMess",
            add: "edge.example.com",
            port: "443",
            id: "11111111-1111-1111-1111-111111111111",
            aid: "0",
            scy: "auto",
            net: "tcp",
            tls: "reality",
            sni: "www.example.com",
            fp: "chrome",
            pbk: "public-key",
            sid: "abcd",
            spx: "/",
          }),
        ),
    )[0];
    const share = buildStandardShareUri(
      { ...profile, name: "Reality VMess", protocol: "vmess" },
      source.outbound as Record<string, unknown>,
    );
    expect(share).toMatch(/^vmess:\/\//);
    expect(parseConfigInput(share!)[0].protocol).toBe("vmess");
  });
});

describe("DNS, IPv6 and TLS security controls", () => {
  it("adds the community DNS pool only when explicitly selected", () => {
    const standard = JSON.parse(
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: { vnext: [] } },
        settings,
      ),
    );
    const community = JSON.parse(
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          dnsMode: "custom",
          dnsResolverPool: "community",
          dnsServer: COMMUNITY_DNS_POOL[0],
          backupDnsServer: COMMUNITY_DNS_POOL[1],
        },
      ),
    );
    expect(standard.dns.servers).not.toContain(COMMUNITY_DNS_POOL[2]);
    expect(community.dns.servers).toContain(COMMUNITY_DNS_POOL[2]);
    expect(
      community.dns.servers.filter((value: string) =>
        COMMUNITY_DNS_POOL.includes(value as (typeof COMMUNITY_DNS_POOL)[number]),
      ),
    ).toHaveLength(4);
    const customPool = JSON.parse(
      buildXrayConfig(
        profile,
        { protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          dnsMode: "custom",
          dnsResolverPool: "community",
          communityDnsServers: ["9.9.9.9", "1.1.1.1"],
          dnsServer: "9.9.9.9",
          backupDnsServer: "1.1.1.1",
        },
      ),
    );
    expect(customPool.dns.servers).toContain("9.9.9.9");
    expect(customPool.dns.servers).not.toContain(COMMUNITY_DNS_POOL[2]);
  });

  it("routes DoH and explicitly blocks IPv6 leaks when configured", () => {
    const secure = JSON.parse(
      buildXrayConfig(
        profile,
        {
          tag: "proxy",
          protocol: "vless",
          streamSettings: {
            security: "tls",
            tlsSettings: {
              serverName: "edge.example.com",
              allowInsecure: true,
            },
          },
        },
        {
          ...settings,
          dnsMode: "doh",
          dohUrl: "https://cloudflare-dns.com/dns-query",
          blockIpv6Leaks: true,
          validateCertificates: true,
          tlsMinVersion: "1.3",
        },
      ),
    );
    expect(secure.dns.servers[0]).toBe("https://cloudflare-dns.com/dns-query");
    expect(
      secure.routing.rules.some(
        (rule: { ruleTag?: string }) => rule.ruleTag === "ipv6-leak-protection",
      ),
    ).toBe(true);
    expect(secure.outbounds[0].streamSettings.tlsSettings).toMatchObject({
      verifyPeerCertByName: "edge.example.com",
      minVersion: "1.3",
    });
    expect(secure.outbounds[0].streamSettings.tlsSettings).not.toHaveProperty(
      "allowInsecure",
    );
    const safe = JSON.parse(
      buildXrayConfig(
        profile,
        {
          tag: "proxy",
          protocol: "vless",
          streamSettings: {
            security: "tls",
            tlsSettings: { serverName: "edge.example.com" },
          },
        },
        { ...settings, validateCertificates: true },
      ),
    );
    expect(safe.outbounds[0].streamSettings.tlsSettings).not.toHaveProperty(
      "allowInsecure",
    );
  });

  it("uses a TLS resolver for DoT mode", () => {
    const secure = JSON.parse(
      buildXrayConfig(
        profile,
        { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
        {
          ...settings,
          dnsMode: "dot",
          dotHost: "dns.example.com",
          dotPort: 853,
        },
      ),
    );
    expect(secure.dns.servers[0]).toBe("tls://dns.example.com:853");
  });
});
it("enables Web Turbo without implicit Mux or changing the TCP-first video policy", () => {
  const web = JSON.parse(
    buildXrayConfig(
      profile,
      { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
      {
        ...settings,
        webTurboMode: "maximum",
        enableMux: false,
        enableDnsCache: false,
        parallelDnsQueries: false,
        videoTransportMode: "auto",
      },
    ),
  );
  expect(web.dns.disableCache).toBe(false);
  expect(web.dns.enableParallelQuery).toBe(true);
  expect(web.outbounds[0].mux).toEqual({ enabled: false });
  expect(
    web.routing.rules.some(
      (rule: { ruleTag?: string }) => rule.ruleTag === "video-udp-proxy",
    ),
  ).toBe(false);
  expect(
    web.routing.rules.some(
      (rule: { ruleTag?: string }) => rule.ruleTag === "video-tcp-fallback",
    ),
  ).toBe(true);
});

it("preserves explicit Mux while Web Turbo is enabled", () => {
  const web = JSON.parse(
    buildXrayConfig(
      profile,
      { tag: "proxy", protocol: "vless", settings: { vnext: [] } },
      { ...settings, webTurboMode: "maximum", enableMux: true },
    ),
  );
  expect(web.outbounds[0].mux).toEqual({ enabled: true, concurrency: 16 });
});

describe("Outline dynamic access keys", () => {
  it("parses legacy dynamic JSON and retains its encrypted refresh source", () => {
    const [outline] = parseOutlineConfig(
      JSON.stringify({
        server: "outline.example.net",
        server_port: 15443,
        method: "chacha20-ietf-poly1305",
        password: "long-outline-secret",
      }),
      "ssconf://keys.example.net/users/a1b2.json?token=hidden#Office%20Key",
    );
    expect(outline).toMatchObject({
      protocol: "shadowsocks",
      name: "Office Key",
      host: "outline.example.net",
      port: 15443,
      outbound: {
        protocol: "shadowsocks",
        settings: {
          servers: [
            {
              method: "chacha20-ietf-poly1305",
              password: "long-outline-secret",
            },
          ],
        },
      },
    });
    expect(outlineSourceFromOutbound(outline.outbound)).toBe(
      "ssconf://keys.example.net/users/a1b2.json?token=hidden#Office%20Key",
    );
  });

  it("parses the official YAML tcpudp Shadowsocks format when both paths match", () => {
    const [outline] = parseOutlineConfig(`transport:
  $type: tcpudp
  tcp:
    $type: shadowsocks
    endpoint: outline.example.net:8388
    cipher: chacha20-ietf-poly1305
    secret: outline-secret
  udp:
    $type: shadowsocks
    endpoint: outline.example.net:8388
    cipher: chacha20-ietf-poly1305
    secret: outline-secret
`);
    expect(outline).toMatchObject({
      protocol: "shadowsocks",
      host: "outline.example.net",
      port: 8388,
      outbound: {
        settings: {
          servers: [
            {
              address: "outline.example.net",
              port: 8388,
              method: "chacha20-ietf-poly1305",
              password: "outline-secret",
            },
          ],
        },
      },
    });
  });

  it("parses newer iptable and first-supported dynamic Outline formats", () => {
    const [outline] = parseOutlineConfig(`transport:
  $type: tcpudp
  tcp:
    $type: iptable
    fallback:
      $type: shadowsocks
      endpoint: dynamic.example.net:443
      cipher: chacha20-ietf-poly1305
      secret: outline-secret
      prefix: POST
  udp:
    $type: first-supported
    options:
      - $type: iptable
        fallback:
          $type: shadowsocks
          endpoint: dynamic.example.net:443
          cipher: chacha20-ietf-poly1305
          secret: outline-secret
          prefix: POST
      - $type: shadowsocks
        endpoint: dynamic.example.net:443
        cipher: chacha20-ietf-poly1305
        secret: outline-secret
`);
    expect(outline).toMatchObject({
      protocol: "shadowsocks",
      host: "dynamic.example.net",
      port: 443,
      outbound: {
        settings: {
          servers: [
            {
              address: "dynamic.example.net",
              port: 443,
              method: "chacha20-ietf-poly1305",
              password: "outline-secret",
              tcpPrefix: "POST",
              udpPrefix: "POST",
            },
          ],
        },
      },
    });
  });

  it("decodes percent-encoded Outline prefixes from dynamic YAML", () => {
    const [outline] = parseOutlineConfig(`transport:
  $type: tcpudp
  tcp:
    $type: shadowsocks
    endpoint: dynamic.example.net:443
    cipher: chacha20-ietf-poly1305
    secret: outline-secret
    prefix: POST%20token
  udp:
    $type: shadowsocks
    endpoint: dynamic.example.net:443
    cipher: chacha20-ietf-poly1305
    secret: outline-secret
    prefix: POST%20token
`);
    const server = (
      outline.outbound.settings as { servers: Array<Record<string, unknown>> }
    ).servers[0];
    expect(server.tcpPrefix).toBe("POST token");
    expect(server.udpPrefix).toBe("POST token");
  });

  it("keeps the dynamic key URL out of the generated Xray runtime config", () => {
    const [outline] = parseOutlineConfig(
      JSON.stringify({
        server: "outline.example.net",
        server_port: 8388,
        method: "chacha20-ietf-poly1305",
        password: "outline-secret",
      }),
      "ssconf://keys.example.net/private/token.json",
    );
    const runtime = JSON.parse(
      buildXrayConfig(
        {
          ...outline,
          id: "outline-test",
          createdAt: 1,
          updatedAt: 1,
          isDefault: false,
        },
        outline.outbound,
        settings,
      ),
    );
    expect(runtime.outbounds[0]).not.toHaveProperty(
      "__baryoOutlineSsconfSource",
    );
    expect(JSON.stringify(runtime)).not.toContain("keys.example.net");
  });

  it("shares the original dynamic access key instead of freezing its current server", () => {
    const source = "ssconf://keys.example.net/path/key.json?token=abc#Outline";
    const [outline] = parseOutlineConfig(
      JSON.stringify({
        server: "outline.example.net",
        server_port: 8388,
        method: "chacha20-ietf-poly1305",
        password: "outline-secret",
      }),
      source,
    );
    expect(buildStandardShareUri(profile, outline.outbound)).toBe(source);
  });

  it("supports Outline prefix salts for static links and dynamic TCP/UDP keys", () => {
    const [staticOutline] = parseConfigInput(
      "ss://YWVzLTI1Ni1nY206c2VjcmV0@outline.example.net:443/?outline=1&prefix=POST%20",
    );
    expect(
      (
        staticOutline.outbound.settings as {
          servers: Record<string, unknown>[];
        }
      ).servers[0].tcpPrefix,
    ).toBe("POST ");
    const staticShare = buildStandardShareUri(
      { ...profile, name: "Outline static", protocol: "shadowsocks" },
      staticOutline.outbound,
    );
    expect(staticShare).toContain("prefix=POST+");
    const [roundTrippedStatic] = parseConfigInput(staticShare || "");
    expect(
      (
        roundTrippedStatic.outbound.settings as {
          servers: Record<string, unknown>[];
        }
      ).servers[0].tcpPrefix,
    ).toBe("POST ");

    const [legacyDynamic] = parseOutlineConfig(
      JSON.stringify({
        server: "outline.example.net",
        server_port: 443,
        method: "chacha20-ietf-poly1305",
        password: "secret",
        prefix: "POST ",
      }),
    );
    expect(
      (
        legacyDynamic.outbound.settings as {
          servers: Record<string, unknown>[];
        }
      ).servers[0].tcpPrefix,
    ).toBe("POST ");

    const [dynamic] = parseOutlineConfig(String.raw`transport:
  $type: tcpudp
  tcp:
    $type: shadowsocks
    endpoint: outline.example.net:443
    cipher: chacha20-ietf-poly1305
    secret: secret
    prefix: "\u0013\u0003\u0003?"
  udp:
    $type: shadowsocks
    endpoint: outline.example.net:443
    cipher: chacha20-ietf-poly1305
    secret: secret
    prefix: "\u0005\u00DC_\u00E0\u0001 "
`);
    const server = (
      dynamic.outbound.settings as {
        servers: Record<string, unknown>[];
      }
    ).servers[0];
    expect(
      Array.from(server.tcpPrefix as string, (character) =>
        character.codePointAt(0),
      ),
    ).toEqual([0x13, 0x03, 0x03, 0x3f]);
    expect(
      Array.from(server.udpPrefix as string, (character) =>
        character.codePointAt(0),
      ),
    ).toEqual([0x05, 0xdc, 0x5f, 0xe0, 0x01, 0x20]);

    const runtime = JSON.parse(
      buildXrayConfig(
        {
          ...profile,
          protocol: "shadowsocks",
          host: dynamic.host,
          port: dynamic.port,
        },
        dynamic.outbound,
        settings,
      ),
    ) as {
      outbounds: {
        tag: string;
        settings?: { servers?: Record<string, unknown>[] };
      }[];
    };
    expect(
      runtime.outbounds.find((outbound) => outbound.tag === "proxy")?.settings
        ?.servers?.[0],
    ).toMatchObject({
      tcpPrefix: "\u0013\u0003\u0003?",
      udpPrefix: "\u0005\u00dc_\u00e0\u0001 ",
    });

    const ssconfRuntime = JSON.parse(
      buildXrayConfig(
        {
          ...profile,
          protocol: "shadowsocks",
          host: dynamic.host,
          port: dynamic.port,
        },
        {
          ...dynamic.outbound,
          __baryoOutlineSsconfSource: "ssconf://keys.example.net/path/key.yaml",
        },
        { ...settings, webTurboMode: "balanced" },
      ),
    ) as { outbounds: { tag: string; mux?: { enabled?: boolean } }[] };
    expect(
      ssconfRuntime.outbounds.find((outbound) => outbound.tag === "proxy")?.mux,
    ).toEqual({ enabled: false });
  });

  it("rejects malformed prefixes while keeping unsupported Outline transports explicit", () => {
    expect(() =>
      parseOutlineConfig(
        JSON.stringify({
          server: "outline.example.net",
          server_port: 443,
          method: "chacha20-ietf-poly1305",
          password: "secret",
          prefix: { type: "http", value: "POST " },
        }),
      ),
    ).toThrow(/prefix must be a .*string/i);
    expect(() =>
      parseOutlineConfig(
        JSON.stringify({
          server: "outline.example.net",
          server_port: 443,
          method: "chacha20-ietf-poly1305",
          password: "secret",
          prefix: "12345678901234567",
        }),
      ),
    ).toThrow(/16 bytes/i);
    expect(() =>
      parseOutlineConfig(
        JSON.stringify({
          server: "outline.example.net",
          server_port: 443,
          method: "aes-128-gcm",
          password: "secret",
          prefix: "123456789",
        }),
      ),
    ).toThrow(/random salt bytes/i);
    expect(() =>
      parseOutlineConfig(
        JSON.stringify({
          server: "outline.example.net",
          server_port: 443,
          method: "2022-blake3-aes-128-gcm",
          password: "secret",
          prefix: "POST",
        }),
      ),
    ).toThrow(/not supported with Shadowsocks 2022/i);
    expect(() =>
      parseOutlineConfig(`transport:
  $type: tcpudp
  tcp:
    $type: shadowsocks
    endpoint:
      $type: websocket
      url: wss://edge.example.net/tcp
    cipher: chacha20-ietf-poly1305
    secret: secret
`),
    ).toThrow(/WebSocket|composed/i);
    expect(() =>
      parseOutlineConfig(`transport:
  $type: tcpudp
  tcp:
    $type: shadowsocks
    endpoint: tcp.example.net:443
    cipher: chacha20-ietf-poly1305
    secret: secret
  udp:
    $type: shadowsocks
    endpoint: udp.example.net:443
    cipher: chacha20-ietf-poly1305
    secret: secret
`),
    ).toThrow(/different TCP and UDP/i);
  });

  it("loads ssconf over HTTPS, preserves the query, strips the UI fragment and refreshes", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return {
        ok: true,
        status: 200,
        url,
        headers: { get: () => "150" },
        text: async () =>
          JSON.stringify({
            server: "dynamic.example.net",
            server_port: 1443,
            method: "aes-256-gcm",
            password: "fresh-secret",
          }),
      } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const source =
        "ssconf://keys.example.net/path/key.json?token=abc#My%20Key";
      const profiles = await fetchOutlineAccessKey(source);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://keys.example.net/path/key.json?token=abc",
        expect.objectContaining({ method: "GET", redirect: "follow" }),
      );
      expect(profiles[0]).toMatchObject({
        name: "My Key",
        host: "dynamic.example.net",
        port: 1443,
      });
      const parsed = await parseImportPayload(source);
      expect(parsed.importedCount).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects non-HTTPS redirects and dynamic configs over the size limit", async () => {
    const fetchMock = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          url: "http://keys.example.net/key.json",
          headers: { get: () => "10" },
          text: async () => "{}",
        }) as unknown as Response,
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(
        fetchOutlineAccessKey("ssconf://keys.example.net/key.json"),
      ).rejects.toThrow(/redirect was not HTTPS/i);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(() => parseOutlineConfig("x".repeat(2 * 1024 * 1024 + 1))).toThrow(
      /2 MB/i,
    );
  });
});
