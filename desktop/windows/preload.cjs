const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('baryo', {
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  importConfig: (text) => ipcRenderer.invoke('profiles:import', text),
  updateSubscription: (url) => ipcRenderer.invoke('subscription:update', url),
  start: (profile) => ipcRenderer.invoke('vpn:start', profile),
  stop: () => ipcRenderer.invoke('vpn:stop'),
  openLogs: () => ipcRenderer.invoke('app:openLogs'),
  onVpnEvent: (callback) => ipcRenderer.on('vpn:event', (_event, value) => callback(value)),
});
