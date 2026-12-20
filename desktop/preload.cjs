const { contextBridge, ipcRenderer, webUtils } = require('electron');
const api = {};
for (const name of ['init', 'ready', 'list', 'read', 'release', 'open', 'folder', 'new', 'save', 'saveAs', 'attach', 'imageRoot', 'defaultApps', 'reveal', 'link', 'window', 'closed', 'print']) {
  api[name] = (...args) => ipcRenderer.invoke('mdreader:' + name, ...args);
}
api.dropFile = (file, asTab) => ipcRenderer.invoke('mdreader:drop', webUtils.getPathForFile(file), asTab);
api.onClosing = callback => ipcRenderer.on('mdreader:closing', () => callback());
api.onActivate = callback => ipcRenderer.on('mdreader:activate', (_event, id) => callback(id));
contextBridge.exposeInMainWorld('nativeMdReader', api);
