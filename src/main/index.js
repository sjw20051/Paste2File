/**
 * 模块名称：桌面应用程序主进程入口与生命周期管理模块
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：负责单实例互斥锁定、macOS 原生毛玻璃侧栏主窗口创建、深浅色外观同步、
 *           全局快捷键注册、剪贴板长文守卫调度、系统托盘初始化与开机自启管理。
 */

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, globalShortcut, nativeTheme } = require('electron');

const {
  APP_NAME,
  APP_SHORT_NAME,
  APP_VERSION,
  APP_DISPLAY_TITLE,
  APP_DEVELOPER_MODE,
  FORMAT_OPTIONS,
  APPEARANCE_OPTIONS,
  THEME_PRESETS,
  FONT_SCALE_OPTIONS,
  LINE_HEIGHT_OPTIONS,
  FILENAME_PATTERNS,
  SHORTCUT_PRESETS
} = require('./config');
const { AppStore } = require('./store');
const { createConversionService, readClipboardContent } = require('./converter');
const { createClipboardWatcher } = require('./clipboardWatcher');
const { createTrayController, resolveShortcutLabel } = require('./tray');
const { registerIpcHandlers } = require('./ipc');
const { collectDiagnostics } = require('./diagnostics');
const { cleanupOldFiles } = require('./export/fileExporter');
const { checkMacAccessibility } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

const runtime = {
  store: null,
  converter: null,
  watcher: null,
  trayController: null,
  mainWindow: null,
  isQuitting: false,
  hasShownHideHint: false,
  registeredShortcut: null,
  shortcutError: null
};

function pushToast(type, message) {
  if (runtime.mainWindow && !runtime.mainWindow.isDestroyed()) {
    runtime.mainWindow.webContents.send('toast', { type, message });
  }
}

function applyAppearance(appearance) {
  const mode = appearance === 'light' || appearance === 'dark' ? appearance : 'system';
  nativeTheme.themeSource = mode;
}

function getEffectiveColorScheme() {
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}

async function getAppState() {
  const settings = runtime.store.getSettings();
  const accessibilityTrusted = isMac ? await checkMacAccessibility() : true;
  return {
    appName: APP_NAME,
    appShortName: APP_SHORT_NAME,
    appVersion: APP_VERSION,
    appTitle: APP_DISPLAY_TITLE,
    developerMode: APP_DEVELOPER_MODE,
    platform: process.platform,
    isMac,
    effectiveColorScheme: getEffectiveColorScheme(),
    settings,
    formats: FORMAT_OPTIONS,
    appearances: APPEARANCE_OPTIONS,
    themes: THEME_PRESETS,
    fontScales: FONT_SCALE_OPTIONS,
    lineHeights: LINE_HEIGHT_OPTIONS,
    filenamePatterns: FILENAME_PATTERNS,
    templates: runtime.store.getTemplates(),
    shortcuts: SHORTCUT_PRESETS,
    registeredShortcut: runtime.registeredShortcut,
    shortcutError: runtime.shortcutError,
    shortcutLabel: resolveShortcutLabel(settings.shortcut),
    accessibilityTrusted,
    outputDir: runtime.store.outputDir,
    defaultOutputDir: runtime.store.defaultOutputDir,
    isCustomOutputDir: Boolean(settings.customOutputDir),
    history: runtime.store.getHistory(),
    stats: runtime.store.getStats()
  };
}

async function getDiagnosticsReport() {
  const settings = runtime.store.getSettings();
  const accessibilityTrusted = isMac ? await checkMacAccessibility() : true;
  return collectDiagnostics({
    outputDir: runtime.store.outputDir,
    registeredShortcut: runtime.registeredShortcut,
    shortcutLabel: resolveShortcutLabel(settings.shortcut),
    shortcutError: runtime.shortcutError,
    accessibilityTrusted,
    clipboardGuardEnabled: Boolean(settings.clipboardGuardEnabled),
    stats: runtime.store.getStats()
  });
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
      runtime.shortcutError = `快捷键 ${resolveShortcutLabel(shortcut)} 已被其他程序占用，请在系统设置中更换。`;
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

function handleSettingsChange(prev, next) {
  if (prev.shortcut !== next.shortcut) bindGlobalShortcut();
  if (prev.openAtLogin !== next.openAtLogin) applyLoginItem(next.openAtLogin);
  if (prev.appearance !== next.appearance) applyAppearance(next.appearance);
  if (prev.clipboardGuardEnabled !== next.clipboardGuardEnabled && runtime.watcher) {
    runtime.watcher.syncWithSettings();
  }
}

function createMainWindow() {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'icon.png');
  const winOptions = {
    width: 1180,
    height: 780,
    minWidth: 960,
    minHeight: 650,
    title: APP_DISPLAY_TITLE,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1014' : '#f3f4f6',
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  };

  if (isMac) {
    winOptions.titleBarStyle = 'hiddenInset';
    winOptions.trafficLightPosition = { x: 14, y: 15 };
  }

  const win = new BrowserWindow(winOptions);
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
      if (!runtime.hasShownHideHint && runtime.converter) {
        runtime.hasShownHideHint = true;
        const shortcutHint = resolveShortcutLabel(runtime.store.getSettings().shortcut);
        runtime.converter.notify(
          '秒贴已在后台常驻',
          isMac
            ? `窗口已收进顶部菜单栏「秒贴」，点图标或按 ${shortcutHint} 可随时唤出。`
            : `窗口已收进右下角系统托盘，点图标或按 ${shortcutHint} 可随时唤出。`
        );
      }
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
  if (runtime.watcher) runtime.watcher.stop();
  app.quit();
}

function bootstrapApp() {
  runtime.store = new AppStore(app.getPath('userData'));
  const initSettings = runtime.store.getSettings();
  applyAppearance(initSettings.appearance);
  if (!initSettings.customOutputDir) {
    cleanupOldFiles(runtime.store.defaultOutputDir, initSettings.cleanupDays);
  }

  runtime.converter = createConversionService({
    store: runtime.store,
    onToast: pushToast,
    onStateChange: syncUiState,
    onBeforeClipboardWrite: () => {
      if (runtime.watcher) runtime.watcher.suppressNext(3500);
    }
  });

  runtime.watcher = createClipboardWatcher({
    readClipboard: readClipboardContent,
    getSettings: () => runtime.store.getSettings(),
    getShortcutLabel: resolveShortcutLabel,
    onLongTextDetected: (event) => {
      runtime.converter.notify('秒贴长文守卫', event.message);
      pushToast('success', event.message);
    }
  });
  runtime.watcher.syncWithSettings();

  runtime.trayController = createTrayController({
    store: runtime.store,
    converter: runtime.converter,
    onShowWindow: showMainWindow,
    onQuit: quitApp,
    onSettingsChanged: handleSettingsChange,
    onStateChange: syncUiState,
    onToast: pushToast
  });

  registerIpcHandlers({
    store: runtime.store,
    converter: runtime.converter,
    getAppState,
    getDiagnostics: getDiagnosticsReport,
    getMainWindow: () => runtime.mainWindow,
    onSettingsChanged: handleSettingsChange,
    onStateChange: syncUiState,
    onBeforeClipboardWrite: () => {
      if (runtime.watcher) runtime.watcher.suppressNext(3500);
    }
  });

  nativeTheme.on('updated', () => {
    syncUiState();
  });

  runtime.trayController.init();
  bindGlobalShortcut();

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
    if (runtime.watcher) runtime.watcher.stop();
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    // 关闭主窗口后继续常驻系统托盘，保持全局热键实时响应
  });
}
