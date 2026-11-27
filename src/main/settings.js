const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  format: 'pdf', // 'pdf' | 'txt'
  pdfStyle: 'mobile', // 'mobile' | 'a4'
  detectDialogue: true,
  preserveRichFormat: true, // smart-preserve HTML tables & images from clipboard
  shortcut: 'CommandOrControl+Shift+V',
  autoPaste: true,
  cleanupDays: 7, // 7 | 30 | 0 (never)
  openAtLogin: false,
  showNotification: true
};

const ALLOWED_SHORTCUTS = [
  {
    value: 'CommandOrControl+Shift+V',
    macLabel: '⌘ + ⇧ + V',
    winLabel: 'Ctrl + Shift + V',
    desc: '默认推荐，顺手好记'
  },
  {
    value: 'CommandOrControl+Alt+V',
    macLabel: '⌘ + ⌥ + V',
    winLabel: 'Ctrl + Alt + V',
    desc: '如果其他软件占用了上面快捷键可选这个'
  },
  {
    value: 'Alt+Shift+V',
    macLabel: '⌥ + ⇧ + V',
    winLabel: 'Alt + Shift + V',
    desc: '左手单手可按，几乎不冲突'
  },
  {
    value: 'CommandOrControl+Shift+F',
    macLabel: '⌘ + ⇧ + F',
    winLabel: 'Ctrl + Shift + F',
    desc: 'F 代表 File（文件）'
  }
];

const MAX_HISTORY = 30;

class Store {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.settingsPath = path.join(userDataDir, 'settings.json');
    this.historyPath = path.join(userDataDir, 'history.json');
    this.outputDir = path.join(userDataDir, 'generated');
    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.mkdirSync(this.outputDir, { recursive: true });
    this.settings = this._loadSettings();
    this.history = this._loadHistory();
  }

  _loadSettings() {
    try {
      if (fs.existsSync(this.settingsPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
        return { ...DEFAULT_SETTINGS, ...parsed };
      }
    } catch (_) {
      // Fall back to defaults on corrupted file
    }
    return { ...DEFAULT_SETTINGS };
  }

  _saveSettings() {
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf8');
  }

  _loadHistory() {
    try {
      if (fs.existsSync(this.historyPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
        if (Array.isArray(parsed)) {
          return parsed.slice(0, MAX_HISTORY);
        }
      }
    } catch (_) {
      // Fall back to empty array
    }
    return [];
  }

  _saveHistory() {
    fs.writeFileSync(this.historyPath, JSON.stringify(this.history, null, 2), 'utf8');
  }

  getSettings() {
    return { ...this.settings };
  }

  updateSettings(patch) {
    const next = { ...this.settings };
    if (patch.format === 'pdf' || patch.format === 'txt') next.format = patch.format;
    if (patch.pdfStyle === 'mobile' || patch.pdfStyle === 'a4') next.pdfStyle = patch.pdfStyle;
    if (typeof patch.detectDialogue === 'boolean') next.detectDialogue = patch.detectDialogue;
    if (typeof patch.preserveRichFormat === 'boolean') next.preserveRichFormat = patch.preserveRichFormat;
    if (typeof patch.autoPaste === 'boolean') next.autoPaste = patch.autoPaste;
    if (typeof patch.openAtLogin === 'boolean') next.openAtLogin = patch.openAtLogin;
    if (typeof patch.showNotification === 'boolean') next.showNotification = patch.showNotification;
    if ([0, 7, 30].includes(Number(patch.cleanupDays))) next.cleanupDays = Number(patch.cleanupDays);
    if (ALLOWED_SHORTCUTS.some((s) => s.value === patch.shortcut)) next.shortcut = patch.shortcut;

    this.settings = next;
    this._saveSettings();
    return this.getSettings();
  }

  getHistory() {
    return this.history.map((item) => ({
      ...item,
      exists: fs.existsSync(item.filePath)
    }));
  }

  addHistory(entry) {
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY) {
      this.history = this.history.slice(0, MAX_HISTORY);
    }
    this._saveHistory();
    return this.getHistory();
  }

  clearHistory() {
    this.history = [];
    this._saveHistory();
    return [];
  }
}

module.exports = {
  Store,
  DEFAULT_SETTINGS,
  ALLOWED_SHORTCUTS
};
