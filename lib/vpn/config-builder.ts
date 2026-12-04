import { applyGhostOverlay, GHOST_STUN_PORTS } from "./privacy";
import { applyTransportSafety } from "./transport-safety";
import type { ServerProfile, VpnSettings } from "./types";

/** Community resolver candidates. They may help on some networks, but cannot
 * guarantee access to Gemini, Aether, or any other AI service. */
export const COMMUNITY_DNS_POOL = [
  "111.88.96.50",
  "111.88.96.51",
  "111.88.96.54",
  "111.88.96.55",
  "111.88.96.56",
  "111.88.96.57",
  "87.228.47.200",
  "87.228.47.201",
  "193.233.112.67",
  "193.233.112.68",
  "193.233.112.88",
  "45.155.204.190",
  "37.230.192.51",
  "46.8.158.6",
] as const;

function xrayDnsEndpoint(value: string) {
  const normalized = value.trim();
  if (/^[a-z]+:\/\//i.test(normalized)) return normalized;
  if (normalized.startsWith("[")) return `tcp://${normalized}`;
  return normalized.includes(":")
    ? `tcp://[${normalized}]`
    : `tcp://${normalized}`;
}

function plainDnsAddress(value: string) {
  return value.trim();
}

function normalizeDohUrl(value: string, fallback: string) {
  const normalized = value.trim();
  if (!normalized) return fallback;
  return /^https:\/\//i.test(normalized)
    ? normalized
    : `https://${normalized.replace(/^\/\//, "")}`;
}

function dnsServerEntry(address: string, timeoutMs = 2500) {
  // Keep the historical string form for the default path. Xray applies its
  // normal resolver timeout there, and older runtimes/tests depend on this
  // exact shape. A non-default user choice opts into explicit timeout data.
  return timeoutMs === 2500
    ? address
    : { address, timeoutMs, skipFallback: false };
}

export function buildXrayConfig(
  profile: ServerProfile,
  secureOutbound: Record<string, unknown>,
  requestedSettings: VpnSettings,
  gatewayAuth?: { username: string; password: string } | null,
): string {
  // Ghost Mode is an overlay: the runtime sees the hardened settings while the
  // user's saved preferences stay untouched.
  const ghost = requestedSettings.ghostMode === true;
  const ghostSettings = applyGhostOverlay(requestedSettings);
  const settings = applyTransportSafety(
    profile,
    secureOutbound,
    ghostSettings,
  ).settings;
  const protocol = String(secureOutbound.protocol || "").toLowerCase();
  const outlineSource = secureOutbound.__baryoOutlineSsconfSource;
  const firstServer = (
    secureOutbound.settings as
      | { servers?: Array<Record<string, unknown>> }
      | undefined
  )?.servers?.[0];
  const outlineShadowsocks =
    protocol === "shadowsocks" &&
    (typeof outlineSource === "string" ||
      typeof firstServer?.tcpPrefix === "string" ||
      typeof firstServer?.udpPrefix === "string");
  if (
    ![
      "vless",
      "vmess",
      "trojan",
      "hysteria",
      "shadowsocks",
      "socks",
      "http",
    ].includes(protocol)
  ) {
    throw new Error(
      `This profile uses unsupported protocol data (${protocol || "unknown"}). Import a standard VLESS, VMess, Trojan, Hysteria2, Shadowsocks or Xray JSON configuration before Start.`,
    );
  }
  if (protocol === "hysteria") {
    const hysteriaSettings = secureOutbound.settings as
      | { version?: unknown; address?: unknown; port?: unknown }
      | undefined;
    if (
      Number(hysteriaSettings?.version) !== 2 ||
      !String(hysteriaSettings?.address || "")
    )
      throw new Error(
        "This Hysteria2 profile is incomplete. Re-import the complete hysteria2:// link.",
      );
  }
  if (
    !profile.host.trim() ||
    !Number.isInteger(profile.port) ||
    profile.port < 1 ||
    profile.port > 65535
  ) {
    throw new Error(
      "This profile has an invalid server address or port. Re-import a complete configuration before Start.",
    );
  }
  const secureStream =
    secureOutbound.streamSettings &&
    typeof secureOutbound.streamSettings === "object"
      ? (secureOutbound.streamSettings as Record<string, unknown>)
      : undefined;
  const strictLeakProtection = settings.strictLeakProtection ?? true;
  const tlsSettings =
    secureStream?.security === "tls" &&
    secureStream.tlsSettings &&
    typeof secureStream.tlsSettings === "object"
      ? (() => {
          const source = secureStream.tlsSettings as Record<string, unknown>;
          const allowInsecure =
            source.allowInsecure === true || !settings.validateCertificates;
          const pinnedPeerCertSha256 =
            typeof source.pinnedPeerCertSha256 === "string" &&
            source.pinnedPeerCertSha256.trim()
              ? source.pinnedPeerCertSha256.trim()
              : undefined;
          const explicitVerificationName =
            typeof source.verifyPeerCertByName === "string" &&
            source.verifyPeerCertByName.trim()
              ? source.verifyPeerCertByName.trim()
              : undefined;
          // Xray removed allowInsecure from the runtime schema. Preserve the
          // imported flag in local profile metadata, but never emit it to the
          // engine. Prefer an explicit pin/name; for legacy insecure profiles,
          // use the TLS SNI as the secure compatibility migration target.
          const migratedVerificationName =
            explicitVerificationName ||
            (allowInsecure && typeof source.serverName === "string"
              ? source.serverName.trim() || undefined
              : undefined);
          const runtimeTls = { ...source };
          delete runtimeTls.allowInsecure;
          return {
            ...runtimeTls,
            ...(pinnedPeerCertSha256 ? { pinnedPeerCertSha256 } : {}),
            ...(migratedVerificationName
              ? { verifyPeerCertByName: migratedVerificationName }
              : {}),
            minVersion: settings.tlsMinVersion,
          };
        })()
      : undefined;
  const hotspotGatewayEnabled =
    settings.mode === "vpn" && settings.hotspotGatewayEnabled === true;
  const gatewayAuthRequested =
    settings.hotspotGatewayEnabled === true &&
    settings.hotspotGatewayAuthEnabled === true;
  const gatewaySocksPort = settings.hotspotGatewaySocksPort ?? 10808;
  const gatewayHttpPort = settings.hotspotGatewayHttpPort ?? 8080;
  if (settings.hotspotGatewayEnabled === true) {
    if (
      !Number.isInteger(gatewaySocksPort) ||
      gatewaySocksPort < 1024 ||
      gatewaySocksPort > 65535 ||
      !Number.isInteger(gatewayHttpPort) ||
      gatewayHttpPort < 1024 ||
      gatewayHttpPort > 65535
    )
      throw new Error("Hotspot Gateway ports must be whole numbers from 1024 to 65535.");
    if (gatewaySocksPort === gatewayHttpPort)
      throw new Error("SOCKS5 and HTTP Gateway ports must be different.");
  }
  if (
    gatewayAuthRequested &&
    (!gatewayAuth?.username.trim() || !gatewayAuth.password)
  )
    throw new Error("Hotspot Gateway authentication is enabled, but its credentials are missing.");
  const gatewayAccount = gatewayAuthRequested
    ? [{ user: gatewayAuth!.username.trim(), pass: gatewayAuth!.password }]
    : null;
  const inboundTag = settings.mode === "vpn" ? "tun-in" : "socks-in";
  const inboundTags =
    settings.mode === "vpn"
      ? hotspotGatewayEnabled
        ? [inboundTag, "socks-in", "http-in"]
        : [inboundTag]
      : ["socks-in", "http-in"];
  const gatewayUdpEnabled =
    hotspotGatewayEnabled &&
    (settings.hotspotGatewayUdpEnabled ?? settings.enableUdp) === true;
  const udpEnabledInboundTags = [
    ...(settings.enableUdp ? [inboundTag] : []),
    ...(gatewayUdpEnabled ? ["socks-in"] : []),
  ];
  const udpBlockedInboundTags = [
    ...(!settings.enableUdp ? [inboundTag] : []),
    ...(hotspotGatewayEnabled && !gatewayUdpEnabled ? ["socks-in"] : []),
  ];
  const proxyListenHost =
    settings.shareProxyOnLan || hotspotGatewayEnabled ? "0.0.0.0" : "127.0.0.1";
  const iranAssist = settings.iranNetworkAssist === true;
  const compatibilityMode = settings.networkProfile === "compatibility";
  // Adaptive Access Engine is a coordinated, conservative profile for
  // restricted/unstable networks. It does not alter the server or bypass
  // Android policy; it only prefers transports that fail fast and recover.
  const adaptiveAccess = (settings.accessStrategy ?? "adaptive") === "adaptive";
  const ipStack = iranAssist
    ? "ipv4"
    : (settings.ipStackMode ?? (settings.ipv6 ? "auto" : "ipv4"));
  const useIpv4 = ipStack !== "ipv6";
  // Adaptive mode may choose conservative defaults, but it must not override
  // an explicit IPv6/dual-stack choice made by the user.
  const adaptiveIpv4Only = adaptiveAccess && ipStack === "auto";
  const useIpv6 =
    !adaptiveIpv4Only &&
    (ipStack === "ipv6" ||
      ipStack === "dual" ||
      (ipStack === "auto" && settings.ipv6));
  // Auto is deliberately TCP-first. QUIC/HTTP3 is opt-in because a UDP/443
  // path that half-works is a common cause of slow YouTube and Play Store loads.
  const videoTurboSafe = settings.videoTurboSafe === true;
  const requestedVideoTransport = iranAssist
    ? "tcp"
    : (settings.videoTransportMode ??
      (settings.quicMode === "force-tcp" ? "tcp" : "auto"));
  // Adaptive mode only forces TCP for the implicit Auto choice. Explicit UDP
  // or Both is a user decision and must remain effective.
  // Auto must remain TCP-first: some mobile networks accept QUIC briefly and
  // then black-hole Instagram CDN segments, which looks like a video freeze
  // even while the VPN and speed test remain healthy. QUIC is still available
  // when the user explicitly selects UDP or TCP + UDP.
  const videoTransport =
    adaptiveAccess && requestedVideoTransport === "auto"
      ? "tcp"
      : requestedVideoTransport;
  const videoUsesUdp = videoTransport === "udp" || videoTransport === "both";
  const videoUsesTcpFallback =
    videoTransport === "tcp" || videoTransport === "auto";
  // Old serialized settings have no Web Turbo field; keep their behavior exact.
  // New installations receive Balanced through DEFAULT_SETTINGS.
  const webTurboMode = settings.webTurboMode ?? "off";
  const webTurboEnabled = webTurboMode !== "off";
  const autoOptimize =
    (settings.autoTuneNetwork ?? true) &&
    (settings.autoTunEnabled ?? settings.autoOptimize);
  const transportNetwork = String(
    secureStream?.method || secureStream?.network || "tcp",
  ).toLowerCase();
  const optimizedMtu = iranAssist
    ? 1400
    : adaptiveAccess && autoOptimize
      ? 1400
      : autoOptimize
        ? compatibilityMode
          ? 1400
          : Math.min(settings.mtu, 1460)
        : Math.min(9000, Math.max(1280, settings.mtu));
  const normalizedTransport =
    transportNetwork === "raw"
      ? "tcp"
      : transportNetwork === "websocket"
        ? "ws"
        : transportNetwork === "mkcp"
          ? "kcp"
          : transportNetwork;
  const webTurboTransport = ["tcp", "ws", "httpupgrade"].includes(
    normalizedTransport,
  );
  const webTurboMux = webTurboEnabled && webTurboTransport;
  // REALITY Vision requires a single native VLESS stream by default. Xray mux
  // can make the initial Reality handshake look healthy while the first
  // downstream HTTPS response is closed by the server. Automatic Web Turbo
  // never enables Mux for Reality, but an explicit user Mux choice remains
  // honored so advanced users can opt in knowingly.
  const realityTransport = secureStream?.security === "reality";
  // Multiplexing is intentionally disabled for gRPC, XHTTP and KCP because
  // those transports already frame/stream traffic and mux can hurt stability.
  // Outline's standard Shadowsocks server does not speak Xray's private Mux
  // framing. Web Turbo may enable Mux automatically, so force it off for
  // dynamic ssconf keys and any explicitly prefixed Outline profile.
  const optimizedMux =
    iranAssist || outlineShadowsocks
      ? false
      : realityTransport
        ? settings.enableMux
      : autoOptimize
        ? (settings.enableMux || webTurboMux) &&
          ["tcp", "ws", "httpupgrade"].includes(normalizedTransport)
        : settings.enableMux || webTurboMux;
  const muxConcurrency =
    webTurboMode === "maximum"
      ? Math.min(128, Math.max(16, settings.muxConcurrency))
      : settings.muxConcurrency;
  // Dynamic Outline ssconf metadata is kept inside the encrypted local profile
  // so it can be refreshed before Connect; never pass it to Xray itself.
  const { __baryoOutlineSsconfSource: _outlineSource, ...engineOutbound } =
    secureOutbound;
  const outbound = {
    ...engineOutbound,
    tag: "proxy",
    ...(secureStream && tlsSettings
      ? { streamSettings: { ...secureStream, tlsSettings } }
      : {}),
    mux: optimizedMux
      ? {
          enabled: true,
          concurrency: Math.min(128, Math.max(1, muxConcurrency)),
        }
      : { enabled: false },
  };
  // Preserve System when the user selects it: on mobile networks it lets Xray
  // adapt A/AAAA queries to the gateways Android reports. Compatibility keeps
  // its conservative IPv4 default for the other choices.
  const dnsQueryStrategy = iranAssist
    ? "UseSystem"
    : adaptiveAccess
      ? settings.dnsQueryStrategy === "UseIP"
        ? "UseIPv4"
        : settings.dnsQueryStrategy
      : settings.dnsQueryStrategy === "UseSystem"
        ? "UseSystem"
        : compatibilityMode
          ? "UseIPv4"
          : settings.dnsQueryStrategy;
  // Adaptive access keeps conservative IP/transport defaults but never silently
  // overrides the resolver mode selected in Settings.
  // Ghost Mode never allows the local/ISP resolver, even under Iran Network
  // Assist, because that resolver sits outside the tunnel.
  const primaryDns =
    iranAssist && !ghost
      ? "tcp://localhost"
      : settings.dnsMode === "doh"
        ? normalizeDohUrl(
            settings.dohUrl,
            "https://cloudflare-dns.com/dns-query",
          )
        : settings.dnsMode === "dot"
          ? `tls://${settings.dotHost.trim() || "cloudflare-dns.com"}:${settings.dotPort || 853}`
          : settings.dnsMode === "system"
            ? "localhost"
            : settings.dnsServer.trim() || "1.1.1.1";

  // Encrypted DNS is deliberately multi-resolver. A single public resolver is
  // a reliability single-point-of-failure on mobile networks. Xray supports
  // DNS server objects with timeouts/fallback semantics, so keep the primary
  // resolver first and add a conservative secondary without changing the
  // user's selected resolver mode.
  const dnsServers: Array<string | Record<string, unknown>> = [];
  const dnsTimeoutMs = settings.dnsTimeoutMs ?? 2500;
  if (settings.dnsMode === "doh") {
    dnsServers.push(dnsServerEntry(primaryDns, dnsTimeoutMs));
    const secondaryDoh = primaryDns.includes("dns.google")
      ? "https://cloudflare-dns.com/dns-query"
      : "https://dns.google/dns-query";
    if (secondaryDoh !== primaryDns)
      dnsServers.push(dnsServerEntry(secondaryDoh, dnsTimeoutMs));
  } else if (settings.dnsMode === "dot") {
    dnsServers.push(dnsServerEntry(primaryDns, dnsTimeoutMs));
    const secondaryDot = primaryDns.includes("dns.google")
      ? "tls://cloudflare-dns.com:853"
      : "tls://dns.google:853";
    if (secondaryDot !== primaryDns)
      dnsServers.push(dnsServerEntry(secondaryDot, dnsTimeoutMs));
  } else {
    // Plain/custom DNS uses normal UDP/53. Forcing tcp:// here makes many
    // mobile networks intermittently fail because TCP/53 is filtered.
    dnsServers.push(plainDnsAddress(primaryDns || "1.1.1.1"));
    if (
      settings.dnsMode === "custom" &&
      settings.backupDnsServer.trim() &&
      settings.backupDnsServer.trim() !== settings.dnsServer.trim()
    ) {
      dnsServers.push(plainDnsAddress(settings.backupDnsServer));
    }
    if (settings.dnsResolverPool === "community") {
      const pool = settings.communityDnsServers?.length
        ? settings.communityDnsServers
        : COMMUNITY_DNS_POOL;
      // This is a selection/test pool, not 32 simultaneous runtime resolvers.
      // Keep only a small active set so one slow endpoint cannot delay every
      // lookup or make the tunnel appear to have no traffic.
      for (const resolver of pool.slice(0, 4)) {
        if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(resolver.trim())) continue;
        const endpoint = plainDnsAddress(resolver);
        if (!dnsServers.includes(endpoint)) dnsServers.push(endpoint);
      }
    }
  }
  const sniffing =
    !settings.enableSniffing || settings.sniffingMode === "off"
      ? undefined
      : {
          enabled: true,
          destOverride:
            settings.enableFakeDns && (settings.fakeDnsAutoRestore ?? true)
              ? Array.from(new Set([...settings.sniffingProtocols, "fakedns"]))
              : settings.sniffingProtocols.filter(
                  (protocol) => protocol !== "fakedns",
                ),
          routeOnly: settings.sniffingMode === "route-only",
        };
  const inbounds =
    settings.mode === "vpn"
      ? [
          {
            tag: inboundTag,
            protocol: "tun",
            port: 0,
            settings: {
              name: "baryo0",
              mtu: optimizedMtu,
              gateway: [
                ...(useIpv4 ? ["10.8.0.1/24"] : []),
                ...(useIpv6 ? ["fd42:4242:4242::1/64"] : []),
              ],
              userLevel: 8,
            },
            ...(sniffing ? { sniffing } : {}),
          },
          ...(hotspotGatewayEnabled
            ? [
                {
                  tag: "socks-in",
                  listen: proxyListenHost,
                  port: gatewaySocksPort,
                  protocol: "socks",
                  settings: {
                    auth: gatewayAccount ? "password" : "noauth",
                    ...(gatewayAccount ? { users: gatewayAccount } : {}),
                    udp: gatewayUdpEnabled,
                    userLevel: 8,
                  },
                  ...(sniffing ? { sniffing } : {}),
                },
                {
                  tag: "http-in",
                  listen: proxyListenHost,
                  port: gatewayHttpPort,
                  protocol: "http",
                  settings: {
                    allowTransparent: false,
                    userLevel: 8,
                    ...(gatewayAccount ? { users: gatewayAccount } : {}),
                  },
                  ...(sniffing ? { sniffing } : {}),
                },
              ]
            : []),
        ]
      : [
          {
            tag: "socks-in",
            listen: proxyListenHost,
            port: 10808,
            protocol: "socks",
            settings: { auth: "noauth", udp: settings.enableUdp, userLevel: 8 },
            ...(sniffing ? { sniffing } : {}),
          },
          {
            tag: "http-in",
            listen: proxyListenHost,
            port: 8080,
            protocol: "http",
            settings: { allowTransparent: false, userLevel: 8 },
            ...(sniffing ? { sniffing } : {}),
          },
        ];
  const dnsCacheEnabled =
    settings.enableDnsCache || videoTurboSafe || webTurboEnabled;
  const dnsParallelEnabled =
    settings.parallelDnsQueries || videoTurboSafe || webTurboEnabled;
  const dns = settings.enableFakeDns
    ? {
        servers: ["fakedns", ...dnsServers],
        queryStrategy: dnsQueryStrategy,
        tag: "baryo-dns",
        enableParallelQuery: dnsParallelEnabled,
        disableCache: !dnsCacheEnabled,
        serveStale: dnsCacheEnabled,
        serveExpiredTTL: dnsCacheEnabled ? 120 : 0,
      }
    : {
        servers: dnsServers,
        queryStrategy: dnsQueryStrategy,
        tag: "baryo-dns",
        enableParallelQuery: dnsParallelEnabled,
        disableCache: !dnsCacheEnabled,
        serveStale: dnsCacheEnabled,
        serveExpiredTTL: dnsCacheEnabled ? 120 : 0,
      };
  const playStoreDomains = [
    "domain:play.google.com",
    "domain:play-fe.googleapis.com",
    "domain:play.googleapis.com",
    "domain:android.clients.google.com",
    "domain:android.googleapis.com",
    "domain:googleapis.com",
    "domain:gvt1.com",
    "domain:gvt2.com",
    "domain:gvt3.com",
    "domain:dl.google.com",
    "domain:googleusercontent.com",
    "domain:play.googleusercontent.com",
    "domain:play-lh.googleusercontent.com",
    "domain:ggpht.com",
    "domain:gstatic.com",
  ];
  const videoDeliveryDomains = [
    "domain:youtube.com",
    "domain:youtube-nocookie.com",
    "domain:youtu.be",
    "domain:googlevideo.com",
    "domain:youtubei.googleapis.com",
    "domain:ytimg.com",
    "domain:ggpht.com",
    "domain:googleapis.com",
    "domain:googleusercontent.com",
    "domain:instagram.com",
    "domain:cdninstagram.com",
    "domain:instagram.c10r.facebook.com",
    "domain:facebook.com",
    "domain:fbcdn.net",
    "domain:fbsbx.com",
  ];
  const rules = [
    // Android sends resolver packets through the TUN. The DNS outbound is
    // present in every mode, so this rule always targets a valid Xray tag.
    {
      type: "field",
      inboundTag: inboundTags,
      network: "tcp,udp",
      port: 53,
      outboundTag: "dns-out",
    },
    // Optional Ghost extra: stop WebRTC/STUN address probing. Off by default
    // because it can also affect voice and video calls.
    ...(settings.ghostBlockStun === true
      ? [
          {
            type: "field",
            inboundTag: inboundTags,
            network: "udp",
            port: GHOST_STUN_PORTS,
            outboundTag: "block",
            ruleTag: "ghost-stun-block",
          },
        ]
      : []),
    // Keep local-network bypass self-contained. The bundled libXray runtime
    // does not ship arbitrary geodata files, so explicit private/link-local
    // CIDRs are safer than a geoip:private rule that can fail at startup.
    ...(!strictLeakProtection && settings.bypassPrivateNetworks
      ? [
          {
            type: "field",
            inboundTag: inboundTags,
            ip: [
              "10.0.0.0/8",
              "172.16.0.0/12",
              "192.168.0.0/16",
              "169.254.0.0/16",
              "127.0.0.0/8",
              "fc00::/7",
              "fe80::/10",
              "::1/128",
            ],
            outboundTag: "direct",
            ruleTag: "private-network-direct",
          },
        ]
      : []),
    ...(strictLeakProtection ||
    settings.blockIpv6Leaks ||
    !useIpv6 ||
    compatibilityMode
      ? [
          {
            type: "field",
            inboundTag: inboundTags,
            ip: ["::/0"],
            outboundTag: "block",
            ruleTag: "ipv6-leak-protection",
          },
        ]
      : []),
    ...(!useIpv4
      ? [
          {
            type: "field",
            inboundTag: inboundTags,
            ip: ["0.0.0.0/0"],
            outboundTag: "block",
            ruleTag: "ipv4-leak-protection",
          },
        ]
      : []),
    // Google Play is deliberately TCP-first. A partially working QUIC path can
    // leave Play Store downloads and update checks spinning instead of falling
    // back promptly. Only Play's UDP/443 is blocked; other UDP traffic remains
    // governed by the user's global video/UDP policy below.
    {
      type: "field",
      inboundTag: inboundTags,
      domain: playStoreDomains,
      network: "tcp",
      port: 443,
      outboundTag: "proxy",
      ruleTag: "play-store-tcp-proxy",
    },
    {
      type: "field",
      inboundTag: inboundTags,
      domain: playStoreDomains,
      network: "udp",
      port: 443,
      outboundTag: "block",
      ruleTag: "play-store-udp-fallback",
    },
    // Let video/social delivery domains try QUIC through the proxy before the
    // global TCP fallback. This avoids slow HTTP/3 retries for YouTube and Instagram.
    ...(settings.youtubeQuicEnabled &&
    useIpv4 &&
    videoUsesUdp &&
    udpEnabledInboundTags.length > 0
      ? [
          {
            type: "field",
            inboundTag: udpEnabledInboundTags,
            domain: videoDeliveryDomains,
            network: "udp",
            port: 443,
            outboundTag: "proxy",
            ruleTag: "video-udp-proxy",
          },
        ]
      : []),
    // Some mobile networks and proxy servers drop or throttle UDP/443 (HTTP/3/QUIC).
    // Blocking only this application-side flow makes affected apps retry normal HTTPS/TCP,
    // while other UDP traffic and the proxy's own transport remain untouched.
    ...(settings.youtubeQuicEnabled && videoUsesTcpFallback
      ? [
          {
            type: "field",
            inboundTag: inboundTags,
            domain: videoDeliveryDomains,
            network: "udp",
            port: 443,
            outboundTag: "block",
            ruleTag: "video-tcp-fallback",
          },
        ]
      : []),
    ...(settings.enableFakeDns && (settings.fakeDnsAutoRestore ?? true)
      ? [
          {
            type: "field",
            inboundTag: inboundTags,
            ip: ["198.18.0.0/15", "fc00::/18"],
            outboundTag: "proxy",
            ruleTag: "fakedns-proxy-restore",
          },
        ]
      : []),
    ...(udpBlockedInboundTags.length > 0
      ? [
          {
            type: "field",
            inboundTag: udpBlockedInboundTags,
            network: "udp",
            outboundTag: "block",
            ruleTag: "udp-disabled-by-setting",
          },
        ]
      : []),
    { type: "field", inboundTag: inboundTags, outboundTag: "proxy" },
  ];
  const fragmentProfile = settings.fragmentProfile ?? "custom";
  const fragmentPreset =
    fragmentProfile === "restrictive"
      ? { packets: "tlshello" as const, length: "40-80", interval: "10-20" }
      : fragmentProfile === "compatibility"
        ? { packets: "1-3" as const, length: "100-200", interval: "10-20" }
        : {
            packets: settings.fragmentPackets,
            length: settings.fragmentLength,
            interval: settings.fragmentInterval,
          };
  const safeRange = (
    value: string,
    fallback: string,
    min: number,
    max: number,
  ) => {
    const match = /^(\d+)\s*-\s*(\d+)$/.exec(value.trim());
    if (!match) return fallback;
    const lower = Math.max(min, Math.min(max, Number(match[1])));
    const upper = Math.max(lower, Math.min(max, Number(match[2])));
    return `${lower}-${upper}`;
  };
  const directSettings =
    settings.fragmentPackets === "off"
      ? undefined
      : {
          domainStrategy: "AsIs",
          fragment: {
            packets: fragmentPreset.packets,
            length: safeRange(fragmentPreset.length, "100-200", 1, 1460),
            interval: safeRange(fragmentPreset.interval, "10-20", 1, 1000),
          },
        };
  const config = {
    log: { loglevel: "warning" },
    inbounds,
    outbounds: [
      outbound,
      { tag: "dns-out", protocol: "dns" },
      {
        tag: "direct",
        protocol: "freedom",
        ...(directSettings ? { settings: directSettings } : {}),
      },
      { tag: "block", protocol: "blackhole" },
    ],
    dns,
    ...(settings.enableFakeDns
      ? {
          fakedns: [
            ...(useIpv4
              ? [
                  {
                    ipPool: "198.18.0.0/15",
                    poolSize: Math.min(settings.fakeDnsPoolSize, 32768),
                  },
                ]
              : []),
            ...(useIpv6
              ? [
                  {
                    ipPool: "fc00::/18",
                    poolSize: Math.min(settings.fakeDnsPoolSize, 32768),
                  },
                ]
              : []),
          ],
        }
      : {}),
    routing: { domainStrategy: settings.domainStrategy, rules },
    policy: {
      levels: {
        "8": {
          handshake: 12,
          connIdle: settings.connectionIdleSeconds,
          uplinkOnly: 1,
          downlinkOnly: 1,
          statsUserUplink: true,
          statsUserDownlink: true,
        },
      },
      system: {
        statsInboundUplink: true,
        statsInboundDownlink: true,
        statsOutboundUplink: true,
        statsOutboundDownlink: true,
      },
    },
    stats: {},
    metrics: { listen: "127.0.0.1:49227" },
  };
  return JSON.stringify(config);
}

export function nativeOptions(
  profile: ServerProfile,
  requestedSettings: VpnSettings,
): string {
  const settings = applyGhostOverlay(requestedSettings);
  // Keep Android's TUN address families aligned with Xray's routing policy.
  const strictLeakProtection = settings.strictLeakProtection ?? true;
  const iranAssist = settings.iranNetworkAssist === true;
  const adaptiveAccess = (settings.accessStrategy ?? "adaptive") === "adaptive";
  const ipStack = iranAssist
    ? "ipv4"
    : (settings.ipStackMode ?? (settings.ipv6 ? "auto" : "ipv4"));
  const useIpv4 = ipStack !== "ipv6";
  const useIpv6 =
    ipStack === "ipv6" ||
    ipStack === "dual" ||
    (ipStack === "auto" && settings.ipv6);
  const autoTunEnabled = settings.autoTunEnabled ?? settings.autoOptimize;
  const mtu = iranAssist
    ? 1400
    : autoTunEnabled
      ? settings.networkProfile === "compatibility"
        ? 1400
        : Math.min(settings.mtu, 1460)
      : settings.mtu;
  const adaptiveIpv4Only =
    iranAssist ||
    ((settings.accessStrategy ?? "adaptive") === "adaptive" &&
      ipStack === "auto");
  return JSON.stringify({
    profileName: profile.name,
    engine: "xray",
    mode: settings.mode,
    accessStrategy: settings.accessStrategy ?? "adaptive",
    dnsServer: settings.dnsServer,
    backupDnsServer: settings.backupDnsServer,
    dnsMode: settings.dnsMode,
    dnsResolverPool: settings.dnsResolverPool ?? "none",
    dohUrl: settings.dohUrl,
    dotHost: settings.dotHost,
    dotPort: settings.dotPort,
    pingUrl: settings.pingUrl,
    pingExpectedStatus: settings.pingExpectedStatus,
    ipv6: adaptiveIpv4Only ? false : useIpv6,
    ipv4: useIpv4,
    ipStackMode: adaptiveIpv4Only ? "ipv4" : ipStack,
    strictLeakProtection,
    ghostMode: requestedSettings.ghostMode === true,
    ghostBlockStun: settings.ghostBlockStun === true,
    webrtcPrivacyGuard: settings.webrtcPrivacyGuard === true,
    blockIpv6Leaks: settings.blockIpv6Leaks,
    validateCertificates: settings.validateCertificates,
    tlsMinVersion: settings.tlsMinVersion,
    // Adaptive access may change transport defaults, but it must not turn a
    // user-disabled recovery switch back on behind the UI's back.
    autoReconnect: settings.autoReconnect,
    autoNetworkSwitching: settings.autoNetworkSwitching ?? true,
    autoConnectionRecovery: settings.autoConnectionRecovery ?? true,
    autoDnsRecovery: settings.autoDnsRecovery ?? true,
    antiLagMode: settings.antiLagMode ?? true,
    batterySaverMode: settings.batterySaverMode ?? true,
    stabilityGuard: settings.stabilityGuard ?? true,
    autoOptimize: autoTunEnabled,
    autoTuneNetwork: settings.autoTuneNetwork ?? true,
    autoTunEnabled,
    fakeDnsAutoRestore: settings.fakeDnsAutoRestore ?? true,
    enableFakeDns: settings.enableFakeDns,
    killSwitch: settings.killSwitch,
    mtu: adaptiveIpv4Only ? 1400 : mtu,
    allowBypass: strictLeakProtection
      ? false
      : settings.allowBypass && !settings.killSwitch,
    appRoutingMode: settings.appRoutingMode,
    appTriggerEnabled: settings.appTriggerEnabled === true,
    appTriggerGraceSeconds: settings.appTriggerGraceSeconds ?? 15,
    appPackages: settings.appPackages,
    networkPolicy: profile.networkPolicy ?? "all",
  });
}
