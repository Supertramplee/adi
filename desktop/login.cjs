const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('platformLogin', {
  info: () => ipcRenderer.invoke('platform:login-info'),
  site: url => ipcRenderer.invoke('platform:site', url),
  enter: (target, options) => ipcRenderer.invoke('platform:login', target, options),
  cancel: () => ipcRenderer.invoke('platform:cancel-login'),
});
