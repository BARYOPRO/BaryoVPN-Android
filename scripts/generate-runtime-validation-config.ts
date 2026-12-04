import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { buildXrayConfig } from '../lib/vpn/config-builder';
import type { ServerProfile, VpnSettings } from '../lib/vpn/types';

const host = process.env.BARYO_RUNTIME_HOST?.trim();
const uuid = process.env.BARYO_RUNTIME_UUID?.trim();
const port = Number(process.env.BARYO_RUNTIME_PORT ?? '443');
const serverName = process.env.BARYO_RUNTIME_SNI?.trim() || host;
if (!host || !uuid || !Number.isInteger(port) || port < 1 || port > 65535 || /example\.(com|net|org)$/i.test(host)) {
  throw new Error('Runtime validation requires BARYO_RUNTIME_HOST, BARYO_RUNTIME_UUID and a valid BARYO_RUNTIME_PORT; example domains are rejected.');
}

const profile: ServerProfile = {
  id: 'runtime-validation',
  name: 'Runtime validation',
  protocol: 'vless',
  host,
  port,
  createdAt: 0,
  updatedAt: 0,
  isDefault: true,
};

const settings: VpnSettings = {
  theme: 'system', startupDestination: 'home', mode: 'proxy', connectionPreset: 'compatibility', autoOptimize: true, dnsServer: '1.1.1.1', backupDnsServer: '8.8.8.8', dnsMode: 'custom', dohUrl: 'https://cloudflare-dns.com/dns-query', dotHost: 'cloudflare-dns.com', dotPort: 853, blockIpv6Leaks: true, validateCertificates: true, tlsMinVersion: '1.2', networkProfile: 'compatibility', ipv6: true,
  autoReconnect: true, startOnBoot: false, mtu: 1400, domainStrategy: 'AsIs', dnsQueryStrategy: 'UseIP', enableFakeDns: false, fakeDnsPoolSize: 16384,
  killSwitch: false,
  enableSniffing: true, sniffingMode: 'route-only', sniffingProtocols: ['http', 'tls', 'quic', 'fakedns'], enableDnsCache: true, parallelDnsQueries: true, bypassPrivateNetworks: true, allowBypass: false, enableUdp: true, quicMode: 'force-tcp', youtubeQuicEnabled: true, connectionIdleSeconds: 300, enableMux: false, muxConcurrency: 8, fragmentPackets: 'off', fragmentLength: '100-200', fragmentInterval: '10-20', appRoutingMode: 'all', appPackages: [], pingUrl: 'https://www.google.com/gen_204', pingExpectedStatus: 204,
};

const outbound = {
  tag: 'proxy', protocol: 'vless',
  settings: { vnext: [{ address: host, port, users: [{ id: uuid, encryption: 'none' }] }] },
  streamSettings: { network: 'tcp', security: 'tls', tlsSettings: { serverName } },
};

writeFileSync(resolve(process.cwd(), 'scripts', 'generated-runtime-validation-config.json'), buildXrayConfig(profile, outbound, settings));
