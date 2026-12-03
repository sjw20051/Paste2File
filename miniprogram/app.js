const { getSettings } = require('./services/storage');

App({
  globalData: {
    pendingDraft: null
  },

  onLaunch() {
    // 预热配置，确保首次打开即写入规范化默认值
    getSettings();
  }
});
