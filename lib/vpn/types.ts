export type ProfileProtocol =
  | "vless"
  | "vmess"
  | "trojan"
  | "hysteria2"
  | "shadowsocks"
  | "socks"
  | "http";
export type ProfileKind = "xray";
export type NetworkPolicy = "all" | "wifi-only" | "mobile-only" | "manual";
export type ActiveNetworkType = "wifi" | "mobile" | "other" | "none";
export type VpnMode = "vpn" | "proxy";
export type ConnectionState =
  | "disconnected"
  | "disconnecting"
  | "connecting"
  | "connected"
  | "error";
export type SubscriptionFormat =
  | "uri-list"
  | "base64-uri-list"
  | "xray-json"
  | "clash-yaml";
export type SubscriptionQuota = {
  uploadBytes: number;
  downloadBytes: number;
  totalBytes: number;
  expireAt?: number;
  refreshedAt: number;
};
export type RoutingDomainStrategy = "AsIs" | "IPIfNonMatch" | "IPOnDemand";
export type DnsQueryStrategy = "UseIP" | "UseIPv4" | "UseIPv6" | "UseSystem";
export type DnsMode = "custom" | "doh" | "dot" | "system";
/** Optional extra plain-DNS pool used only by the Xray resolver. */
export type DnsResolverPool = "none" | "community";
export type TlsMinVersion = "1.2" | "1.3";
export type NetworkProfile = "compatibility" | "full";
export type ConnectionPreset = "compatibility" | "balanced" | "performance";
export type AccessStrategy = "adaptive" | "manual";
export type AccentTheme =
  | "red"
  | "blue"
  | "orange"
  | "yellow"
  | "purple"
  | "aurora"
  | "fusion"
  | "retro";
export type QuicMode = "force-tcp" | "auto";
export type IpStackMode = "auto" | "ipv4" | "ipv6" | "dual";
export type VideoTransportMode = "auto" | "tcp" | "udp" | "both";
export type WebTurboMode = "off" | "balanced" | "maximum";
export type ConnectionIdleSeconds = 120 | 300 | 600;
export type SniffingMode = "off" | "route-only" | "full";
export type FragmentPackets = "off" | "tlshello" | "1-3";
export type FragmentProfile = "custom" | "compatibility" | "restrictive";
export type AppRoutingMode = "all" | "allowlist" | "denylist";
export type StartupDestination =
  | "home"
  | "servers"
  | "proxy"
  | "activity"
  | "settings";
export type NetworkSettingsOverride = {
  enabled: boolean;
  dnsServer?: string;
  backupDnsServer?: string;
  dnsMode?: DnsMode;
  mtu?: number;
  quicMode?: QuicMode;
  defaultProfileId?: string;
};

export type InstalledApp = {
  packageName: string;
  label: string;
  isSystem: boolean;
  enabled: boolean;
};

export type ProtectedSharePolicy = {
  locked: true;
  networkPolicy: NetworkPolicy;
  allowEditing: false;
  allowTransportEditing: false;
  allowSettingsEditing: false;
  allowReexport: boolean;
  expiresAt?: number;
  quotaBytes?: number;
  consumedBytes?: number;
  blockedReason?: "expired" | "quota-exceeded";
  adTitle?: string;
  adBody?: string;
  adLink?: string;
};

export type ServerProfile = {
  id: string;
  name: string;
  /** Optional provider-supplied description or remark. */
  description?: string;
  protocol: ProfileProtocol;
  host: string;
  port: number;
  createdAt: number;
  updatedAt: number;
  /** Stable non-secret fingerprint of the full outbound payload for refresh diffing. */
  configFingerprint?: string;
  /** Stable normalized fingerprint of provider-facing name and description. */
  metadataFingerprint?: string;
  /** Unread refresh/import marker shown on the server card until the user opens it. */
  changeState?: "new" | "updated";
  changeReasons?: Array<"technical" | "name" | "description">;
  changeDetectedAt?: number;
  /** Refresh visibility without deleting a supported local profile. */
  refreshStatus?: "active" | "missing-from-latest";
  refreshStatusAt?: number;
  isDefault: boolean;
  kind?: ProfileKind;
  fileName?: string;
  networkPolicy?: NetworkPolicy;
  sourceId?: string;
  fallbackProfileIds?: string[];
  lastPing?: number;
  lastPingError?: string;
  lastPingStatus?: number;
  lastTestedAt?: number;
  testHistory?: number[];
  protectedPolicy?: ProtectedSharePolicy;
};

export type ImportedProfile = Omit<
  ServerProfile,
  "id" | "createdAt" | "updatedAt" | "isDefault"
> & {
  outbound: Record<string, unknown>;
};

export type SubscriptionSource = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  profileCount: number;
  lastFormat?: SubscriptionFormat;
  lastError?: string;
  quota?: SubscriptionQuota;
  /** Latest successful import/refresh outcome, including safe skip diagnostics. */
  lastImportResult?: SubscriptionImportSummary;
  wifiOnlyRefresh?: boolean;
  allowFallback?: boolean;
  includeInRecommendations?: boolean;
  lastRestorePointAt?: number;
};

/** A normalized, user-visible reason why exactly one source entry was not stored. */
export type SubscriptionSkipReason =
  | "unsupported protocol"
  | "invalid URI"
  | "missing host"
  | "invalid port"
  | "missing UUID/password"
  | "invalid JSON/YAML"
  | "duplicate profile"
  | "profile limit exceeded";

export type SubscriptionSkippedEntry = {
  /** One-based line/entry number in the originating payload. */
  index: number;
  reason: SubscriptionSkipReason;
  /** A concise parser message safe to show in the UI and activity log. */
  detail: string;
  /** A deliberately short, non-secret preview of the input entry. */
  entry?: string;
};

export type SubscriptionImportSummary = {
  format: SubscriptionFormat;
  importedCount: number;
  skippedCount: number;
  duplicateCount: number;
  unsupportedCount: number;
  invalidCount: number;
  totalCount: number;
  skippedReasons: SubscriptionSkippedEntry[];
  skipped: number;
};

export type SubscriptionParseResult = {
  profiles: ImportedProfile[];
} & SubscriptionImportSummary;

export type SubscriptionFetchResult = SubscriptionParseResult & {
  quota?: SubscriptionQuota;
};

export type VpnSettings = {
  theme: "system" | "light" | "dark";
  accentTheme?: AccentTheme;
  /** One-time appearance migration marker for the light Purple default. */
  appearanceThemeVersion?: number;
  /** Starts a newly selected profile automatically; disabled by default. */
  autoStartOnConfigSelect?: boolean;
  startupDestination: StartupDestination;
  mode: VpnMode;
  connectionPreset: ConnectionPreset;
  /** Coordinates conservative transport, DNS and recovery choices for restricted or unstable networks. */
  accessStrategy?: AccessStrategy;
  /** Enables the reversible regional network override without changing the user's saved profile data. */
  iranNetworkAssist?: boolean;
  /** Snapshot restored when Iran Network Assist is disabled. */
  iranNetworkAssistBackup?: Record<string, unknown>;
  autoOptimize: boolean;
  /** Applies conservative automatic MTU, mux and transport choices. */
  autoTuneNetwork?: boolean;
  /** Explicit runtime contract for the Quick Speed / Auto TUN control. */
  autoTunEnabled?: boolean;
  dnsServer: string;
  backupDnsServer: string;
  dnsMode: DnsMode;
  /** Selects an explicit, user-visible resolver pool; empty means primary/backup only. */
  dnsResolverPool?: DnsResolverPool;
  /** User-editable IPv4 resolver list for the community pool. */
  communityDnsServers?: string[];
  dohUrl: string;
  dotHost: string;
  dotPort: number;
  /** Per-resolver timeout used by Xray DNS fallback and parallel queries. */
  dnsTimeoutMs?: 1000 | 1500 | 2500 | 4000 | 8000;
  /** Enforces VPN-only routing, resolver capture and no Android bypass. */
  strictLeakProtection?: boolean;
  /**
   * Ghost Mode: a non-destructive privacy overlay. While on, the runtime
   * behaves as if strict leak protection, Kill Switch, tunnelled encrypted DNS
   * and all-apps routing were enabled, without rewriting the user's saved
   * preferences. Turning it off restores exactly what the user had before.
   */
  ghostMode?: boolean;
  /** Optional Ghost Mode extra: drop UDP STUN/TURN probes (may affect voice/video calls). */
  ghostBlockStun?: boolean;
  /** Blocks common WebRTC STUN/TURN probes and hardens Android VPN routing. */
  webrtcPrivacyGuard?: boolean;
  blockIpv6Leaks: boolean;
  validateCertificates: boolean;
  tlsMinVersion: TlsMinVersion;
  networkProfile: NetworkProfile;
  ipv6: boolean;
  /** Preferred stack for new builds; optional keeps old persisted/test settings compatible. */
  ipStackMode?: IpStackMode;
  autoReconnect: boolean;
  /** Revalidates the active VPN after Android reports a default-network change. */
  autoNetworkSwitching?: boolean;
  /** Periodically verifies that the connected core is still responsive. */
  autoConnectionRecovery?: boolean;
  /** Revalidates and repairs the active DNS path without rebuilding the VPN. */
  autoDnsRecovery?: boolean;
  /** Runs one latency probe on meaningful connection/app lifecycle events only. */
  autoPingEnabled?: boolean;
  /** Keeps live traffic uninterrupted; automatic recovery never restarts core/TUN or changes DNS. */
  antiLagMode?: boolean;
  /** Reduces native metrics, recovery and health-check wakeups while preserving VPN protection. */
  batterySaverMode?: boolean;
  /** Defers disruptive recovery during active transfers and resumes it after the path is idle. */
  stabilityGuard?: boolean;
  killSwitch: boolean;
  startOnBoot: boolean;
  mtu: number;
  domainStrategy: RoutingDomainStrategy;
  dnsQueryStrategy: DnsQueryStrategy;
  enableFakeDns: boolean;
  /** Always restore FakeDNS answers through the Xray proxy when enabled. */
  fakeDnsAutoRestore?: boolean;
  fakeDnsPoolSize: 8192 | 16384 | 32768;
  enableSniffing: boolean;
  sniffingMode: SniffingMode;
  sniffingProtocols: Array<"http" | "tls" | "quic" | "fakedns">;
  enableDnsCache: boolean;
  parallelDnsQueries: boolean;
  bypassPrivateNetworks: boolean;
  allowBypass: boolean;
  shareProxyOnLan?: boolean;
  /** Exposes SOCKS5/HTTP inbounds alongside the Android TUN for trusted hotspot clients. */
  hotspotGatewayEnabled?: boolean;
  /** Enables UDP only for the Hotspot SOCKS5 inbound; absent values follow enableUdp. */
  hotspotGatewayUdpEnabled?: boolean;
  /** Optional LAN proxy authentication. The password is stored separately in Android Keystore. */
  hotspotGatewayAuthEnabled?: boolean;
  hotspotGatewayUsername?: string;
  /** LAN Gateway SOCKS5 listener port; leaves the app's default local proxy port unchanged. */
  hotspotGatewaySocksPort?: number;
  /** LAN Gateway HTTP/CONNECT listener port. */
  hotspotGatewayHttpPort?: number;
  enableUdp: boolean;
  quicMode: QuicMode;
  youtubeQuicEnabled: boolean;
  videoTransportMode?: VideoTransportMode;
  videoTurboSafe?: boolean;
  /** Dedicated web browsing acceleration without changing video policy. */
  webTurboMode?: WebTurboMode;
  /** Validates Mux, QUIC and Fragment combinations per connection without mutating saved settings. */
  transportSafetyGuard?: boolean;
  connectionIdleSeconds: ConnectionIdleSeconds;
  enableMux: boolean;
  muxConcurrency: number;
  fragmentPackets: FragmentPackets;
  /** Advanced Xray Freedom fragmentation preset; inactive while packets is off. */
  fragmentProfile?: FragmentProfile;
  fragmentLength: string;
  fragmentInterval: string;
  appRoutingMode: AppRoutingMode;
  /** Starts the VPN only while one of the selected apps is in the foreground. */
  appTriggerEnabled?: boolean;
  appTriggerGraceSeconds?: 10 | 15 | 30;
  appPackages: string[];
  wifiOverride?: NetworkSettingsOverride;
  mobileOverride?: NetworkSettingsOverride;
  subscriptionRefreshEnabled?: boolean;
  subscriptionRefreshIntervalMinutes?: 15 | 60 | 360 | 720;
  subscriptionRefreshWifiOnly?: boolean;
  /** Enables the native Android daily VPN on/off schedule. Minutes since midnight. */
  vpnScheduleEnabled?: boolean;
  vpnScheduleOnMinutes?: number;
  vpnScheduleOffMinutes?: number;
  pingUrl: string;
  pingExpectedStatus: number;
};

export type ConnectionStatus = {
  state: ConnectionState;
  stopPending: boolean;
  profileName: string;
  error: string;
  startedAt: number;
  downloadBytes: number;
  uploadBytes: number;
  downloadRate: number;
  uploadRate: number;
  totalDownloadBytes: number;
  totalUploadBytes: number;
  trafficSessionId: string;
  trafficSampledAt: number;
  trafficAvailable: boolean;
  /** True only after native has measured a complete interval between samples. */
  trafficRateReady: boolean;
  trafficSource:
    | "xray"
    | "xray-inbound"
    | "android-uid"
    | "device-total"
    | "unavailable";
  /** Monotonic native diagnostic log revision used to avoid redundant bridge reads. */
  logRevision: number;
};

/** App-side provenance for the active tunnel start request; native status does not infer this. */
export type ConnectionOrigin = {
  kind: "dna";
  dnaId: string;
  dnaName: string;
};

export type ConnectionLog = {
  id: string;
  timestamp: number;
  level: "info" | "warn" | "error";
  message: string;
};

export const DEFAULT_SETTINGS: VpnSettings = {
  theme: "light",
  accentTheme: "purple",
  autoStartOnConfigSelect: false,
  startupDestination: "home",
  mode: "vpn",
  connectionPreset: "compatibility",
  accessStrategy: "adaptive",
  autoOptimize: true,
  autoTuneNetwork: true,
  autoTunEnabled: true,
  dnsServer: "1.1.1.1",
  backupDnsServer: "8.8.8.8",
  dnsMode: "doh",
  dnsResolverPool: "none",
  communityDnsServers: [],
  dohUrl: "https://cloudflare-dns.com/dns-query",
  dotHost: "cloudflare-dns.com",
  dotPort: 853,
  dnsTimeoutMs: 2500,
  strictLeakProtection: true,
  ghostMode: false,
  ghostBlockStun: false,
  webrtcPrivacyGuard: false,
  blockIpv6Leaks: true,
  validateCertificates: true,
  tlsMinVersion: "1.2",
  // Favors IPv4 and a conservative MTU while still capturing IPv6, which avoids
  // common partial-video failures on servers without a working IPv6 egress.
  networkProfile: "compatibility",
  ipv6: true,
  ipStackMode: "auto",
  autoReconnect: true,
  autoNetworkSwitching: true,
  autoConnectionRecovery: true,
  autoDnsRecovery: true,
  autoPingEnabled: false,
  antiLagMode: true,
  batterySaverMode: true,
  stabilityGuard: true,
  killSwitch: false,
  startOnBoot: false,
  mtu: 1500,
  domainStrategy: "AsIs",
  dnsQueryStrategy: "UseIP",
  enableFakeDns: false,
  fakeDnsAutoRestore: true,
  fakeDnsPoolSize: 16384,
  enableSniffing: true,
  sniffingMode: "route-only",
  sniffingProtocols: ["http", "tls", "quic", "fakedns"],
  enableDnsCache: true,
  parallelDnsQueries: true,
  bypassPrivateNetworks: false,
  allowBypass: false,
  shareProxyOnLan: false,
  hotspotGatewayEnabled: false,
  hotspotGatewaySocksPort: 10808,
  hotspotGatewayHttpPort: 8080,
  enableUdp: true,
  quicMode: "force-tcp",
  youtubeQuicEnabled: true,
  videoTransportMode: "auto",
  videoTurboSafe: true,
  // Opt-in by default: automatic multiplexing can break some VLESS Reality
  // servers and should only be enabled after the user explicitly chooses it.
  webTurboMode: "off",
  transportSafetyGuard: true,
  connectionIdleSeconds: 300,
  enableMux: false,
  muxConcurrency: 8,
  fragmentPackets: "off",
  fragmentProfile: "custom",
  fragmentLength: "100-200",
  fragmentInterval: "10-20",
  appRoutingMode: "all",
  appTriggerEnabled: false,
  appTriggerGraceSeconds: 15,
  appPackages: [],
  wifiOverride: { enabled: false },
  mobileOverride: { enabled: false },
  subscriptionRefreshEnabled: false,
  subscriptionRefreshIntervalMinutes: 60,
  subscriptionRefreshWifiOnly: false,
  vpnScheduleEnabled: false,
  vpnScheduleOnMinutes: 8 * 60,
  vpnScheduleOffMinutes: 23 * 60,
  pingUrl: "https://www.google.com/gen_204",
  pingExpectedStatus: 204,
};

export const EMPTY_STATUS: ConnectionStatus = {
  state: "disconnected",
  stopPending: false,
  profileName: "",
  error: "",
  startedAt: 0,
  downloadBytes: 0,
  uploadBytes: 0,
  downloadRate: 0,
  uploadRate: 0,
  totalDownloadBytes: 0,
  totalUploadBytes: 0,
  trafficSessionId: "",
  trafficSampledAt: 0,
  trafficAvailable: false,
  trafficRateReady: false,
  trafficSource: "unavailable",
  logRevision: 0,
};
