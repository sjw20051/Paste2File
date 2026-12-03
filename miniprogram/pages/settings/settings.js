const { FONT_SCALE_OPTIONS } = require('../../core/config');
const { getSettings, updateSettings, resetSettings } = require('../../services/storage');

const FILENAME_OPTIONS = [
  { value: 'title_time', shortLabel: '标题 + 时间' },
  { value: 'date_title', shortLabel: '日期 + 标题' },
  { value: 'prefix_title', shortLabel: '前缀 + 标题' }
];

const REDACT_RULE_ITEMS = [
  { key: 'phone', label: '手机号' },
  { key: 'idCard', label: '身份证号' },
  { key: 'email', label: '电子邮箱' },
  { key: 'bankCard', label: '银行卡(Luhn)' },
  { key: 'secretKey', label: '密钥/Token' },
  { key: 'ipv4', label: 'IPv4 地址' }
];

Page({
  data: {
    settings: getSettings(),
    fontScales: FONT_SCALE_OPTIONS,
    filenamePatterns: FILENAME_OPTIONS,
    redactRuleItems: REDACT_RULE_ITEMS
  },

  onShow() {
    this.setData({ settings: getSettings() });
  },

  patchSetting(patch, toastText = '') {
    const next = updateSettings(patch);
    this.setData({ settings: next });
    if (toastText) wx.showToast({ title: toastText, icon: 'none' });
  },

  onSetPdfStyle(e) {
    this.patchSetting({ pdfStyle: e.currentTarget.dataset.val });
  },

  onSetFontScale(e) {
    this.patchSetting({ fontScale: e.currentTarget.dataset.val });
  },

  onSetFilenamePattern(e) {
    this.patchSetting({ filenamePattern: e.currentTarget.dataset.val });
  },

  onSwitchChange(e) {
    const key = e.currentTarget.dataset.key;
    this.patchSetting({ [key]: Boolean(e.detail.value) });
  },

  onInputBlur(e) {
    const key = e.currentTarget.dataset.key;
    this.patchSetting({ [key]: e.detail.value || '' }, '已保存');
  },

  onToggleRule(e) {
    const rule = e.currentTarget.dataset.rule;
    const cur = this.data.settings.redactRules || {};
    this.patchSetting({
      redactRules: { ...cur, [rule]: !cur[rule] }
    });
  },

  onResetSettings() {
    wx.showModal({
      title: '恢复默认配置',
      content: '确认将排版、水印与脱敏规则恢复为默认值吗？',
      success: (res) => {
        if (!res.confirm) return;
        this.setData({ settings: resetSettings() });
        wx.showToast({ title: '已恢复默认', icon: 'success' });
      }
    });
  }
});
