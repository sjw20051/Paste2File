const fs = require('fs');
const { ipcMain, shell, systemPreferences } = require('electron');
const { getPasteKeyLabel } = require('./config');
const {
  copyFileToClipboard,
  checkMacAccessibility,
  openMacAccessibilitySettings
} = require('./platform/bridge');

const isMac = process.platform === 'darwin';

function hasLocalFile(filePath) {
  return Boolean(filePath && fs.existsSync(filePath));
}

function registerConversionHandlers(converter) {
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

function registerFileHandlers(store, getAppState, onStateChange) {
  ipcMain.handle('copy-history-file', async (_, filePath) => {
    if (!hasLocalFile(filePath)) {
      return { ok: false, message: '该文件已被清理或移动。' };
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
    if (!hasLocalFile(filePath)) return false;
    await shell.openPath(filePath);
    return true;
  });

  ipcMain.handle('reveal-file', (_, filePath) => {
    if (!hasLocalFile(filePath)) return false;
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

function registerAccessibilityHandlers(onStateChange) {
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
  ipcMain.handle('get-state', () => getAppState());

  ipcMain.handle('update-settings', async (_, patch) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch || {});
    onSettingsChanged(prev, next);
    await onStateChange();
    return getAppState();
  });

  registerConversionHandlers(converter);
  registerFileHandlers(store, getAppState, onStateChange);
  registerAccessibilityHandlers(onStateChange);
}

module.exports = { registerIpcHandlers };
