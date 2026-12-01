/**
 * 模块名称：本地配置持久化、模板管理与转换历史存储模块
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：负责用户偏好设置（含外观、PDF 精细参数、隐私脱敏规则与剪贴板守卫）的
 *           白名单校验与持久化、内置及自定义模板管理、历史转换记录维护与运行统计汇总。
 */

const fs = require('fs');
const path = require('path');
const {
  DEFAULT_REDACT_RULES,
  DEFAULT_SETTINGS,
  FORMAT_OPTIONS,
  APPEARANCE_OPTIONS,
  THEME_PRESETS,
  FONT_SCALE_OPTIONS,
  LINE_HEIGHT_OPTIONS,
  PDF_MARGIN_PRESETS,
  FILENAME_PATTERNS,
  BUILTIN_TEMPLATES,
  SHORTCUT_PRESETS,
  HISTORY_LIMIT,
  CUSTOM_TEMPLATE_LIMIT,
  CLEANUP_DAY_OPTIONS,
  GUARD_THRESHOLD_OPTIONS
} = require('./config');

const VALID_FORMATS = new Set(FORMAT_OPTIONS.map((item) => item.value));
const VALID_APPEARANCES = new Set(APPEARANCE_OPTIONS.map((item) => item.value));
const VALID_THEMES = new Set(THEME_PRESETS.map((item) => item.id));
const VALID_FONT_SCALES = new Set(FONT_SCALE_OPTIONS.map((item) => item.value));
const VALID_LINE_HEIGHTS = new Set(LINE_HEIGHT_OPTIONS.map((item) => item.value));
const VALID_MARGINS = new Set(Object.keys(PDF_MARGIN_PRESETS));
const VALID_PAGE_NUMBERS = new Set(['center', 'right', 'none']);
const VALID_PATTERNS = new Set(FILENAME_PATTERNS.map((item) => item.value));
const VALID_SHORTCUTS = new Set(SHORTCUT_PRESETS.map((item) => item.value));

const BOOLEAN_SETTING_KEYS = [
  'includeToc',
  'showDocMeta',
  'detectDialogue',
  'preserveRichFormat',
  'redactEnabled',
  'clipboardGuardEnabled',
  'autoPaste',
  'openAtLogin',
  'showNotification'
];

const REDACT_RULE_KEYS = Object.keys(DEFAULT_REDACT_RULES);

const TEMPLATE_SETTING_KEYS = [
  'format',
  'pdfStyle',
  'pdfOrientation',
  'pdfMargin',
  'pdfPageNumber',
  'theme',
  'fontScale',
  'lineHeight',
  'includeToc',
  'showDocMeta',
  'headerText',
  'watermarkText',
  'filenamePattern',
  'filenamePrefix',
  'detectDialogue',
  'preserveRichFormat',
  'redactEnabled'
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

function cloneDefaultSettings() {
  return {
    ...DEFAULT_SETTINGS,
    redactRules: { ...DEFAULT_REDACT_RULES }
  };
}

/**
 * 对增量或磁盘读取的设置字段执行白名单类型校验
 */
function mergeValidatedSettings(base, patch = {}) {
  const next = {
    ...base,
    redactRules: { ...DEFAULT_REDACT_RULES, ...(base.redactRules || {}) }
  };

  if (VALID_APPEARANCES.has(patch.appearance)) {
    next.appearance = patch.appearance;
  }
  if (VALID_FORMATS.has(patch.format)) {
    next.format = patch.format;
  }
  if (patch.pdfStyle === 'mobile' || patch.pdfStyle === 'a4') {
    next.pdfStyle = patch.pdfStyle;
  }
  if (patch.pdfOrientation === 'portrait' || patch.pdfOrientation === 'landscape') {
    next.pdfOrientation = patch.pdfOrientation;
  }
  if (VALID_MARGINS.has(patch.pdfMargin)) {
    next.pdfMargin = patch.pdfMargin;
  }
  if (VALID_PAGE_NUMBERS.has(patch.pdfPageNumber)) {
    next.pdfPageNumber = patch.pdfPageNumber;
  }
  if (VALID_THEMES.has(patch.theme)) {
    next.theme = patch.theme;
  }
  if (VALID_FONT_SCALES.has(patch.fontScale)) {
    next.fontScale = patch.fontScale;
  }
  if (VALID_LINE_HEIGHTS.has(patch.lineHeight)) {
    next.lineHeight = patch.lineHeight;
  }
  if (VALID_PATTERNS.has(patch.filenamePattern)) {
    next.filenamePattern = patch.filenamePattern;
  }
  if (typeof patch.headerText === 'string') {
    next.headerText = patch.headerText.trim().slice(0, 40);
  }
  if (typeof patch.watermarkText === 'string') {
    next.watermarkText = patch.watermarkText.trim().slice(0, 32);
  }
  if (typeof patch.filenamePrefix === 'string') {
    next.filenamePrefix = patch.filenamePrefix.trim().slice(0, 12) || '秒贴';
  }
  if (typeof patch.customRedactTerms === 'string') {
    next.customRedactTerms = patch.customRedactTerms.slice(0, 2000);
  }
  if (patch.redactRules && typeof patch.redactRules === 'object') {
    for (const key of REDACT_RULE_KEYS) {
      if (typeof patch.redactRules[key] === 'boolean') {
        next.redactRules[key] = patch.redactRules[key];
      }
    }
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
  const guardChars = Number(patch.clipboardGuardMinChars);
  if (GUARD_THRESHOLD_OPTIONS.includes(guardChars)) {
    next.clipboardGuardMinChars = guardChars;
  }
  if (typeof patch.customOutputDir === 'string') {
    const trimmedDir = patch.customOutputDir.trim().slice(0, 300);
    if (!trimmedDir) {
      next.customOutputDir = '';
    } else if (path.isAbsolute(trimmedDir) && trimmedDir !== path.parse(trimmedDir).root) {
      try {
        if (fs.existsSync(trimmedDir) && fs.statSync(trimmedDir).isDirectory()) {
          next.customOutputDir = trimmedDir;
        }
      } catch {
        // 忽略无效目录
      }
    }
  }
  if (VALID_SHORTCUTS.has(patch.shortcut)) {
    next.shortcut = patch.shortcut;
  }
  return next;
}

/**
 * 统计输出目录当前实际文件数与占用磁盘字节
 */
function measureOutputDir(outputDir) {
  if (!fs.existsSync(outputDir)) return { fileCount: 0, totalBytes: 0 };
  let fileCount = 0;
  let totalBytes = 0;
  for (const name of fs.readdirSync(outputDir)) {
    if (name.startsWith('.')) continue;
    try {
      const stat = fs.statSync(path.join(outputDir, name));
      if (stat.isFile()) {
        fileCount += 1;
        totalBytes += stat.size;
      }
    } catch {
      continue;
    }
  }
  return { fileCount, totalBytes };
}

class AppStore {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.settingsPath = path.join(userDataDir, 'settings.json');
    this.historyPath = path.join(userDataDir, 'history.json');
    this.templatesPath = path.join(userDataDir, 'templates.json');
    this.statsPath = path.join(userDataDir, 'stats.json');
    this.defaultOutputDir = path.join(userDataDir, 'generated');

    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.mkdirSync(this.defaultOutputDir, { recursive: true });

    const savedSettings = readJsonSafe(this.settingsPath, {});
    this.settings = mergeValidatedSettings(cloneDefaultSettings(), savedSettings);

    const savedHistory = readJsonSafe(this.historyPath, []);
    this.history = Array.isArray(savedHistory) ? savedHistory.slice(0, HISTORY_LIMIT) : [];

    const savedTemplates = readJsonSafe(this.templatesPath, []);
    this.customTemplates = Array.isArray(savedTemplates)
      ? savedTemplates.filter((t) => t && t.id && t.name && t.patch).slice(0, CUSTOM_TEMPLATE_LIMIT)
      : [];

    const defaultStats = {
      totalCount: this.history.length,
      totalChars: this.history.reduce((acc, item) => acc + (Number(item.charCount) || 0), 0),
      totalBytes: this.history.reduce((acc, item) => acc + (Number(item.sizeBytes) || 0), 0),
      byFormat: { pdf: 0, docx: 0, png: 0, html: 0, md: 0, txt: 0 },
      byMode: {}
    };
    const savedStats = readJsonSafe(this.statsPath, null);
    this.lifetimeStats = savedStats && typeof savedStats === 'object'
      ? {
          totalCount: Number(savedStats.totalCount) || 0,
          totalChars: Number(savedStats.totalChars) || 0,
          totalBytes: Number(savedStats.totalBytes) || 0,
          byFormat: {
            pdf: Number(savedStats.byFormat?.pdf) || 0,
            docx: Number(savedStats.byFormat?.docx) || 0,
            png: Number(savedStats.byFormat?.png) || 0,
            html: Number(savedStats.byFormat?.html) || 0,
            md: Number(savedStats.byFormat?.md) || 0,
            txt: Number(savedStats.byFormat?.txt) || 0
          },
          byMode: savedStats.byMode && typeof savedStats.byMode === 'object' ? { ...savedStats.byMode } : {}
        }
      : defaultStats;
  }

  get outputDir() {
    const custom = String(this.settings?.customOutputDir || '').trim();
    if (custom) {
      try {
        if (fs.existsSync(custom) && fs.statSync(custom).isDirectory()) {
          return custom;
        }
      } catch {
        // 自定义目录不可用时自动回退默认受管目录
      }
    }
    return this.defaultOutputDir;
  }

  getSettings() {
    return {
      ...this.settings,
      redactRules: { ...this.settings.redactRules }
    };
  }

  updateSettings(patch = {}) {
    this.settings = mergeValidatedSettings(this.settings, patch);
    writeJsonFile(this.settingsPath, this.settings);
    return this.getSettings();
  }

  resetSettings() {
    this.settings = cloneDefaultSettings();
    writeJsonFile(this.settingsPath, this.settings);
    return this.getSettings();
  }

  getHistory() {
    return this.history.map((entry) => ({
      ...entry,
      exists: Boolean(entry.filePath) && fs.existsSync(entry.filePath)
    }));
  }

  addHistory(entry) {
    this.history.unshift(entry);
    if (this.history.length > HISTORY_LIMIT) {
      this.history = this.history.slice(0, HISTORY_LIMIT);
    }
    writeJsonFile(this.historyPath, this.history);

    this.lifetimeStats.totalCount += 1;
    this.lifetimeStats.totalChars += Number(entry.charCount) || 0;
    this.lifetimeStats.totalBytes += Number(entry.sizeBytes) || 0;
    const fmt = VALID_FORMATS.has(entry.format) ? entry.format : 'pdf';
    this.lifetimeStats.byFormat[fmt] = (this.lifetimeStats.byFormat[fmt] || 0) + 1;
    if (entry.mode) {
      this.lifetimeStats.byMode[entry.mode] = (this.lifetimeStats.byMode[entry.mode] || 0) + 1;
    }
    writeJsonFile(this.statsPath, this.lifetimeStats);

    return this.getHistory();
  }

  updateHistoryItem(id, patch = {}) {
    const idx = this.history.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    this.history[idx] = {
      ...this.history[idx],
      ...patch,
      id: this.history[idx].id,
      updatedAt: new Date().toISOString()
    };
    // 将刚修改更新的记录提到顶部，方便快速取用
    const [updated] = this.history.splice(idx, 1);
    this.history.unshift(updated);
    writeJsonFile(this.historyPath, this.history);
    return updated;
  }

  deleteHistoryItem(id) {
    const idx = this.history.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    const [removed] = this.history.splice(idx, 1);
    writeJsonFile(this.historyPath, this.history);
    return removed;
  }

  clearHistory() {
    this.history = [];
    writeJsonFile(this.historyPath, []);
    return [];
  }

  getTemplates() {
    return [...BUILTIN_TEMPLATES, ...this.customTemplates];
  }

  saveCustomTemplate({ name, desc = '' } = {}) {
    const cleanName = String(name || '').trim().slice(0, 24);
    if (!cleanName) {
      throw new Error('模板名称不能为空');
    }
    const patch = {};
    for (const key of TEMPLATE_SETTING_KEYS) {
      patch[key] = this.settings[key];
    }

    const template = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      builtin: false,
      name: cleanName,
      badge: '自定义',
      desc: String(desc || '').trim().slice(0, 60) || '用户保存的个人排版参数组合',
      createdAt: new Date().toISOString(),
      patch
    };

    this.customTemplates.unshift(template);
    if (this.customTemplates.length > CUSTOM_TEMPLATE_LIMIT) {
      this.customTemplates = this.customTemplates.slice(0, CUSTOM_TEMPLATE_LIMIT);
    }
    writeJsonFile(this.templatesPath, this.customTemplates);
    return template;
  }

  deleteCustomTemplate(id) {
    const before = this.customTemplates.length;
    this.customTemplates = this.customTemplates.filter((item) => item.id !== id);
    if (this.customTemplates.length !== before) {
      writeJsonFile(this.templatesPath, this.customTemplates);
      return true;
    }
    return false;
  }

  applyTemplate(id) {
    const target = this.getTemplates().find((item) => item.id === id);
    if (!target) return null;
    return this.updateSettings(target.patch);
  }

  getStats() {
    const disk = measureOutputDir(this.outputDir);
    return {
      ...this.lifetimeStats,
      byFormat: { ...this.lifetimeStats.byFormat },
      byMode: { ...this.lifetimeStats.byMode },
      historyCount: this.history.length,
      diskFileCount: disk.fileCount,
      diskTotalBytes: disk.totalBytes
    };
  }
}

module.exports = {
  AppStore,
  mergeValidatedSettings,
  measureOutputDir
};
