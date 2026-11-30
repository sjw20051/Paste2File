const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, globalShortcut } = require('electron');

const { APP_DISPLAY_TITLE, SHORTCUT_PRESETS } = require('./config');
const { AppStore } = require('./store');
const { createConversionService } = require('./converter');
const { createTrayController, resolveShortcutLabel } = require('./tray');
const { registerIpcHandlers } = require('./ipc');
const { cleanupOldFiles } = require('./export/fileExporter');
const { checkMacAccessibility } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

const runtime = {
  store: null,
  converter: null,
  trayController: null,
  mainWindow: null,
  isQuitting: false,
  registeredShortcut: null,
  shortcutError: null
};

function pushToast(type, message) {
  if (runtime.mainWindow && !runtime.mainWindow.isDestroyed()) {
    runtime.mainWindow.webContents.send('toast', { type, message });
  }
}

async function getAppState() {
  const settings = runtime.store.getSettings();
  const accessibilityTrusted = isMac ? await checkMacAccessibility() : true;
  return {
    appTitle: APP_DISPLAY_TITLE,
    platform: process.platform,
    isMac,
    settings,
    shortcuts: SHORTCUT_PRESETS,
    registeredShortcut: runtime.registeredShortcut,
    shortcutError: runtime.shortcutError,
    shortcutLabel: resolveShortcutLabel(settings.shortcut),
    accessibilityTrusted,
    outputDir: runtime.store.outputDir,
    history: runtime.store.getHistory()
  };
}

async function syncUiState() {
  if (runtime.trayController) runtime.trayController.refresh();
  if (runtime.mainWindow && !runtime.mainWindow.isDestroyed()) {
    runtime.mainWindow.webContents.send('state-updated', await getAppState());
  }
}

function bindGlobalShortcut() {
  globalShortcut.unregisterAll();
  runtime.registeredShortcut = null;
  runtime.shortcutError = null;

  const shortcut = runtime.store.getSettings().shortcut;
  try {
    const ok = globalShortcut.register(shortcut, () => {
      runtime.converter.convertClipboard({ fromHotkey: true });
    });
    if (ok) {
      runtime.registeredShortcut = shortcut;
    } else {
      runtime.shortcutError = `快捷键 ${resolveShortcutLabel(shortcut)} 已被其他程序占用，请在设置中更换。`;
    }
  } catch (err) {
    runtime.shortcutError = `快捷键注册失败：${err.message}`;
  }
}

function isLaunchedHidden() {
  if (process.argv.includes('--hidden')) return true;
  if (isMac) {
    try {
      return Boolean(app.getLoginItemSettings().wasOpenedAsHidden);
    } catch {
      return false;
    }
  }
  return false;
}

function applyLoginItem(openAtLogin) {
  try {
    const enabled = Boolean(openAtLogin);
    app.setLoginItemSettings({
      openAtLogin: enabled,
      openAsHidden: true,
      args: isMac ? [] : (enabled ? ['--hidden'] : [])
    });
  } catch (err) {
    console.warn('[startup] 更新开机启动项失败:', err.message);
  }
}

function createMainWindow() {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'icon.png');
  const win = new BrowserWindow({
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
  runtime.mainWindow = win;

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  win.once('ready-to-show', () => {
    win.show();
    if (isMac && app.dock) app.dock.show();
  });

  win.on('close', (event) => {
    if (!runtime.isQuitting) {
      event.preventDefault();
      win.hide();
      if (isMac && app.dock) app.dock.hide();
    }
  });

  win.on('closed', () => {
    runtime.mainWindow = null;
  });
}

function showMainWindow() {
  if (!runtime.mainWindow || runtime.mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (runtime.mainWindow.isMinimized()) runtime.mainWindow.restore();
  runtime.mainWindow.show();
  runtime.mainWindow.focus();
  if (isMac && app.dock) app.dock.show();
}

function quitApp() {
  runtime.isQuitting = true;
  app.quit();
}

function bootstrapApp() {
  runtime.store = new AppStore(app.getPath('userData'));
  cleanupOldFiles(runtime.store.outputDir, runtime.store.getSettings().cleanupDays);

  runtime.converter = createConversionService({
    store: runtime.store,
    onToast: pushToast,
    onStateChange: syncUiState
  });

  runtime.trayController = createTrayController({
    store: runtime.store,
    converter: runtime.converter,
    onShowWindow: showMainWindow,
    onQuit: quitApp,
    onStateChange: syncUiState,
    onToast: pushToast
  });

  registerIpcHandlers({
    store: runtime.store,
    converter: runtime.converter,
    getAppState,
    onSettingsChanged: (prev, next) => {
      if (prev.shortcut !== next.shortcut) bindGlobalShortcut();
      if (prev.openAtLogin !== next.openAtLogin) applyLoginItem(next.openAtLogin);
    },
    onStateChange: syncUiState
  });

  runtime.trayController.init();
  bindGlobalShortcut();

  // 升级后幂等刷新一次开机启动参数（确保旧版已开启自启的 Windows 用户自动补齐 --hidden）
  if (runtime.store.getSettings().openAtLogin) {
    applyLoginItem(true);
  }

  if (isLaunchedHidden()) {
    if (isMac && app.dock) app.dock.hide();
  } else {
    createMainWindow();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showMainWindow);
  app.whenReady().then(bootstrapApp);
  app.on('activate', showMainWindow);

  app.on('before-quit', () => {
    runtime.isQuitting = true;
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    // 关闭设置窗口后保持常驻系统托盘
  });
}
