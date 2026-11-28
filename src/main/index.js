const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, globalShortcut } = require('electron');

const { APP_DISPLAY_TITLE, SHORTCUT_PRESETS } = require('./config');
const { AppStore } = require('./store');
const { ConversionService } = require('./converter');
const { TrayController, resolveShortcutLabel } = require('./tray');
const { registerIpcHandlers } = require('./ipc');
const { cleanupOldFiles } = require('./export/fileExporter');
const { checkMacAccessibility } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

let store = null;
let converter = null;
let trayController = null;
let mainWindow = null;
let isQuitting = false;
let registeredShortcut = null;
let shortcutError = null;

function pushToast(type, message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('toast', { type, message });
  }
}

async function getAppState() {
  const settings = store.getSettings();
  const accessibilityTrusted = isMac ? await checkMacAccessibility() : true;
  return {
    appTitle: APP_DISPLAY_TITLE,
    platform: process.platform,
    isMac,
    settings,
    shortcuts: SHORTCUT_PRESETS,
    registeredShortcut,
    shortcutError,
    shortcutLabel: resolveShortcutLabel(settings.shortcut),
    accessibilityTrusted,
    outputDir: store.outputDir,
    history: store.getHistory()
  };
}

async function syncUiState() {
  if (trayController) trayController.refresh();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state-updated', await getAppState());
  }
}

function bindGlobalShortcut() {
  globalShortcut.unregisterAll();
  registeredShortcut = null;
  shortcutError = null;

  const shortcut = store.getSettings().shortcut;
  try {
    const ok = globalShortcut.register(shortcut, () => {
      converter.convertClipboard({ fromHotkey: true });
    });
    if (ok) {
      registeredShortcut = shortcut;
    } else {
      shortcutError = `快捷键 ${resolveShortcutLabel(shortcut)} 已被其他程序占用，请在设置中更换。`;
    }
  } catch (err) {
    shortcutError = `快捷键注册失败：${err.message}`;
  }
}

function applyLoginItem(openAtLogin) {
  try {
    app.setLoginItemSettings({ openAtLogin: Boolean(openAtLogin), openAsHidden: true });
  } catch {
    // 非打包开发态在部分系统下不允许写入开机启动项
  }
}

function createMainWindow() {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 820,
    height: 720,
    minWidth: 700,
    minHeight: 580,
    title: APP_DISPLAY_TITLE,
    backgroundColor: '#f5f7fa',
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isMac && app.dock) app.dock.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      if (isMac && app.dock) app.dock.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (isMac && app.dock) app.dock.show();
}

function quitApp() {
  isQuitting = true;
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showMainWindow);

  app.whenReady().then(() => {
    store = new AppStore(app.getPath('userData'));
    cleanupOldFiles(store.outputDir, store.getSettings().cleanupDays);

    converter = new ConversionService({
      store,
      onToast: pushToast,
      onStateChange: syncUiState
    });

    trayController = new TrayController({
      store,
      converter,
      onShowWindow: showMainWindow,
      onQuit: quitApp,
      onStateChange: syncUiState,
      onToast: pushToast
    });

    registerIpcHandlers({
      store,
      converter,
      getAppState,
      onSettingsChanged: (prev, next) => {
        if (prev.shortcut !== next.shortcut) bindGlobalShortcut();
        if (prev.openAtLogin !== next.openAtLogin) applyLoginItem(next.openAtLogin);
      },
      onStateChange: syncUiState
    });

    trayController.init();
    bindGlobalShortcut();
    createMainWindow();
  });

  app.on('activate', showMainWindow);

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    // 关闭设置窗口后保持常驻系统托盘
  });
}
