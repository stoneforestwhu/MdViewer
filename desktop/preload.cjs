const { contextBridge, ipcRenderer, webUtils } = require('electron');
const api = {};
for (const name of ['init', 'ready', 'list', 'read', 'open', 'folder', 'new', 'save', 'saveAs', 'attach', 'imageRoot', 'defaultApps', 'reveal', 'link', 'window', 'closed', 'print']) {
  api[name] = (...args) => ipcRenderer.invoke('mdreader:' + name, ...args);
}
api.dropFile = file => ipcRenderer.invoke('mdreader:drop', webUtils.getPathForFile(file));
api.onClosing = callback => ipcRenderer.on('mdreader:closing', () => callback());
api.onIncoming = callback => ipcRenderer.on('mdreader:incoming', (_event, doc) => callback(doc));
contextBridge.exposeInMainWorld('nativeMdReader', api);
