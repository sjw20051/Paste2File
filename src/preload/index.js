const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('desktopBridge', {
  getState: () => ipcRenderer.invoke('get-state'),
  updateSettings: (patch) => ipcRenderer.invoke('update-settings', patch),
  convertClipboard: (options) => ipcRenderer.invoke('convert-clipboard', options),
  convertCustomText: (payload) => ipcRenderer.invoke('convert-custom-text', payload),
  copyHistoryFile: (filePath) => ipcRenderer.invoke('copy-history-file', filePath),
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  revealFile: (filePath) => ipcRenderer.invoke('reveal-file', filePath),
  openOutputFolder: () => ipcRenderer.invoke('open-output-folder'),
  clearHistory: () => ipcRenderer.invoke('clear-history'),
  checkAccessibility: () => ipcRenderer.invoke('check-accessibility'),
  requestAccessibility: () => ipcRenderer.invoke('request-accessibility'),
  openAccessibilitySettings: () => ipcRenderer.invoke('open-accessibility-settings'),
  onStateUpdated: (callback) => subscribe('state-updated', callback),
  onToast: (callback) => subscribe('toast', callback)
});
