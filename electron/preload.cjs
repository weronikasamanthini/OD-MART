const { contextBridge, ipcRenderer } = require('electron');

// Expose minimal read-only platform metadata to the renderer
contextBridge.exposeInMainWorld('__OFFLINE_DESKTOP__', {
  isElectron: true,
  platform: process.platform,
});

// Expose safe offline patch-update bridge (keeps contextIsolation: true & nodeIntegration: false)
contextBridge.exposeInMainWorld('ODMartOfflinePatch', {
  isAvailable: () => true,
  getPlatform: () => 'windows',
  getStatus: () => ipcRenderer.invoke('odmart-patch:get-status'),
  pickAndApplyPatch: () => ipcRenderer.invoke('odmart-patch:pick-and-apply'),
  resetPatch: () => ipcRenderer.invoke('odmart-patch:reset'),
});
