const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('nexusDesktop', {
  platform: process.platform,
  arch: process.arch,
  electronVersion: process.versions.electron,
  catalinaCompatible: true,
});
