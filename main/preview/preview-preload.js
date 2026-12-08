// The Print Preview window's bridge (3.7.1): the printers, and printing the
// document the preview shows.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('preview', {
  printers: () => ipcRenderer.invoke('preview:printers'),
  print: options => ipcRenderer.invoke('preview:print', options),
  printerSettings: () => ipcRenderer.invoke('preview:printerSettings'),
  close: () => ipcRenderer.invoke('preview:close'),
  onFile: handler => ipcRenderer.on('preview:file', (_event, url) => handler(url)),
});
