const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const https = require('node:https');
const { spawn } = require('node:child_process');
const { parseConfigInput } = require('./parser.cjs');
const { parseSubscriptionPayload } = require('./subscriptions.cjs');
const { buildXrayConfig } = require('./config-builder.cjs');

let win;
let xray = null;
const dataPath = () => path.join(app.getPath('userData'), 'profiles.json');
const readProfiles = () => { try { return JSON.parse(fs.readFileSync(dataPath(), 'utf8')); } catch { return []; } };
const saveProfiles = (profiles) => fs.writeFileSync(dataPath(), JSON.stringify(profiles, null, 2), 'utf8');
async function fetchText(url) {
  const response = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'BaryoVPN/4.4.63 Windows x64', Accept: 'text/plain, application/json, application/yaml, text/yaml, */*', 'Accept-Encoding': 'identity' }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Subscription server returned HTTP ${response.status}.`);
  const body = await response.text();
  if (Buffer.byteLength(body, 'utf8') > 2 * 1024 * 1024) throw new Error('Subscription is larger than the 2 MB safety limit.');
  return body;
}
function profileView(item, changeState = 'new') { return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, name: item.name || `${item.protocol.toUpperCase()} · ${item.host}`, description: item.description || '', protocol: item.protocol, host: item.host, port: item.port, outbound: item.outbound, changeState, createdAt: Date.now() }; }
function settings() { return { mode: 'vpn', strictLeakProtection: true, validateCertificates: true, tlsMinVersion: '1.2', ipv6: false, ipStackMode: 'ipv4', dnsMode: 'doh', dohUrl: 'https://cloudflare-dns.com/dns-query', dotHost: 'cloudflare-dns.com', dotPort: 853, dnsServer: '1.1.1.1', backupDnsServer: '9.9.9.9', dnsQueryStrategy: 'UseIPv4', mtu: 1400, enableUdp: true, enableMux: false, muxConcurrency: 8, enableSniffing: true, sniffingMode: 'route-only', sniffingProtocols: ['http', 'tls', 'quic'], enableFakeDns: false, fakeDnsAutoRestore: true, enableDnsCache: true, parallelDnsQueries: true, domainStrategy: 'IPIfNonMatch', connectionIdleSeconds: 300, autoOptimize: true, autoTuneNetwork: true, autoTunEnabled: true, accessStrategy: 'adaptive', networkProfile: 'compatibility', videoTransportMode: 'tcp', quicMode: 'force-tcp', videoTurboSafe: false, youtubeQuicEnabled: false, fragmentPackets: 'off', shareProxyOnLan: false, bypassPrivateNetworks: false, blockIpv6Leaks: true, killSwitch: true, allowBypass: false, appRoutingMode: 'all', appPackages: [] }; }
function stopXray() { if (xray) { xray.kill(); xray = null; } return { state: 'disconnected' }; }
function startXray(profile) {
  stopXray();
  const config = buildXrayConfig(profile, profile.outbound, settings());
  const dir = app.getPath('userData'); const configPath = path.join(dir, 'xray-config.json'); fs.writeFileSync(configPath, config, 'utf8');
  const binary = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked', 'vendor', 'xray', 'xray.exe') : path.join(__dirname, 'vendor', 'xray', 'xray.exe');
  xray = spawn(binary, ['run', '-c', configPath], { cwd: dir, windowsHide: true });
  let error = ''; xray.stderr.on('data', (chunk) => { error += chunk.toString(); });
  xray.on('exit', (code) => { xray = null; if (win && code) win.webContents.send('vpn:event', { state: 'error', error: error.slice(-600) || `Xray exited with code ${code}.` }); });
  return { state: 'connecting', profileName: profile.name };
}
function createWindow() { win = new BrowserWindow({ width: 1180, height: 780, minWidth: 900, minHeight: 620, backgroundColor: '#090B16', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false } }); win.loadFile('index.html'); }
app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); }); });
app.on('window-all-closed', () => { stopXray(); if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('profiles:list', () => readProfiles());
ipcMain.handle('profiles:import', (_event, text) => { const parsed = parseConfigInput(text); const current = readProfiles(); const next = parsed.map((item) => profileView(item, current.some((p) => p.protocol === item.protocol && p.host.toLowerCase() === item.host.toLowerCase() && p.port === item.port) ? 'updated' : 'new')); saveProfiles([...next, ...current]); return readProfiles(); });
ipcMain.handle('subscription:update', async (_event, url) => { const parsed = parseSubscriptionPayload(await fetchText(url)); const current = readProfiles(); const next = parsed.profiles.map((item) => { const old = current.find((p) => p.protocol === item.protocol && p.host.toLowerCase() === item.host.toLowerCase() && p.port === item.port); const technical = old && JSON.stringify(old.outbound) !== JSON.stringify(item.outbound); const metadata = old && (String(old.name).trim().toLowerCase() !== String(item.name || '').trim().toLowerCase() || String(old.description || '').trim().toLowerCase() !== String(item.description || '').trim().toLowerCase()); return profileView(item, !old ? 'new' : technical || metadata ? 'updated' : undefined); }); saveProfiles(next); return next; });
ipcMain.handle('vpn:start', (_event, profile) => startXray(profile));
ipcMain.handle('vpn:stop', () => stopXray());
ipcMain.handle('app:openLogs', () => dialog.showMessageBox(win, { type: 'info', title: 'BaryoVPN', message: 'Xray logs are stored in the application data directory.' }));
