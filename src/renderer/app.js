const bridge = window.desktopBridge;
const views = window.DesktopViews;

let toastTimer = null;
let capturedHtml = '';
let capturedImages = [];
let justPastedRich = false;

const ELEMENT_IDS = [
  'hotkeyBadge', 'inlineHotkeyText', 'trayLocationHint', 'currentFormatLabel',
  'shortcutAlert', 'shortcutAlertText', 'accessibilityBanner', 'accessibilityOkBadge',
  'btnConvertClipboard', 'btnOpenAccessibility', 'btnRefreshAccessibility',
  'richStatusBar', 'richStatusText', 'btnClearRich', 'pastedImagesBar',
  'playgroundInput', 'charCounter', 'btnFillSample', 'btnClearInput',
  'btnPreviewConvert', 'btnCopyConvert',
  'formatSegment', 'pdfStyleSegment', 'pdfStyleRow', 'richFormatRow', 'dialogueRow',
  'chkPreserveRich', 'chkDetectDialogue', 'shortcutOptions',
  'chkAutoPaste', 'chkNotification', 'selCleanupDays', 'chkOpenAtLogin',
  'outputDirText', 'btnOpenOutputDir', 'btnOpenDirFromHistory',
  'btnClearHistory', 'historyList', 'historyCount', 'toast'
];

const els = Object.fromEntries(ELEMENT_IDS.map((id) => [id, document.getElementById(id)]));

const CHECKBOX_BINDINGS = [
  ['chkPreserveRich', 'preserveRichFormat'],
  ['chkDetectDialogue', 'detectDialogue'],
  ['chkAutoPaste', 'autoPaste'],
  ['chkNotification', 'showNotification'],
  ['chkOpenAtLogin', 'openAtLogin']
];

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

function resetPlayground(text = '') {
  capturedHtml = '';
  capturedImages = [];
  justPastedRich = false;
  els.playgroundInput.value = text;
  refreshAttachments();
  updateCounter();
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

  for (const [elKey, settingKey] of CHECKBOX_BINDINGS) {
    els[elKey].checked = Boolean(settings[settingKey]);
  }
  els.selCleanupDays.value = String(settings.cleanupDays);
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

async function withButtonLock(button, task) {
  button.disabled = true;
  try {
    const res = await task();
    if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
  } catch (err) {
    showToast('error', `操作失败：${err.message || '未知错误'}`);
  } finally {
    button.disabled = false;
  }
}

function handlePlaygroundPaste(event) {
  const data = event.clipboardData;
  if (!data) return;

  const html = data.getData('text/html');
  const plain = data.getData('text/plain');
  if (html && (/<table[\s>]/i.test(html) || /<img[\s>]/i.test(html))) {
    capturedHtml = html;
    justPastedRich = Boolean(plain);
    refreshAttachments();
  } else if (plain) {
    capturedHtml = '';
    justPastedRich = false;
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

function bindTabs() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });
}

function bindSettingControls() {
  els.formatSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => saveSetting({ format: btn.dataset.value }));
  });
  els.pdfStyleSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => saveSetting({ pdfStyle: btn.dataset.value }));
  });
  for (const [elKey, settingKey] of CHECKBOX_BINDINGS) {
    els[elKey].addEventListener('change', (e) => saveSetting({ [settingKey]: e.target.checked }));
  }
  els.selCleanupDays.addEventListener('change', (e) => {
    saveSetting({ cleanupDays: Number(e.target.value) });
  });
}

function bindEvents() {
  bindTabs();
  bindSettingControls();

  els.btnConvertClipboard.addEventListener('click', () => {
    withButtonLock(els.btnConvertClipboard, () => bridge.convertClipboard({ autoPaste: false }));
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
  els.playgroundInput.addEventListener('input', () => {
    if (justPastedRich) {
      justPastedRich = false;
    } else if (capturedHtml) {
      capturedHtml = '';
      refreshAttachments();
    }
    updateCounter();
  });

  els.btnClearRich.addEventListener('click', () => {
    capturedHtml = '';
    justPastedRich = false;
    refreshAttachments();
    showToast('success', '已移除富文本，将按纯文本方式排版。');
  });

  els.btnFillSample.addEventListener('click', () => resetPlayground(window.SAMPLE_DOCUMENT));
  els.btnClearInput.addEventListener('click', () => resetPlayground(''));

  const exportPlayground = (button, openAfter) => {
    withButtonLock(button, () => bridge.convertCustomText({
      text: els.playgroundInput.value,
      html: capturedHtml,
      images: capturedImages,
      openAfter
    }));
  };
  els.btnPreviewConvert.addEventListener('click', () => exportPlayground(els.btnPreviewConvert, true));
  els.btnCopyConvert.addEventListener('click', () => exportPlayground(els.btnCopyConvert, false));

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
