const { contextBridge } = require('electron');

// Expose minimal read-only platform metadata to the renderer if needed
contextBridge.exposeInMainWorld('__OFFLINE_DESKTOP__', {
  isElectron: true,
  platform: process.platform,
});
