const fs = require('fs');
const path = require('path');
const { getPasteKeyLabel } = require('./config');
const {
  copyFileToClipboard,
  checkMacAccessibility,
  openMacAccessibilitySettings
} = require('./platform/bridge');

const isMac = process.platform === 'darwin';

function isAllowedOutputFile(filePath, outputDir) {
  if (typeof filePath !== 'string' || !filePath || !outputDir) return false;
  if (!fs.existsSync(filePath) || !fs.existsSync(outputDir)) return false;
  try {
    const realRoot = fs.realpathSync(outputDir);
    const realFile = fs.realpathSync(filePath);
    return path.dirname(realFile) === realRoot && fs.statSync(realFile).isFile();
  } catch {
    return false;
  }
}

function registerConversionHandlers(ipcMain, converter) {
  ipcMain.handle('convert-clipboard', (_, options = {}) => {
    return converter.convertClipboard({
      fromHotkey: false,
      autoPaste: Boolean(options.autoPaste),
      openAfter: Boolean(options.openAfter)
    });
  });

  ipcMain.handle('convert-custom-text', (_, payload = {}) => {
    return converter.convertPayload(
      {
        text: payload.text || '',
        html: payload.html || '',
        images: Array.isArray(payload.images) ? payload.images : []
      },
      {
        autoPaste: false,
        openAfter: Boolean(payload.openAfter),
        source: 'playground'
      }
    );
  });
}

function registerFileHandlers(ipcMain, shell, store, getAppState, onStateChange) {
  ipcMain.handle('copy-history-file', async (_, filePath) => {
    if (!isAllowedOutputFile(filePath, store.outputDir)) {
      return { ok: false, message: '该文件不在输出目录内，或已被清理移动。' };
    }
    const res = await copyFileToClipboard(filePath);
    const pasteKey = getPasteKeyLabel();
    return {
      ok: Boolean(res.copied),
      message: res.copied
        ? `已将文件重新放入剪贴板，在聊天窗口按 ${pasteKey} 即可发送。`
        : `复制失败：${res.reason || '未知原因'}`
    };
  });

  ipcMain.handle('open-file', async (_, filePath) => {
    if (!isAllowedOutputFile(filePath, store.outputDir)) return false;
    await shell.openPath(filePath);
    return true;
  });

  ipcMain.handle('reveal-file', (_, filePath) => {
    if (!isAllowedOutputFile(filePath, store.outputDir)) return false;
    shell.showItemInFolder(filePath);
    return true;
  });

  ipcMain.handle('open-output-folder', async () => {
    await shell.openPath(store.outputDir);
    return true;
  });

  ipcMain.handle('clear-history', async () => {
    store.clearHistory();
    await onStateChange();
    return getAppState();
  });
}

function registerAccessibilityHandlers(ipcMain, systemPreferences, onStateChange) {
  ipcMain.handle('check-accessibility', async () => {
    const trusted = isMac ? await checkMacAccessibility() : true;
    await onStateChange();
    return trusted;
  });

  ipcMain.handle('request-accessibility', async () => {
    if (!isMac) return true;
    try {
      systemPreferences.isTrustedAccessibilityClient(true);
    } catch (err) {
      console.warn('[accessibility] 触发系统授权提示失败，继续打开设置页:', err.message);
    }
    await openMacAccessibilitySettings();
    const trusted = await checkMacAccessibility();
    await onStateChange();
    return trusted;
  });
}

function registerIpcHandlers({
  store,
  converter,
  getAppState,
  onSettingsChanged,
  onStateChange
}) {
  const { ipcMain, shell, systemPreferences } = require('electron');

  ipcMain.handle('get-state', () => getAppState());

  ipcMain.handle('update-settings', async (_, patch) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch || {});
    onSettingsChanged(prev, next);
    await onStateChange();
    return getAppState();
  });

  registerConversionHandlers(ipcMain, converter);
  registerFileHandlers(ipcMain, shell, store, getAppState, onStateChange);
  registerAccessibilityHandlers(ipcMain, systemPreferences, onStateChange);
}

module.exports = {
  registerIpcHandlers,
  isAllowedOutputFile
};
