const fs = require('fs');
const path = require('path');
const {
  DEFAULT_SETTINGS,
  SHORTCUT_PRESETS,
  HISTORY_LIMIT,
  CLEANUP_DAY_OPTIONS
} = require('./config');

const VALID_SHORTCUTS = new Set(SHORTCUT_PRESETS.map((item) => item.value));

function readJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

class AppStore {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.settingsPath = path.join(userDataDir, 'settings.json');
    this.historyPath = path.join(userDataDir, 'history.json');
    this.outputDir = path.join(userDataDir, 'generated');

    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.mkdirSync(this.outputDir, { recursive: true });

    const savedSettings = readJsonSafe(this.settingsPath, {});
    this.settings = { ...DEFAULT_SETTINGS, ...savedSettings };

    const savedHistory = readJsonSafe(this.historyPath, []);
    this.history = Array.isArray(savedHistory) ? savedHistory.slice(0, HISTORY_LIMIT) : [];
  }

  getSettings() {
    return { ...this.settings };
  }

  updateSettings(patch = {}) {
    const next = { ...this.settings };

    if (patch.format === 'pdf' || patch.format === 'txt') {
      next.format = patch.format;
    }
    if (patch.pdfStyle === 'mobile' || patch.pdfStyle === 'a4') {
      next.pdfStyle = patch.pdfStyle;
    }
    if (typeof patch.detectDialogue === 'boolean') {
      next.detectDialogue = patch.detectDialogue;
    }
    if (typeof patch.preserveRichFormat === 'boolean') {
      next.preserveRichFormat = patch.preserveRichFormat;
    }
    if (typeof patch.autoPaste === 'boolean') {
      next.autoPaste = patch.autoPaste;
    }
    if (typeof patch.openAtLogin === 'boolean') {
      next.openAtLogin = patch.openAtLogin;
    }
    if (typeof patch.showNotification === 'boolean') {
      next.showNotification = patch.showNotification;
    }

    const days = Number(patch.cleanupDays);
    if (CLEANUP_DAY_OPTIONS.includes(days)) {
      next.cleanupDays = days;
    }
    if (VALID_SHORTCUTS.has(patch.shortcut)) {
      next.shortcut = patch.shortcut;
    }

    this.settings = next;
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf8');
    return this.getSettings();
  }

  getHistory() {
    return this.history.map((entry) => ({
      ...entry,
      exists: fs.existsSync(entry.filePath)
    }));
  }

  addHistory(entry) {
    this.history.unshift(entry);
    if (this.history.length > HISTORY_LIMIT) {
      this.history = this.history.slice(0, HISTORY_LIMIT);
    }
    fs.writeFileSync(this.historyPath, JSON.stringify(this.history, null, 2), 'utf8');
    return this.getHistory();
  }

  clearHistory() {
    this.history = [];
    fs.writeFileSync(this.historyPath, '[]', 'utf8');
    return [];
  }
}

module.exports = { AppStore };
