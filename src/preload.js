const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getSchedule: (force = false) => ipcRenderer.invoke('schedule:get', force),
  adblockReady: () => ipcRenderer.invoke('adblock:ready'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  getBlockedCount: () => ipcRenderer.invoke('adblock:count'),
  onSchedule: (cb) => ipcRenderer.on('schedule:update', (_e, data) => cb(data)),
  onBlocked: (cb) => ipcRenderer.on('adblock:count', (_e, n) => cb(n)),
});
