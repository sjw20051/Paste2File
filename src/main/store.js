const fs = require('fs');
const path = require('path');
const {
  DEFAULT_SETTINGS,
  SHORTCUT_PRESETS,
  HISTORY_LIMIT,
  CLEANUP_DAY_OPTIONS
} = require('./config');

const VALID_SHORTCUTS = new Set(SHORTCUT_PRESETS.map((item) => item.value));
const BOOLEAN_SETTING_KEYS = [
  'detectDialogue',
  'preserveRichFormat',
  'autoPaste',
  'openAtLogin',
  'showNotification'
];

function readJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function mergeValidatedSettings(base, patch = {}) {
  const next = { ...base };

  if (patch.format === 'pdf' || patch.format === 'txt') {
    next.format = patch.format;
  }
  if (patch.pdfStyle === 'mobile' || patch.pdfStyle === 'a4') {
    next.pdfStyle = patch.pdfStyle;
  }
  for (const key of BOOLEAN_SETTING_KEYS) {
    if (typeof patch[key] === 'boolean') {
      next[key] = patch[key];
    }
  }

  const days = Number(patch.cleanupDays);
  if (CLEANUP_DAY_OPTIONS.includes(days)) {
    next.cleanupDays = days;
  }
  if (VALID_SHORTCUTS.has(patch.shortcut)) {
    next.shortcut = patch.shortcut;
  }
  return next;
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
    this.settings = mergeValidatedSettings(DEFAULT_SETTINGS, savedSettings);

    const savedHistory = readJsonSafe(this.historyPath, []);
    this.history = Array.isArray(savedHistory) ? savedHistory.slice(0, HISTORY_LIMIT) : [];
  }

  getSettings() {
    return { ...this.settings };
  }

  updateSettings(patch = {}) {
    this.settings = mergeValidatedSettings(this.settings, patch);
    writeJsonFile(this.settingsPath, this.settings);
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
    writeJsonFile(this.historyPath, this.history);
    return this.getHistory();
  }

  clearHistory() {
    this.history = [];
    writeJsonFile(this.historyPath, []);
    return [];
  }
}

module.exports = { AppStore };
