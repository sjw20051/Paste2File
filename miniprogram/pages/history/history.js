const {
  getHistory,
  deleteHistoryItem,
  clearHistory,
  formatBytes,
  formatShortTime
} = require('../../services/storage');
const { previewExportedFile, shareExportedFile } = require('../../services/exporter');

const FILTER_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'pdf', label: 'PDF' },
  { value: 'docx', label: 'Word' },
  { value: 'png', label: '长图' },
  { value: 'md', label: 'MD' },
  { value: 'txt', label: 'TXT' }
];

Page({
  data: {
    filterOptions: FILTER_OPTIONS,
    activeFormat: 'all',
    allCount: 0,
    filtered: []
  },

  rawList: [],

  onShow() {
    this.refreshList();
  },

  refreshList() {
    this.rawList = getHistory();
    const fmt = this.data.activeFormat;
    const filtered = this.rawList
      .filter((item) => fmt === 'all' || item.format === fmt)
      .map((item) => ({
        ...item,
        formatUpper: String(item.format || '').toUpperCase(),
        sizeText: formatBytes(item.sizeBytes),
        timeText: formatShortTime(item.createdAt)
      }));
    this.setData({
      allCount: this.rawList.length,
      filtered
    });
  },

  findItem(id) {
    return this.rawList.find((item) => item && item.id === id) || null;
  },

  onSelectFilter(e) {
    this.setData({ activeFormat: e.currentTarget.dataset.val });
    this.refreshList();
  },

  onShareItem(e) {
    const item = this.findItem(e.currentTarget.dataset.id);
    if (!item) return;
    shareExportedFile(item).catch(() => {
      wx.showToast({ title: '缓存文件已失效，请重新编辑生成', icon: 'none' });
    });
  },

  onPreviewItem(e) {
    const item = this.findItem(e.currentTarget.dataset.id);
    if (!item) return;
    previewExportedFile(item).catch(() => {
      wx.showToast({ title: '缓存文件已失效，请重新编辑生成', icon: 'none' });
    });
  },

  onReloadItem(e) {
    const item = this.findItem(e.currentTarget.dataset.id);
    if (!item || !item.sourceText) return;
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.pendingDraft = {
        text: item.sourceText,
        customFileName: item.customFileName || '',
        format: item.format
      };
    }
    wx.switchTab({ url: '/pages/index/index' });
  },

  onDeleteItem(e) {
    deleteHistoryItem(e.currentTarget.dataset.id);
    this.refreshList();
    wx.showToast({ title: '已删除', icon: 'none' });
  },

  onClearAll() {
    wx.showModal({
      title: '清空全部历史',
      content: '将同时清理本地生成的缓存文件，确认继续吗？',
      success: (res) => {
        if (!res.confirm) return;
        clearHistory();
        this.refreshList();
        wx.showToast({ title: '已清空', icon: 'success' });
      }
    });
  }
});
