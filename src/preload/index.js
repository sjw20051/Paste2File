const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, callback) {
  const listener = (_, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

function extractDroppedPaths(fileList) {
  const paths = [];
  for (const file of Array.from(fileList || [])) {
    try {
      const p = webUtils && typeof webUtils.getPathForFile === 'function'
        ? webUtils.getPathForFile(file)
        : file.path;
      if (p) paths.push(p);
    } catch {
      if (file && file.path) paths.push(file.path);
    }
  }
  return paths;
}

contextBridge.exposeInMainWorld('desktopBridge', {
  getState: () => ipcRenderer.invoke('get-state'),
  getDiagnostics: () => ipcRenderer.invoke('get-diagnostics'),
  updateSettings: (patch) => ipcRenderer.invoke('update-settings', patch),
  resetSettings: () => ipcRenderer.invoke('reset-settings'),
  renderPreview: (payload) => ipcRenderer.invoke('render-preview', payload),
  readClipboardPreview: () => ipcRenderer.invoke('read-clipboard-preview'),
  convertClipboard: (options) => ipcRenderer.invoke('convert-clipboard', options),
  convertCustomText: (payload) => ipcRenderer.invoke('convert-custom-text', payload),
  saveAsCustomText: (payload) => ipcRenderer.invoke('save-as-custom-text', payload),
  importLocalFile: () => ipcRenderer.invoke('import-local-file'),
  importLocalImages: () => ipcRenderer.invoke('import-local-images'),
  readDroppedFiles: (fileList) => ipcRenderer.invoke('read-dropped-files', extractDroppedPaths(fileList)),
  selectBatchFiles: () => ipcRenderer.invoke('select-batch-files'),
  runBatchConvert: (payload) => ipcRenderer.invoke('run-batch-convert', payload),
  copyHistoryFile: (filePath) => ipcRenderer.invoke('copy-history-file', filePath),
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  revealFile: (filePath) => ipcRenderer.invoke('reveal-file', filePath),
  openOutputFolder: () => ipcRenderer.invoke('open-output-folder'),
  selectOutputFolder: () => ipcRenderer.invoke('select-output-folder'),
  deleteHistoryItem: (options) => ipcRenderer.invoke('delete-history-item', options),
  clearHistory: () => ipcRenderer.invoke('clear-history'),
  applyTemplate: (templateId) => ipcRenderer.invoke('apply-template', templateId),
  saveCustomTemplate: (payload) => ipcRenderer.invoke('save-custom-template', payload),
  deleteCustomTemplate: (templateId) => ipcRenderer.invoke('delete-custom-template', templateId),
  checkAccessibility: () => ipcRenderer.invoke('check-accessibility'),
  requestAccessibility: () => ipcRenderer.invoke('request-accessibility'),
  onStateUpdated: (callback) => subscribe('state-updated', callback),
  onToast: (callback) => subscribe('toast', callback),
  onBatchProgress: (callback) => subscribe('batch-progress', callback)
});
