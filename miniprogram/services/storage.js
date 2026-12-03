const {
  DEFAULT_SETTINGS,
  DEFAULT_REDACT_RULES,
  THEME_PRESETS,
  FONT_SCALE_OPTIONS,
  FILENAME_PATTERNS
} = require('../core/config');

const SETTINGS_KEY = 'miaotie_mp_settings_v1';
const HISTORY_KEY = 'miaotie_mp_history_v1';
const DRAFT_KEY = 'miaotie_mp_draft_v1';
const MAX_HISTORY = 30;

const VALID_FORMATS = new Set(['pdf', 'docx', 'png', 'md', 'txt']);
const VALID_THEMES = new Set(THEME_PRESETS.map((t) => t.id));
const VALID_SCALES = new Set(FONT_SCALE_OPTIONS.map((t) => t.value));
const VALID_PATTERNS = new Set(FILENAME_PATTERNS.map((t) => t.value));
const REDACT_KEYS = Object.keys(DEFAULT_REDACT_RULES);

function defaultSettings() {
  return {
    format: 'pdf',
    pdfStyle: 'mobile',
    theme: DEFAULT_SETTINGS.theme,
    fontScale: DEFAULT_SETTINGS.fontScale,
    showDocMeta: false,
    detectDialogue: true,
    headerText: '',
    watermarkText: '',
    filenamePattern: DEFAULT_SETTINGS.filenamePattern,
    filenamePrefix: DEFAULT_SETTINGS.filenamePrefix,
    redactEnabled: false,
    redactRules: { ...DEFAULT_REDACT_RULES },
    customRedactTerms: ''
  };
}

function mergeSettings(base, patch = {}) {
  const next = {
    ...base,
    redactRules: { ...DEFAULT_REDACT_RULES, ...(base.redactRules || {}) }
  };

  if (VALID_FORMATS.has(patch.format)) next.format = patch.format;
  if (patch.pdfStyle === 'mobile' || patch.pdfStyle === 'a4') next.pdfStyle = patch.pdfStyle;
  if (VALID_THEMES.has(patch.theme)) next.theme = patch.theme;
  if (VALID_SCALES.has(patch.fontScale)) next.fontScale = patch.fontScale;
  if (VALID_PATTERNS.has(patch.filenamePattern)) next.filenamePattern = patch.filenamePattern;

  if (typeof patch.showDocMeta === 'boolean') next.showDocMeta = patch.showDocMeta;
  if (typeof patch.detectDialogue === 'boolean') next.detectDialogue = patch.detectDialogue;
  if (typeof patch.redactEnabled === 'boolean') next.redactEnabled = patch.redactEnabled;

  if (typeof patch.headerText === 'string') next.headerText = patch.headerText.trim().slice(0, 40);
  if (typeof patch.watermarkText === 'string') next.watermarkText = patch.watermarkText.trim().slice(0, 24);
  if (typeof patch.filenamePrefix === 'string') next.filenamePrefix = patch.filenamePrefix.trim().slice(0, 16) || '秒贴';
  if (typeof patch.customRedactTerms === 'string') next.customRedactTerms = patch.customRedactTerms.slice(0, 1000);

  if (patch.redactRules && typeof patch.redactRules === 'object') {
    for (const key of REDACT_KEYS) {
      if (typeof patch.redactRules[key] === 'boolean') {
        next.redactRules[key] = patch.redactRules[key];
      }
    }
  }

  return next;
}

function getSettings() {
  try {
    const saved = wx.getStorageSync(SETTINGS_KEY);
    if (saved && typeof saved === 'object') {
      return mergeSettings(defaultSettings(), saved);
    }
  } catch {
    // ignore storage read errors
  }
  const init = defaultSettings();
  try {
    wx.setStorageSync(SETTINGS_KEY, init);
  } catch {
    // ignore storage write errors
  }
  return init;
}

function updateSettings(patch) {
  const next = mergeSettings(getSettings(), patch || {});
  try {
    wx.setStorageSync(SETTINGS_KEY, next);
  } catch {
    // ignore storage write errors
  }
  return next;
}

function resetSettings() {
  const fresh = defaultSettings();
  try {
    wx.setStorageSync(SETTINGS_KEY, fresh);
  } catch {
    // ignore storage write errors
  }
  return fresh;
}

function getHistory() {
  try {
    const list = wx.getStorageSync(HISTORY_KEY);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function addHistory(record) {
  const list = getHistory().filter((item) => item && item.id !== record.id);
  list.unshift(record);
  const kept = list.slice(0, MAX_HISTORY);
  const dropped = list.slice(MAX_HISTORY);

  // 清理淘汰记录对应的本地缓存文件，防止占用超过微信用户目录配额
  if (dropped.length && typeof wx !== 'undefined' && wx.getFileSystemManager) {
    const fs = wx.getFileSystemManager();
    for (const item of dropped) {
      if (item && item.filePath) {
        try {
          fs.unlinkSync(item.filePath);
        } catch {
          // ignore already deleted
        }
      }
    }
  }

  try {
    wx.setStorageSync(HISTORY_KEY, kept);
  } catch {
    // ignore
  }
  return kept;
}

function deleteHistoryItem(id) {
  const list = getHistory();
  const target = list.find((item) => item && item.id === id);
  const next = list.filter((item) => item && item.id !== id);
  if (target && target.filePath && typeof wx !== 'undefined' && wx.getFileSystemManager) {
    try {
      wx.getFileSystemManager().unlinkSync(target.filePath);
    } catch {
      // ignore
    }
  }
  try {
    wx.setStorageSync(HISTORY_KEY, next);
  } catch {
    // ignore
  }
  return next;
}

function clearHistory() {
  const list = getHistory();
  if (typeof wx !== 'undefined' && wx.getFileSystemManager) {
    const fs = wx.getFileSystemManager();
    for (const item of list) {
      if (item && item.filePath) {
        try {
          fs.unlinkSync(item.filePath);
        } catch {
          // ignore
        }
      }
    }
  }
  try {
    wx.setStorageSync(HISTORY_KEY, []);
  } catch {
    // ignore
  }
  return [];
}

function saveDraft(draft) {
  try {
    if (!draft || (!String(draft.text || '').trim() && !String(draft.customFileName || '').trim())) {
      wx.removeStorageSync(DRAFT_KEY);
      return;
    }
    wx.setStorageSync(DRAFT_KEY, {
      text: String(draft.text || '').slice(0, 100000),
      customFileName: String(draft.customFileName || '').slice(0, 64),
      updatedAt: Date.now()
    });
  } catch {
    // ignore
  }
}

function loadDraft() {
  try {
    const raw = wx.getStorageSync(DRAFT_KEY);
    return raw && typeof raw === 'object' ? raw : null;
  } catch {
    return null;
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (v) => String(v).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

module.exports = {
  getSettings,
  updateSettings,
  resetSettings,
  getHistory,
  addHistory,
  deleteHistoryItem,
  clearHistory,
  saveDraft,
  loadDraft,
  formatBytes,
  formatShortTime
};
