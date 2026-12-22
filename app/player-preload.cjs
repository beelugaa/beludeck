const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('deck', { on: (fn) => ipcRenderer.on('son', (_e, m) => fn(m)), tell: (m) => ipcRenderer.send('son', m) });
