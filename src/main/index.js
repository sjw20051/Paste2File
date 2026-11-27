const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  clipboard,
  Notification,
  ipcMain,
  shell,
  systemPreferences
} = require('electron');

const { Store, ALLOWED_SHORTCUTS } = require('./settings');
const { generateFileFromContent, cleanupOldFiles } = require('./fileGenerator');
const { stripHtmlTags } = require('./textParser');
const {
  copyFileToClipboard,
  copyFileAndPaste,
  checkMacAccessibility,
  openMacAccessibilitySettings
} = require('./platformBridge');

const isMac = process.platform === 'darwin';

let store = null;
let tray = null;
let mainWindow = null;
let isQuitting = false;
let isConverting = false;
let registeredShortcut = null;
let shortcutError = null;

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getShortcutDisplayLabel(shortcutValue) {
  const found = ALLOWED_SHORTCUTS.find((s) => s.value === shortcutValue);
  if (!found) return shortcutValue;
  return isMac ? found.macLabel : found.winLabel;
}

function getAssetPath(filename) {
  return path.join(__dirname, '..', '..', 'assets', filename);
}

function sendNotification(title, body) {
  const settings = store ? store.getSettings() : { showNotification: true };
  if (!settings.showNotification) return;
  if (Notification.isSupported()) {
    const n = new Notification({ title, body, silent: true });
    n.show();
  }
}

function sendToastToWindow(type, message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('toast', { type, message });
  }
}

async function buildAppState() {
  const settings = store.getSettings();
  const accessibilityTrusted = isMac ? await checkMacAccessibility() : true;
  return {
    platform: process.platform,
    isMac,
    settings,
    shortcuts: ALLOWED_SHORTCUTS,
    registeredShortcut,
    shortcutError,
    shortcutLabel: getShortcutDisplayLabel(settings.shortcut),
    accessibilityTrusted,
    outputDir: store.outputDir,
    history: store.getHistory()
  };
}

async function broadcastState() {
  rebuildTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed()) {
    const state = await buildAppState();
    mainWindow.webContents.send('state-updated', state);
  }
}

function registerConfiguredShortcut() {
  globalShortcut.unregisterAll();
  registeredShortcut = null;
  shortcutError = null;

  const shortcut = store.getSettings().shortcut;
  try {
    const ok = globalShortcut.register(shortcut, () => {
      handleConvertClipboard({ fromHotkey: true });
    });
    if (ok) {
      registeredShortcut = shortcut;
    } else {
      shortcutError = `快捷键 ${getShortcutDisplayLabel(shortcut)} 已被其他软件占用，请在设置中换一个快捷键。`;
    }
  } catch (err) {
    shortcutError = `快捷键注册失败：${err.message}`;
  }
}

function syncLoginItemSetting() {
  try {
    const { openAtLogin } = store.getSettings();
    app.setLoginItemSettings({
      openAtLogin: Boolean(openAtLogin),
      openAsHidden: true
    });
  } catch (_) {
    // Some dev environments disallow modifying login items
  }
}

function readClipboardPayload() {
  const text = clipboard.readText() || '';
  const html = clipboard.readHTML() || '';
  const images = [];
  try {
    const img = clipboard.readImage();
    if (img && !img.isEmpty()) {
      images.push(img.toDataURL());
    }
  } catch (_) {
    // Ignore unsupported image format
  }
  return { text, html, images };
}

async function handleConvertContent(payload, { autoPaste = false, openAfter = false, source = 'manual' } = {}) {
  const text = String(payload?.text || '');
  const html = String(payload?.html || '');
  const images = Array.isArray(payload?.images) ? payload.images.filter(Boolean) : [];
  const settings = store.getSettings();

  const hasText = Boolean(text.trim() || stripHtmlTags(html).trim());
  const hasImages = images.length > 0 || /<img[\s>]/i.test(html);

  if (!hasText && !hasImages) {
    const msg = source === 'hotkey'
      ? '剪贴板里没有检测到文字、表格或图片，请先复制内容再按快捷键。'
      : '内容为空，请先输入或粘贴文字、表格或图片。';
    sendNotification('没有可转换的内容', msg);
    sendToastToWindow('warn', msg);
    return { ok: false, reason: 'EMPTY_CONTENT', message: msg };
  }

  if (settings.format === 'txt' && !hasText && hasImages) {
    const msg = '剪贴板里是图片，TXT 纯文本不支持图片，请先切换到 PDF 格式再试。';
    sendNotification('TXT 格式不支持图片', msg);
    sendToastToWindow('warn', msg);
    return { ok: false, reason: 'IMAGE_NOT_SUPPORTED_IN_TXT', message: msg };
  }

  if (isConverting) {
    return { ok: false, reason: 'BUSY', message: '正在转换中，请稍候一秒...' };
  }

  isConverting = true;
  try {
    const generated = await generateFileFromContent(
      { text, html, images },
      store.outputDir,
      settings,
      new Date()
    );

    const plainForStats = text.trim() || stripHtmlTags(html).trim();
    const charCount = plainForStats.replace(/\s/g, '').length;
    const historyItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: generated.title,
      fileName: generated.fileName,
      filePath: generated.filePath,
      format: generated.format,
      pdfStyle: generated.pdfStyle || null,
      mode: generated.mode || null,
      charCount,
      sizeBytes: generated.sizeBytes,
      createdAt: new Date().toISOString(),
      previewText: plainForStats.replace(/\s+/g, ' ').slice(0, 90) || (hasImages ? '[图片文档]' : '')
    };
    store.addHistory(historyItem);

    cleanupOldFiles(store.outputDir, settings.cleanupDays);

    let bridgeResult = { ok: true, copied: false, pasted: false, accessibility: true, reason: null };
    if (!openAfter) {
      bridgeResult = await copyFileAndPaste(generated.filePath, {
        autoPaste: Boolean(autoPaste && settings.autoPaste)
      });
    } else {
      bridgeResult = await copyFileToClipboard(generated.filePath);
      await shell.openPath(generated.filePath);
    }

    const sizeText = formatBytes(generated.sizeBytes);
    const pasteKey = isMac ? 'Command + V' : 'Ctrl + V';
    const richHint = generated.mode === 'rich-html'
      ? '（已保留原表格/图文排版）'
      : generated.mode === 'image'
        ? '（图片已转为 PDF）'
        : '';
    let userMessage = '';

    if (openAfter) {
      userMessage = `已生成 ${generated.fileName}（${sizeText}）${richHint}，已打开预览并复制到剪贴板。`;
    } else if (bridgeResult.pasted) {
      userMessage = `已生成 ${generated.fileName}（${sizeText}）${richHint}并自动粘贴，按回车即可发送！`;
      sendNotification('已转为文件并粘贴', `${generated.fileName}（${sizeText}）`);
    } else if (bridgeResult.copied && bridgeResult.reason === 'NO_ACCESSIBILITY') {
      userMessage = `已生成 ${generated.fileName}（${sizeText}）${richHint}并放入剪贴板，请按一次 ${pasteKey} 粘贴（开启辅助功能后可自动粘贴）。`;
      sendNotification('文件已放进剪贴板', `请按一次 ${pasteKey} 粘贴 ${generated.fileName}`);
    } else if (bridgeResult.copied) {
      userMessage = `已生成 ${generated.fileName}（${sizeText}）${richHint}并放入剪贴板，按 ${pasteKey} 即可发给微信好友！`;
      sendNotification('文件已放进剪贴板', `${generated.fileName}（${sizeText}），按 ${pasteKey} 粘贴`);
    } else {
      userMessage = `文件已生成：${generated.fileName}，但写入剪贴板失败（${bridgeResult.reason || '未知原因'}）。`;
      sendNotification('文件已生成，但复制失败', userMessage);
    }

    sendToastToWindow(bridgeResult.copied || openAfter ? 'success' : 'error', userMessage);
    await broadcastState();

    return {
      ok: true,
      file: historyItem,
      bridge: bridgeResult,
      message: userMessage
    };
  } catch (err) {
    const errMsg = `转换失败：${err.message}`;
    sendNotification('转换出错', errMsg);
    sendToastToWindow('error', errMsg);
    return { ok: false, reason: 'ERROR', message: errMsg };
  } finally {
    isConverting = false;
  }
}

async function handleConvertClipboard({ fromHotkey = false, autoPaste = null, openAfter = false } = {}) {
  const payload = readClipboardPayload();
  const shouldAutoPaste = autoPaste !== null ? autoPaste : fromHotkey;
  return handleConvertContent(payload, {
    autoPaste: shouldAutoPaste,
    openAfter,
    source: fromHotkey ? 'hotkey' : 'clipboard'
  });
}

function createTrayIcon() {
  if (isMac) {
    const tplPath = getAssetPath('trayTemplate.png');
    if (fs.existsSync(tplPath)) {
      const img = nativeImage.createFromPath(tplPath);
      img.setTemplateImage(true);
      return img;
    }
  } else {
    const winIconPath = getAssetPath('tray-win.png');
    if (fs.existsSync(winIconPath)) {
      return nativeImage.createFromPath(winIconPath);
    }
  }
  const fallback = getAssetPath('icon.png');
  if (fs.existsSync(fallback)) {
    const img = nativeImage.createFromPath(fallback).resize({ width: 18, height: 18 });
    if (isMac) img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createEmpty();
}

function rebuildTrayMenu() {
  if (!tray || !store) return;
  const settings = store.getSettings();
  const shortcutLabel = getShortcutDisplayLabel(settings.shortcut);
  const recentItems = store.getHistory().slice(0, 5);

  const recentSubmenu = recentItems.length > 0
    ? recentItems.map((item) => ({
        label: `${item.format.toUpperCase()} · ${item.fileName} (${formatBytes(item.sizeBytes)})`,
        enabled: item.exists,
        click: async () => {
          const res = await copyFileToClipboard(item.filePath);
          const pasteKey = isMac ? 'Command + V' : 'Ctrl + V';
          if (res.copied) {
            sendNotification('已重新复制文件', `${item.fileName}，按 ${pasteKey} 粘贴发送`);
            sendToastToWindow('success', `已重新复制 ${item.fileName} 到剪贴板`);
          }
        }
      }))
    : [{ label: '暂无转换记录', enabled: false }];

  const menu = Menu.buildFromTemplate([
    {
      label: `⚡ 立即转换剪贴板内容 (${shortcutLabel})`,
      click: () => handleConvertClipboard({ fromHotkey: false, autoPaste: false })
    },
    { type: 'separator' },
    {
      label: '输出文件格式',
      submenu: [
        {
          label: 'PDF 文档（推荐 · 支持表格与图片）',
          type: 'radio',
          checked: settings.format === 'pdf',
          click: async () => {
            store.updateSettings({ format: 'pdf' });
            await broadcastState();
          }
        },
        {
          label: 'TXT 纯文本（最轻快 · 方便复制）',
          type: 'radio',
          checked: settings.format === 'txt',
          click: async () => {
            store.updateSettings({ format: 'txt' });
            await broadcastState();
          }
        }
      ]
    },
    {
      label: 'PDF 排版风格',
      submenu: [
        {
          label: '手机易读版（大字号 · 适合手机微信）',
          type: 'radio',
          checked: settings.pdfStyle === 'mobile',
          click: async () => {
            store.updateSettings({ pdfStyle: 'mobile' });
            await broadcastState();
          }
        },
        {
          label: '标准文档 A4 版（适合宽表格与打印）',
          type: 'radio',
          checked: settings.pdfStyle === 'a4',
          click: async () => {
            store.updateSettings({ pdfStyle: 'a4' });
            await broadcastState();
          }
        }
      ]
    },
    {
      label: '智能保留富文本表格与图片',
      type: 'checkbox',
      checked: settings.preserveRichFormat,
      click: async (menuItem) => {
        store.updateSettings({ preserveRichFormat: menuItem.checked });
        await broadcastState();
      }
    },
    {
      label: '按快捷键后自动粘贴到当前窗口',
      type: 'checkbox',
      checked: settings.autoPaste,
      click: async (menuItem) => {
        store.updateSettings({ autoPaste: menuItem.checked });
        await broadcastState();
      }
    },
    { type: 'separator' },
    {
      label: '最近转换的文件（点一下重复制）',
      submenu: recentSubmenu
    },
    {
      label: '打开主界面与设置...',
      click: () => showMainWindow()
    },
    {
      label: '打开文件保存目录',
      click: () => shell.openPath(store.outputDir)
    },
    { type: 'separator' },
    {
      label: '退出 Paste2File',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(menu);
  tray.setToolTip(`Paste2File 长文转文件助手（${shortcutLabel}）`);
}

function createTray() {
  const icon = createTrayIcon();
  tray = new Tray(icon);
  if (isMac && icon.isEmpty()) {
    tray.setTitle('P2F');
  }
  rebuildTrayMenu();

  if (!isMac) {
    tray.on('double-click', () => showMainWindow());
  }
}

function createMainWindow() {
  const iconPath = getAssetPath('icon.png');
  mainWindow = new BrowserWindow({
    width: 820,
    height: 720,
    minWidth: 700,
    minHeight: 580,
    title: 'Paste2File · 长文转文件助手',
    backgroundColor: '#f5f7fa',
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isMac && app.dock) {
      app.dock.show();
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      if (isMac && app.dock) {
        app.dock.hide();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (isMac && app.dock) {
      app.dock.show();
    }
  }
}

function setupIpc() {
  ipcMain.handle('get-state', async () => buildAppState());

  ipcMain.handle('update-settings', async (_, patch) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch || {});
    if (prev.shortcut !== next.shortcut) {
      registerConfiguredShortcut();
    }
    if (prev.openAtLogin !== next.openAtLogin) {
      syncLoginItemSetting();
    }
    await broadcastState();
    return buildAppState();
  });

  ipcMain.handle('convert-clipboard', async (_, options = {}) => {
    return handleConvertClipboard({
      fromHotkey: false,
      autoPaste: Boolean(options.autoPaste),
      openAfter: Boolean(options.openAfter)
    });
  });

  ipcMain.handle('convert-custom-text', async (_, payload = {}) => {
    return handleConvertContent(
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

  ipcMain.handle('copy-history-file', async (_, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) {
      return { ok: false, message: '该文件已被删除或移动。' };
    }
    const res = await copyFileToClipboard(filePath);
    const pasteKey = isMac ? 'Command + V' : 'Ctrl + V';
    return {
      ok: Boolean(res.copied),
      message: res.copied
        ? `已将文件重新放入剪贴板，去微信按 ${pasteKey} 即可发送！`
        : `复制失败：${res.reason || '未知原因'}`
    };
  });

  ipcMain.handle('open-file', async (_, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return false;
    await shell.openPath(filePath);
    return true;
  });

  ipcMain.handle('reveal-file', async (_, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return false;
    shell.showItemInFolder(filePath);
    return true;
  });

  ipcMain.handle('open-output-folder', async () => {
    await shell.openPath(store.outputDir);
    return true;
  });

  ipcMain.handle('clear-history', async () => {
    store.clearHistory();
    await broadcastState();
    return buildAppState();
  });

  ipcMain.handle('check-accessibility', async () => {
    const trusted = isMac ? await checkMacAccessibility() : true;
    await broadcastState();
    return trusted;
  });

  ipcMain.handle('request-accessibility', async () => {
    if (!isMac) return true;
    try {
      systemPreferences.isTrustedAccessibilityClient(true);
    } catch (_) {
      // Ignore prompt errors
    }
    await openMacAccessibilitySettings();
    const trusted = await checkMacAccessibility();
    await broadcastState();
    return trusted;
  });

  ipcMain.handle('open-accessibility-settings', async () => {
    await openMacAccessibilitySettings();
    return true;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(() => {
    store = new Store(app.getPath('userData'));
    cleanupOldFiles(store.outputDir, store.getSettings().cleanupDays);
    setupIpc();
    createTray();
    registerConfiguredShortcut();
    createMainWindow();
  });

  app.on('activate', () => {
    showMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    // Keep alive in system tray / menu bar on both macOS and Windows
  });
}
