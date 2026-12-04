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

// ../../lib/vpn/config-builder.ts
var config_builder_exports = {};
__export(config_builder_exports, {
  COMMUNITY_DNS_POOL: () => COMMUNITY_DNS_POOL,
  buildXrayConfig: () => buildXrayConfig,
  nativeOptions: () => nativeOptions
});
module.exports = __toCommonJS(config_builder_exports);
var COMMUNITY_DNS_POOL = [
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
  "46.8.158.6"
];
function xrayDnsEndpoint(value) {
  const normalized = value.trim();
  if (/^[a-z]+:\/\//i.test(normalized)) return normalized;
  if (normalized.startsWith("[")) return `tcp://${normalized}`;
  return normalized.includes(":") ? `tcp://[${normalized}]` : `tcp://${normalized}`;
}
function normalizeDohUrl(value, fallback) {
  const normalized = value.trim();
  if (!normalized) return fallback;
  return /^https:\/\//i.test(normalized) ? normalized : `https://${normalized.replace(/^\/\//, "")}`;
}
function dnsServerEntry(address, timeoutMs = 2500) {
  return timeoutMs === 2500 ? address : { address, timeoutMs, skipFallback: false };
}
function buildXrayConfig(profile, secureOutbound, settings) {
  const protocol = String(secureOutbound.protocol || "").toLowerCase();
  if (!["vless", "vmess", "trojan", "shadowsocks", "socks", "http"].includes(protocol)) {
    throw new Error(`This profile uses unsupported protocol data (${protocol || "unknown"}). Import a standard VLESS, VMess, Trojan, Shadowsocks or Xray JSON configuration before Start.`);
  }
  if (!profile.host.trim() || !Number.isInteger(profile.port) || profile.port < 1 || profile.port > 65535) {
    throw new Error("This profile has an invalid server address or port. Re-import a complete configuration before Start.");
  }
  const secureStream = secureOutbound.streamSettings && typeof secureOutbound.streamSettings === "object" ? secureOutbound.streamSettings : void 0;
  const strictLeakProtection = settings.strictLeakProtection ?? true;
  const tlsSettings = secureStream?.security === "tls" && secureStream.tlsSettings && typeof secureStream.tlsSettings === "object" ? { ...secureStream.tlsSettings, allowInsecure: secureStream.tlsSettings.allowInsecure === true || !settings.validateCertificates, minVersion: settings.tlsMinVersion } : void 0;
  const inboundTag = settings.mode === "vpn" ? "tun-in" : "socks-in";
  const inboundTags = settings.mode === "vpn" ? [inboundTag] : ["socks-in", "http-in"];
  const proxyListenHost = settings.shareProxyOnLan ? "0.0.0.0" : "127.0.0.1";
  const iranAssist = settings.iranNetworkAssist === true;
  const compatibilityMode = settings.networkProfile === "compatibility";
  const adaptiveAccess = (settings.accessStrategy ?? "adaptive") === "adaptive";
  const ipStack = iranAssist ? "ipv4" : settings.ipStackMode ?? (settings.ipv6 ? "auto" : "ipv4");
  const useIpv4 = ipStack !== "ipv6";
  const adaptiveIpv4Only = adaptiveAccess && ipStack === "auto";
  const useIpv6 = !adaptiveIpv4Only && (ipStack === "ipv6" || ipStack === "dual" || ipStack === "auto" && settings.ipv6);
  const videoTurboSafe = settings.videoTurboSafe === true;
  const requestedVideoTransport = iranAssist ? "tcp" : settings.videoTransportMode ?? (settings.quicMode === "force-tcp" ? "tcp" : "auto");
  const turboSelectedBoth = videoTurboSafe && requestedVideoTransport === "auto" && !iranAssist;
  const videoTransport = turboSelectedBoth ? "both" : adaptiveAccess && requestedVideoTransport === "auto" ? "tcp" : requestedVideoTransport;
  const videoUsesUdp = videoTransport === "udp" || videoTransport === "both";
  const videoUsesTcpFallback = videoTransport === "tcp" || videoTransport === "auto" || turboSelectedBoth;
  const autoOptimize = (settings.autoTuneNetwork ?? true) && (settings.autoTunEnabled ?? settings.autoOptimize);
  const transportNetwork = String(secureStream?.method || secureStream?.network || "tcp").toLowerCase();
  const optimizedMtu = iranAssist ? 1400 : adaptiveAccess && autoOptimize ? 1400 : autoOptimize ? compatibilityMode ? 1400 : Math.min(settings.mtu, 1460) : Math.min(9e3, Math.max(1280, settings.mtu));
  const normalizedTransport = transportNetwork === "raw" ? "tcp" : transportNetwork === "websocket" ? "ws" : transportNetwork === "mkcp" ? "kcp" : transportNetwork;
  const optimizedMux = iranAssist ? false : autoOptimize ? settings.enableMux && ["tcp", "ws", "httpupgrade"].includes(normalizedTransport) : settings.enableMux;
  const outbound = { ...secureOutbound, tag: "proxy", ...secureStream && tlsSettings ? { streamSettings: { ...secureStream, tlsSettings } } : {}, mux: optimizedMux ? { enabled: true, concurrency: Math.min(128, Math.max(1, settings.muxConcurrency)) } : { enabled: false } };
  const dnsQueryStrategy = iranAssist ? "UseSystem" : adaptiveAccess ? "UseIPv4" : settings.dnsQueryStrategy === "UseSystem" ? "UseSystem" : compatibilityMode ? "UseIPv4" : settings.dnsQueryStrategy;
  const primaryDns = iranAssist ? "tcp://localhost" : settings.dnsMode === "doh" ? normalizeDohUrl(settings.dohUrl, "https://cloudflare-dns.com/dns-query") : settings.dnsMode === "dot" ? `tls://${settings.dotHost.trim() || "cloudflare-dns.com"}:${settings.dotPort || 853}` : settings.dnsMode === "system" ? "localhost" : settings.dnsServer.trim() || "1.1.1.1";
  const dnsServers = [];
  const dnsTimeoutMs = settings.dnsTimeoutMs ?? 2500;
  if (settings.dnsMode === "doh") {
    dnsServers.push(dnsServerEntry(primaryDns, dnsTimeoutMs));
    const secondaryDoh = primaryDns.includes("dns.google") ? "https://cloudflare-dns.com/dns-query" : "https://dns.google/dns-query";
    if (secondaryDoh !== primaryDns) dnsServers.push(dnsServerEntry(secondaryDoh, dnsTimeoutMs));
  } else if (settings.dnsMode === "dot") {
    dnsServers.push(dnsServerEntry(primaryDns, dnsTimeoutMs));
    const secondaryDot = primaryDns.includes("dns.google") ? "tls://cloudflare-dns.com:853" : "tls://dns.google:853";
    if (secondaryDot !== primaryDns) dnsServers.push(dnsServerEntry(secondaryDot, dnsTimeoutMs));
  } else {
    dnsServers.push(xrayDnsEndpoint(primaryDns || "1.1.1.1"));
    if (settings.dnsMode === "custom" && settings.backupDnsServer.trim() && settings.backupDnsServer.trim() !== settings.dnsServer.trim()) {
      dnsServers.push(xrayDnsEndpoint(settings.backupDnsServer));
    }
    if (settings.dnsResolverPool === "community") {
      const pool = settings.communityDnsServers?.length ? settings.communityDnsServers : COMMUNITY_DNS_POOL;
      for (const resolver of pool) {
        if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(resolver.trim())) continue;
        const endpoint = xrayDnsEndpoint(resolver);
        if (!dnsServers.includes(endpoint)) dnsServers.push(endpoint);
      }
    }
  }
  const sniffing = !settings.enableSniffing || settings.sniffingMode === "off" ? void 0 : {
    enabled: true,
    destOverride: settings.enableFakeDns && (settings.fakeDnsAutoRestore ?? true) ? Array.from(/* @__PURE__ */ new Set([...settings.sniffingProtocols, "fakedns"])) : settings.sniffingProtocols.filter((protocol2) => protocol2 !== "fakedns"),
    routeOnly: settings.sniffingMode === "route-only"
  };
  const inbounds = settings.mode === "vpn" ? [{
    tag: inboundTag,
    protocol: "tun",
    port: 0,
    settings: { name: "baryo0", mtu: optimizedMtu, gateway: [...useIpv4 ? ["10.8.0.1/24"] : [], ...useIpv6 ? ["fd42:4242:4242::1/64"] : []], userLevel: 8 },
    ...sniffing ? { sniffing } : {}
  }] : [
    { tag: "socks-in", listen: proxyListenHost, port: 10808, protocol: "socks", settings: { auth: "noauth", udp: settings.enableUdp, userLevel: 8 }, ...sniffing ? { sniffing } : {} },
    { tag: "http-in", listen: proxyListenHost, port: 8080, protocol: "http", settings: { allowTransparent: false, userLevel: 8 }, ...sniffing ? { sniffing } : {} }
  ];
  const dnsCacheEnabled = settings.enableDnsCache || videoTurboSafe;
  const dnsParallelEnabled = settings.parallelDnsQueries || videoTurboSafe;
  const dns = settings.enableFakeDns ? { servers: ["fakedns", ...dnsServers], queryStrategy: dnsQueryStrategy, tag: "baryo-dns", enableParallelQuery: dnsParallelEnabled, disableCache: !dnsCacheEnabled, serveStale: dnsCacheEnabled, serveExpiredTTL: dnsCacheEnabled ? 120 : 0 } : { servers: dnsServers, queryStrategy: dnsQueryStrategy, tag: "baryo-dns", enableParallelQuery: dnsParallelEnabled, disableCache: !dnsCacheEnabled, serveStale: dnsCacheEnabled, serveExpiredTTL: dnsCacheEnabled ? 120 : 0 };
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
    "domain:gstatic.com"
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
    "domain:fbsbx.com"
  ];
  const rules = [
    // Android sends resolver packets through the TUN. The DNS outbound is
    // present in every mode, so this rule always targets a valid Xray tag.
    { type: "field", inboundTag: inboundTags, network: "tcp,udp", port: 53, outboundTag: "dns-out" },
    // Keep local-network bypass self-contained. The bundled libXray runtime
    // does not ship arbitrary geodata files, so explicit private/link-local
    // CIDRs are safer than a geoip:private rule that can fail at startup.
    ...!strictLeakProtection && settings.bypassPrivateNetworks ? [{ type: "field", inboundTag: inboundTags, ip: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "127.0.0.0/8", "fc00::/7", "fe80::/10", "::1/128"], outboundTag: "direct", ruleTag: "private-network-direct" }] : [],
    ...strictLeakProtection || settings.blockIpv6Leaks || !useIpv6 || compatibilityMode ? [{ type: "field", inboundTag: inboundTags, ip: ["::/0"], outboundTag: "block", ruleTag: "ipv6-leak-protection" }] : [],
    ...!useIpv4 ? [{ type: "field", inboundTag: inboundTags, ip: ["0.0.0.0/0"], outboundTag: "block", ruleTag: "ipv4-leak-protection" }] : [],
    // Google Play is deliberately TCP-first. A partially working QUIC path can
    // leave Play Store downloads and update checks spinning instead of falling
    // back promptly. Only Play's UDP/443 is blocked; other UDP traffic remains
    // governed by the user's global video/UDP policy below.
    { type: "field", inboundTag: inboundTags, domain: playStoreDomains, network: "tcp", port: 443, outboundTag: "proxy", ruleTag: "play-store-tcp-proxy" },
    { type: "field", inboundTag: inboundTags, domain: playStoreDomains, network: "udp", port: 443, outboundTag: "block", ruleTag: "play-store-udp-fallback" },
    // Let video/social delivery domains try QUIC through the proxy before the
    // global TCP fallback. This avoids slow HTTP/3 retries for YouTube and Instagram.
    ...settings.youtubeQuicEnabled && useIpv4 && videoUsesUdp && settings.enableUdp ? [{ type: "field", inboundTag: inboundTags, domain: videoDeliveryDomains, network: "udp", port: 443, outboundTag: "proxy", ruleTag: "video-udp-proxy" }] : [],
    // Some mobile networks and proxy servers drop or throttle UDP/443 (HTTP/3/QUIC).
    // Blocking only this application-side flow makes affected apps retry normal HTTPS/TCP,
    // while other UDP traffic and the proxy's own transport remain untouched.
    ...settings.youtubeQuicEnabled && videoUsesTcpFallback ? [{ type: "field", inboundTag: inboundTags, domain: videoDeliveryDomains, network: "udp", port: 443, outboundTag: "block", ruleTag: "video-tcp-fallback" }] : [],
    ...settings.enableFakeDns && (settings.fakeDnsAutoRestore ?? true) ? [{ type: "field", inboundTag: inboundTags, ip: ["198.18.0.0/15", "fc00::/18"], outboundTag: "proxy", ruleTag: "fakedns-proxy-restore" }] : [],
    ...!settings.enableUdp ? [{ type: "field", inboundTag: inboundTags, network: "udp", outboundTag: "block" }] : [],
    { type: "field", inboundTag: inboundTags, outboundTag: "proxy" }
  ];
  const directSettings = settings.fragmentPackets === "off" ? void 0 : {
    domainStrategy: "AsIs",
    fragment: { packets: settings.fragmentPackets, length: settings.fragmentLength, interval: settings.fragmentInterval }
  };
  const config = {
    log: { loglevel: "warning" },
    inbounds,
    outbounds: [outbound, { tag: "dns-out", protocol: "dns" }, { tag: "direct", protocol: "freedom", ...directSettings ? { settings: directSettings } : {} }, { tag: "block", protocol: "blackhole" }],
    dns,
    ...settings.enableFakeDns ? { fakedns: [...useIpv4 ? [{ ipPool: "198.18.0.0/15", poolSize: Math.min(settings.fakeDnsPoolSize, 32768) }] : [], ...useIpv6 ? [{ ipPool: "fc00::/18", poolSize: Math.min(settings.fakeDnsPoolSize, 32768) }] : []] } : {},
    routing: { domainStrategy: settings.domainStrategy, rules },
    policy: { levels: { "8": { handshake: 12, connIdle: settings.connectionIdleSeconds, uplinkOnly: 1, downlinkOnly: 1, statsUserUplink: true, statsUserDownlink: true } }, system: { statsInboundUplink: true, statsInboundDownlink: true, statsOutboundUplink: true, statsOutboundDownlink: true } },
    stats: {},
    metrics: { listen: "127.0.0.1:49227" }
  };
  return JSON.stringify(config);
}
function nativeOptions(profile, settings) {
  const strictLeakProtection = settings.strictLeakProtection ?? true;
  const iranAssist = settings.iranNetworkAssist === true;
  const adaptiveAccess = (settings.accessStrategy ?? "adaptive") === "adaptive";
  const ipStack = iranAssist ? "ipv4" : settings.ipStackMode ?? (settings.ipv6 ? "auto" : "ipv4");
  const useIpv4 = ipStack !== "ipv6";
  const useIpv6 = ipStack === "ipv6" || ipStack === "dual" || ipStack === "auto" && settings.ipv6;
  const autoTunEnabled = settings.autoTunEnabled ?? settings.autoOptimize;
  const mtu = iranAssist ? 1400 : autoTunEnabled ? settings.networkProfile === "compatibility" ? 1400 : Math.min(settings.mtu, 1460) : settings.mtu;
  const adaptiveIpv4Only = iranAssist || (settings.accessStrategy ?? "adaptive") === "adaptive" && ipStack === "auto";
  return JSON.stringify({ profileName: profile.name, engine: "xray", mode: settings.mode, accessStrategy: settings.accessStrategy ?? "adaptive", dnsServer: settings.dnsServer, backupDnsServer: settings.backupDnsServer, dnsMode: settings.dnsMode, dnsResolverPool: settings.dnsResolverPool ?? "none", dohUrl: settings.dohUrl, dotHost: settings.dotHost, dotPort: settings.dotPort, pingUrl: settings.pingUrl, pingExpectedStatus: settings.pingExpectedStatus, ipv6: adaptiveIpv4Only ? false : useIpv6, ipv4: useIpv4, ipStackMode: adaptiveIpv4Only ? "ipv4" : ipStack, strictLeakProtection, blockIpv6Leaks: settings.blockIpv6Leaks, validateCertificates: settings.validateCertificates, tlsMinVersion: settings.tlsMinVersion, autoReconnect: settings.autoReconnect || adaptiveIpv4Only, autoNetworkSwitching: settings.autoNetworkSwitching ?? true, autoConnectionRecovery: settings.autoConnectionRecovery ?? true, autoDnsRecovery: settings.autoDnsRecovery ?? true, antiLagMode: settings.antiLagMode ?? true, autoOptimize: autoTunEnabled, autoTuneNetwork: settings.autoTuneNetwork ?? true, autoTunEnabled, fakeDnsAutoRestore: settings.fakeDnsAutoRestore ?? true, enableFakeDns: settings.enableFakeDns, killSwitch: settings.killSwitch, mtu: adaptiveIpv4Only ? 1400 : mtu, allowBypass: strictLeakProtection ? false : settings.allowBypass && !settings.killSwitch, appRoutingMode: settings.appRoutingMode, appPackages: settings.appPackages, networkPolicy: profile.networkPolicy ?? "all" });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  COMMUNITY_DNS_POOL,
  buildXrayConfig,
  nativeOptions
});
