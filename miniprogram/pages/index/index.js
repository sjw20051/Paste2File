const { THEME_PRESETS } = require('../../core/config');
const { analyzeContent } = require('../../core/analyzer');
const {
  getSettings,
  updateSettings,
  addHistory,
  saveDraft,
  loadDraft,
  formatBytes
} = require('../../services/storage');
const {
  exportDocument,
  previewExportedFile,
  shareExportedFile,
  importLocalChatFile
} = require('../../services/exporter');
const { SAMPLES } = require('../../services/samples');

const MP_FORMATS = [
  { value: 'pdf', label: 'PDF', desc: '离线分页文档，适合阅读与转发' },
  { value: 'docx', label: 'Word', desc: '标准 .docx，可直接二次编辑' },
  { value: 'png', label: '长图', desc: '高清长图，适合微信直接看图' },
  { value: 'md', label: 'MD', desc: '标准 Markdown 文稿' },
  { value: 'txt', label: 'TXT', desc: 'UTF-8 BOM 纯文本防乱码' }
];

const MODE_LABELS = {
  dialogue: '多轮对话',
  'rich-html': '图文表格',
  markdown: '结构长文',
  image: '图片转档',
  text: '纯文本',
  empty: '待输入'
};

Page({
  data: {
    text: '',
    customFileName: '',
    images: [],
    settings: getSettings(),
    formatOptions: MP_FORMATS,
    themes: THEME_PRESETS,
    activeFormatDesc: MP_FORMATS[0].desc,
    activeThemeName: THEME_PRESETS[0].name,
    charCountText: '0 字',
    modeLabel: '待输入',
    estimatedPages: 0,
    redactHits: 0,
    busy: false,
    lastRecord: null
  },

  canvasNode: null,
  draftTimer: null,

  onLoad() {
    const draft = loadDraft();
    if (draft && (draft.text || draft.customFileName)) {
      this.setData({
        text: draft.text || '',
        customFileName: draft.customFileName || ''
      });
    }
    this.syncSettingsAndAnalysis();
  },

  onReady() {
    this.initCanvas();
  },

  onShow() {
    const app = getApp();
    if (app && app.globalData && app.globalData.pendingDraft) {
      const pending = app.globalData.pendingDraft;
      app.globalData.pendingDraft = null;
      this.setData({
        text: pending.text || '',
        customFileName: pending.customFileName || ''
      });
      if (pending.format) {
        updateSettings({ format: pending.format });
      }
      saveDraft({ text: pending.text || '', customFileName: pending.customFileName || '' });
    }
    this.syncSettingsAndAnalysis();
  },

  initCanvas() {
    wx.createSelectorQuery()
      .in(this)
      .select('#renderCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (res && res[0] && res[0].node) {
          this.canvasNode = res[0].node;
        }
      });
  },

  ensureCanvas() {
    if (this.canvasNode) return Promise.resolve(this.canvasNode);
    return new Promise((resolve) => {
      wx.createSelectorQuery()
        .in(this)
        .select('#renderCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          this.canvasNode = res && res[0] && res[0].node ? res[0].node : null;
          resolve(this.canvasNode);
        });
    });
  },

  syncSettingsAndAnalysis() {
    const settings = getSettings();
    const fmt = MP_FORMATS.find((f) => f.value === settings.format) || MP_FORMATS[0];
    const theme = THEME_PRESETS.find((t) => t.id === settings.theme) || THEME_PRESETS[0];
    const analysis = analyzeContent(
      { text: this.data.text, html: '', images: this.data.images },
      settings
    );
    const imgPart = this.data.images.length ? ` · ${this.data.images.length} 图` : '';
    this.setData({
      settings,
      activeFormatDesc: fmt.desc,
      activeThemeName: theme.name,
      charCountText: `${analysis.charCount} 字${imgPart}`,
      modeLabel: MODE_LABELS[analysis.mode] || '纯文本',
      estimatedPages: analysis.estimatedPages || 0,
      redactHits: analysis.redactHitCount || 0
    });
  },

  scheduleDraft() {
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => {
      saveDraft({ text: this.data.text, customFileName: this.data.customFileName });
    }, 350);
  },

  onTextInput(e) {
    this.setData({ text: e.detail.value || '' });
    this.syncSettingsAndAnalysis();
    this.scheduleDraft();
  },

  onFileNameInput(e) {
    this.setData({ customFileName: e.detail.value || '' });
    this.scheduleDraft();
  },

  onPasteClipboard() {
    wx.getClipboardData({
      success: (res) => {
        const content = String(res.data || '').trim();
        if (!content) {
          wx.showToast({ title: '剪贴板为空', icon: 'none' });
          return;
        }
        this.setData({ text: content });
        this.syncSettingsAndAnalysis();
        this.scheduleDraft();
        wx.showToast({ title: '已粘贴剪贴板内容', icon: 'success' });
      },
      fail: () => {
        wx.showToast({ title: '读取剪贴板失败', icon: 'none' });
      }
    });
  },

  onImportChatFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['txt', 'md', 'markdown', 'docx'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0];
        if (!file) return;
        try {
          const imported = importLocalChatFile(file);
          this.setData({ text: imported.text });
          this.syncSettingsAndAnalysis();
          this.scheduleDraft();
          wx.showToast({ title: `已导入 ${imported.sourceName}`, icon: 'success' });
        } catch (err) {
          wx.showModal({
            title: '导入失败',
            content: err.message || '无法读取该文件',
            showCancel: false
          });
        }
      }
    });
  },

  onAddImages() {
    const remain = Math.max(0, 9 - this.data.images.length);
    if (remain === 0) {
      wx.showToast({ title: '最多添加 9 张图片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const added = (res.tempFiles || []).map((f, idx) => ({
          src: f.tempFilePath,
          caption: `图片 ${this.data.images.length + idx + 1}`
        }));
        if (!added.length) return;
        this.setData({ images: [...this.data.images, ...added] });
        this.syncSettingsAndAnalysis();
      }
    });
  },

  onImageCaptionInput(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const next = this.data.images.slice();
    if (!next[idx]) return;
    next[idx] = { ...next[idx], caption: e.detail.value || '' };
    this.setData({ images: next });
  },

  onRemoveImage(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const next = this.data.images.filter((_, i) => i !== idx);
    this.setData({ images: next });
    this.syncSettingsAndAnalysis();
  },

  onPickSample() {
    wx.showActionSheet({
      itemList: SAMPLES.map((s) => s.label),
      success: (res) => {
        const chosen = SAMPLES[res.tapIndex];
        if (!chosen) return;
        this.setData({ text: chosen.text });
        this.syncSettingsAndAnalysis();
        this.scheduleDraft();
      }
    });
  },

  onClearInput() {
    this.setData({ text: '', customFileName: '', images: [] });
    this.syncSettingsAndAnalysis();
    saveDraft(null);
  },

  onSelectFormat(e) {
    const format = e.currentTarget.dataset.value;
    updateSettings({ format });
    this.syncSettingsAndAnalysis();
  },

  onSelectTheme(e) {
    const theme = e.currentTarget.dataset.id;
    updateSettings({ theme });
    this.syncSettingsAndAnalysis();
  },

  onToggleRedact() {
    const next = !this.data.settings.redactEnabled;
    updateSettings({ redactEnabled: next });
    this.syncSettingsAndAnalysis();
    wx.showToast({ title: next ? '已开启隐私脱敏' : '已关闭隐私脱敏', icon: 'none' });
  },

  async runExport(mode) {
    if (this.data.busy) return;
    const settings = getSettings();
    this.setData({ busy: true });
    wx.showLoading({ title: '离线生成中…', mask: true });

    try {
      const needsCanvas = settings.format === 'pdf' || settings.format === 'png';
      const canvas = needsCanvas ? await this.ensureCanvas() : null;
      const record = await exportDocument(
        {
          text: this.data.text,
          images: this.data.images,
          customFileName: this.data.customFileName
        },
        settings,
        canvas
      );

      addHistory(record);
      this.setData({
        lastRecord: { ...record, sizeText: formatBytes(record.sizeBytes) }
      });

      wx.hideLoading();
      if (record.clipped) {
        wx.showToast({ title: '长图超限已截断，超长文建议导出 PDF', icon: 'none', duration: 2400 });
      }

      if (mode === 'preview') {
        await previewExportedFile(record);
      } else {
        await shareExportedFile(record);
      }
    } catch (err) {
      wx.hideLoading();
      wx.showModal({
        title: '生成失败',
        content: err.message || '请检查输入内容后重试',
        showCancel: false
      });
    } finally {
      this.setData({ busy: false });
    }
  },

  onExportAndPreview() {
    this.runExport('preview');
  },

  onExportAndShare() {
    this.runExport('share');
  },

  onPreviewLast() {
    if (!this.data.lastRecord) return;
    previewExportedFile(this.data.lastRecord).catch((err) => {
      wx.showToast({ title: err.message || '打开失败', icon: 'none' });
    });
  },

  onShareLast() {
    if (!this.data.lastRecord) return;
    shareExportedFile(this.data.lastRecord).catch((err) => {
      wx.showToast({ title: err.message || '转发失败', icon: 'none' });
    });
  }
});
