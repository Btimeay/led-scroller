const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('led', {
  displays: () => ipcRenderer.invoke('displays'),
  start: s => ipcRenderer.invoke('start', s),
  stop: () => ipcRenderer.invoke('stop'),
  update: s => ipcRenderer.send('update', s),
  pause: () => ipcRenderer.send('pause'),
  sign: on => ipcRenderer.send('sign', on),
  licenceStatus: () => ipcRenderer.invoke('licence-status'),
  activate: key => ipcRenderer.invoke('licence-activate', key),
  onSettings: cb => ipcRenderer.on('settings', (e, s) => cb(s)),
  onState: cb => ipcRenderer.on('state', (e, running) => cb(running)),
  onPause: cb => ipcRenderer.on('pause', () => cb())
});
