const bridge = window.desktopBridge;
const views = window.DesktopViews;

let toastTimer = null;
let capturedHtml = '';
let capturedImages = [];

const byId = (id) => document.getElementById(id);

const els = {
  hotkeyBadge: byId('hotkeyBadge'),
  inlineHotkeyText: byId('inlineHotkeyText'),
  trayLocationHint: byId('trayLocationHint'),
  currentFormatLabel: byId('currentFormatLabel'),
  shortcutAlert: byId('shortcutAlert'),
  shortcutAlertText: byId('shortcutAlertText'),
  accessibilityBanner: byId('accessibilityBanner'),
  accessibilityOkBadge: byId('accessibilityOkBadge'),
  btnConvertClipboard: byId('btnConvertClipboard'),
  btnOpenAccessibility: byId('btnOpenAccessibility'),
  btnRefreshAccessibility: byId('btnRefreshAccessibility'),
  richStatusBar: byId('richStatusBar'),
  richStatusText: byId('richStatusText'),
  btnClearRich: byId('btnClearRich'),
  pastedImagesBar: byId('pastedImagesBar'),
  playgroundInput: byId('playgroundInput'),
  charCounter: byId('charCounter'),
  btnFillSample: byId('btnFillSample'),
  btnClearInput: byId('btnClearInput'),
  btnPreviewConvert: byId('btnPreviewConvert'),
  btnCopyConvert: byId('btnCopyConvert'),
  formatSegment: byId('formatSegment'),
  pdfStyleSegment: byId('pdfStyleSegment'),
  pdfStyleRow: byId('pdfStyleRow'),
  richFormatRow: byId('richFormatRow'),
  dialogueRow: byId('dialogueRow'),
  chkPreserveRich: byId('chkPreserveRich'),
  chkDetectDialogue: byId('chkDetectDialogue'),
  shortcutOptions: byId('shortcutOptions'),
  chkAutoPaste: byId('chkAutoPaste'),
  chkNotification: byId('chkNotification'),
  selCleanupDays: byId('selCleanupDays'),
  chkOpenAtLogin: byId('chkOpenAtLogin'),
  outputDirText: byId('outputDirText'),
  btnOpenOutputDir: byId('btnOpenOutputDir'),
  btnOpenDirFromHistory: byId('btnOpenDirFromHistory'),
  btnClearHistory: byId('btnClearHistory'),
  historyList: byId('historyList'),
  historyCount: byId('historyCount'),
  toast: byId('toast')
};

function showToast(type, message) {
  if (!message) return;
  els.toast.className = `toast ${type || ''}`;
  els.toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 4200);
}

function updateCounter() {
  const count = els.playgroundInput.value.replace(/\s/g, '').length;
  const imgSuffix = capturedImages.length ? ` · 附带 ${capturedImages.length} 张图片` : '';
  els.charCounter.textContent = `当前约 ${count.toLocaleString('zh-CN')} 字${imgSuffix}`;
}

function refreshAttachments() {
  views.renderRichAttachments(els, capturedHtml, capturedImages, (index) => {
    capturedImages.splice(index, 1);
    refreshAttachments();
    updateCounter();
  });
}

function syncSegment(container, activeValue) {
  container.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === activeValue);
  });
}

function renderState(state) {
  const { settings } = state;

  els.hotkeyBadge.textContent = state.shortcutLabel;
  els.inlineHotkeyText.textContent = state.shortcutLabel;
  els.trayLocationHint.textContent = state.isMac ? '屏幕顶部菜单栏' : '右下角系统托盘';

  els.currentFormatLabel.textContent = settings.format === 'pdf'
    ? (settings.pdfStyle === 'mobile' ? 'PDF 移动阅读版' : 'PDF 标准 A4 版')
    : 'TXT 纯文本';

  els.shortcutAlert.classList.toggle('hidden', !state.shortcutError);
  if (state.shortcutError) {
    els.shortcutAlertText.textContent = state.shortcutError;
  }

  const needsAccessibility = state.isMac && settings.autoPaste && !state.accessibilityTrusted;
  els.accessibilityBanner.classList.toggle('hidden', !needsAccessibility);
  els.accessibilityOkBadge.classList.toggle('hidden', !(state.isMac && state.accessibilityTrusted));

  syncSegment(els.formatSegment, settings.format);
  syncSegment(els.pdfStyleSegment, settings.pdfStyle);

  const pdfAlpha = settings.format === 'pdf' ? '1' : '0.45';
  els.pdfStyleRow.style.opacity = pdfAlpha;
  els.richFormatRow.style.opacity = pdfAlpha;
  els.dialogueRow.style.opacity = pdfAlpha;

  els.chkPreserveRich.checked = Boolean(settings.preserveRichFormat);
  els.chkDetectDialogue.checked = Boolean(settings.detectDialogue);
  els.chkAutoPaste.checked = Boolean(settings.autoPaste);
  els.chkNotification.checked = Boolean(settings.showNotification);
  els.selCleanupDays.value = String(settings.cleanupDays);
  els.chkOpenAtLogin.checked = Boolean(settings.openAtLogin);
  els.outputDirText.textContent = state.outputDir;

  views.renderShortcuts(els.shortcutOptions, state, (shortcut) => saveSetting({ shortcut }));
  views.renderHistory(els, state.history || [], {
    onCopy: async (filePath) => {
      const res = await bridge.copyHistoryFile(filePath);
      showToast(res.ok ? 'success' : 'error', res.message);
    },
    onOpen: (filePath) => bridge.openFile(filePath),
    onReveal: (filePath) => bridge.revealFile(filePath)
  });
}

async function saveSetting(patch) {
  renderState(await bridge.updateSettings(patch));
  showToast('success', '设置已保存');
}

function handlePlaygroundPaste(event) {
  const data = event.clipboardData;
  if (!data) return;

  const html = data.getData('text/html');
  if (html && (/<table[\s>]/i.test(html) || /<img[\s>]/i.test(html))) {
    capturedHtml = html;
    refreshAttachments();
  }

  Array.from(data.items || []).forEach((item) => {
    if (!item.type || !item.type.startsWith('image/')) return;
    const file = item.getAsFile();
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        capturedImages.push(reader.result);
        refreshAttachments();
        updateCounter();
      }
    };
    reader.readAsDataURL(file);
  });
}

async function runPlaygroundExport(button, openAfter) {
  button.disabled = true;
  try {
    const res = await bridge.convertCustomText({
      text: els.playgroundInput.value,
      html: capturedHtml,
      images: capturedImages,
      openAfter
    });
    if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
  } finally {
    button.disabled = false;
  }
}

function bindEvents() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      byId(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  els.btnConvertClipboard.addEventListener('click', async () => {
    els.btnConvertClipboard.disabled = true;
    try {
      const res = await bridge.convertClipboard({ autoPaste: false });
      if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
    } finally {
      els.btnConvertClipboard.disabled = false;
    }
  });

  els.btnOpenAccessibility.addEventListener('click', async () => {
    await bridge.requestAccessibility();
    showToast('success', '已打开系统辅助功能设置，勾选本程序后点击“刷新状态”即可生效。');
  });

  els.btnRefreshAccessibility.addEventListener('click', async () => {
    const trusted = await bridge.checkAccessibility();
    showToast(
      trusted ? 'success' : 'warn',
      trusted ? '已检测到辅助功能权限，自动粘贴已就绪。' : '尚未检测到权限，请在系统设置中勾选后再刷新。'
    );
  });

  els.playgroundInput.addEventListener('paste', handlePlaygroundPaste);
  els.playgroundInput.addEventListener('input', updateCounter);

  els.btnClearRich.addEventListener('click', () => {
    capturedHtml = '';
    refreshAttachments();
    showToast('success', '已移除富文本，将按纯文本方式排版。');
  });

  els.btnFillSample.addEventListener('click', () => {
    capturedHtml = '';
    capturedImages = [];
    els.playgroundInput.value = window.SAMPLE_DOCUMENT;
    refreshAttachments();
    updateCounter();
  });

  els.btnClearInput.addEventListener('click', () => {
    capturedHtml = '';
    capturedImages = [];
    els.playgroundInput.value = '';
    refreshAttachments();
    updateCounter();
  });

  els.btnPreviewConvert.addEventListener('click', () => runPlaygroundExport(els.btnPreviewConvert, true));
  els.btnCopyConvert.addEventListener('click', () => runPlaygroundExport(els.btnCopyConvert, false));

  els.formatSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => saveSetting({ format: btn.dataset.value }));
  });
  els.pdfStyleSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => saveSetting({ pdfStyle: btn.dataset.value }));
  });

  els.chkPreserveRich.addEventListener('change', (e) => saveSetting({ preserveRichFormat: e.target.checked }));
  els.chkDetectDialogue.addEventListener('change', (e) => saveSetting({ detectDialogue: e.target.checked }));
  els.chkAutoPaste.addEventListener('change', (e) => saveSetting({ autoPaste: e.target.checked }));
  els.chkNotification.addEventListener('change', (e) => saveSetting({ showNotification: e.target.checked }));
  els.selCleanupDays.addEventListener('change', (e) => saveSetting({ cleanupDays: Number(e.target.value) }));
  els.chkOpenAtLogin.addEventListener('change', (e) => saveSetting({ openAtLogin: e.target.checked }));

  els.btnOpenOutputDir.addEventListener('click', () => bridge.openOutputFolder());
  els.btnOpenDirFromHistory.addEventListener('click', () => bridge.openOutputFolder());
  els.btnClearHistory.addEventListener('click', async () => {
    renderState(await bridge.clearHistory());
    showToast('success', '已清空历史列表（本地已生成的文件仍保留在输出目录中）。');
  });

  bridge.onStateUpdated(renderState);
  bridge.onToast(({ type, message }) => showToast(type, message));
}

async function init() {
  bindEvents();
  renderState(await bridge.getState());
  refreshAttachments();
  updateCounter();
}

init();
