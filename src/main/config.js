const APP_NAME = '长文智能转档软件';
const APP_VERSION = 'V1.2';
const APP_DISPLAY_TITLE = `${APP_NAME} ${APP_VERSION}`;

const DEFAULT_SETTINGS = Object.freeze({
  format: 'pdf',
  pdfStyle: 'mobile',
  detectDialogue: true,
  preserveRichFormat: true,
  shortcut: 'CommandOrControl+Shift+V',
  autoPaste: true,
  cleanupDays: 7,
  openAtLogin: false,
  showNotification: true
});

const SHORTCUT_PRESETS = Object.freeze([
  {
    value: 'CommandOrControl+Shift+V',
    macLabel: '⌘ + ⇧ + V',
    winLabel: 'Ctrl + Shift + V',
    desc: '默认推荐，顺手不易误触'
  },
  {
    value: 'CommandOrControl+Alt+V',
    macLabel: '⌘ + ⌥ + V',
    winLabel: 'Ctrl + Alt + V',
    desc: '若与其他软件冲突可切换此项'
  },
  {
    value: 'Alt+Shift+V',
    macLabel: '⌥ + ⇧ + V',
    winLabel: 'Alt + Shift + V',
    desc: '左手单手可按，几乎无冲突'
  },
  {
    value: 'CommandOrControl+Shift+F',
    macLabel: '⌘ + ⇧ + F',
    winLabel: 'Ctrl + Shift + F',
    desc: 'F 代表 File（文件）'
  }
]);

const PDF_PAGE_PROFILES = Object.freeze({
  mobile: {
    windowWidth: 520,
    pageSize: { width: 5.2, height: 8.4 },
    margins: { top: 0.32, bottom: 0.44, left: 0.3, right: 0.3 }
  },
  a4: {
    windowWidth: 820,
    pageSize: 'A4',
    margins: { top: 0.55, bottom: 0.62, left: 0.55, right: 0.55 }
  }
});

const HISTORY_LIMIT = 30;
const CLEANUP_DAY_OPTIONS = [0, 7, 30];

function getPasteKeyLabel(platform = process.platform) {
  return platform === 'darwin' ? 'Command + V' : 'Ctrl + V';
}

module.exports = {
  APP_NAME,
  APP_VERSION,
  APP_DISPLAY_TITLE,
  DEFAULT_SETTINGS,
  SHORTCUT_PRESETS,
  PDF_PAGE_PROFILES,
  HISTORY_LIMIT,
  CLEANUP_DAY_OPTIONS,
  getPasteKeyLabel
};
