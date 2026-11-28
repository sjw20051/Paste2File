const bridge = window.desktopBridge;

let currentState = null;
let toastTimer = null;
let capturedHtml = '';
let capturedImages = [];

const dom = {
  hotkeyBadge: document.getElementById('hotkeyBadge'),
  inlineHotkeyText: document.getElementById('inlineHotkeyText'),
  trayLocationHint: document.getElementById('trayLocationHint'),
  currentFormatLabel: document.getElementById('currentFormatLabel'),
  shortcutAlert: document.getElementById('shortcutAlert'),
  shortcutAlertText: document.getElementById('shortcutAlertText'),
  accessibilityBanner: document.getElementById('accessibilityBanner'),
  accessibilityOkBadge: document.getElementById('accessibilityOkBadge'),
  btnConvertClipboard: document.getElementById('btnConvertClipboard'),
  btnOpenAccessibility: document.getElementById('btnOpenAccessibility'),
  btnRefreshAccessibility: document.getElementById('btnRefreshAccessibility'),
  richStatusBar: document.getElementById('richStatusBar'),
  richStatusText: document.getElementById('richStatusText'),
  btnClearRich: document.getElementById('btnClearRich'),
  pastedImagesBar: document.getElementById('pastedImagesBar'),
  playgroundInput: document.getElementById('playgroundInput'),
  charCounter: document.getElementById('charCounter'),
  btnFillSample: document.getElementById('btnFillSample'),
  btnClearInput: document.getElementById('btnClearInput'),
  btnPreviewConvert: document.getElementById('btnPreviewConvert'),
  btnCopyConvert: document.getElementById('btnCopyConvert'),
  formatSegment: document.getElementById('formatSegment'),
  pdfStyleSegment: document.getElementById('pdfStyleSegment'),
  pdfStyleRow: document.getElementById('pdfStyleRow'),
  richFormatRow: document.getElementById('richFormatRow'),
  dialogueRow: document.getElementById('dialogueRow'),
  chkPreserveRich: document.getElementById('chkPreserveRich'),
  chkDetectDialogue: document.getElementById('chkDetectDialogue'),
  shortcutOptions: document.getElementById('shortcutOptions'),
  chkAutoPaste: document.getElementById('chkAutoPaste'),
  chkNotification: document.getElementById('chkNotification'),
  selCleanupDays: document.getElementById('selCleanupDays'),
  chkOpenAtLogin: document.getElementById('chkOpenAtLogin'),
  outputDirText: document.getElementById('outputDirText'),
  btnOpenOutputDir: document.getElementById('btnOpenOutputDir'),
  btnOpenDirFromHistory: document.getElementById('btnOpenDirFromHistory'),
  btnClearHistory: document.getElementById('btnClearHistory'),
  historyList: document.getElementById('historyList'),
  historyCount: document.getElementById('historyCount'),
  toast: document.getElementById('toast')
};

function showToast(type, message) {
  if (!message) return;
  dom.toast.className = `toast ${type || ''}`;
  dom.toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), 4200);
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(iso) {
  try {
    const d = new Date(iso);
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function updateCounter() {
  const count = dom.playgroundInput.value.replace(/\s/g, '').length;
  const imgSuffix = capturedImages.length ? ` · 附带 ${capturedImages.length} 张图片` : '';
  dom.charCounter.textContent = `当前约 ${count.toLocaleString('zh-CN')} 字${imgSuffix}`;
}

function renderRichAttachments() {
  const hasTable = /<table[\s>]/i.test(capturedHtml);
  const hasImg = /<img[\s>]/i.test(capturedHtml);
  if (capturedHtml && (hasTable || hasImg)) {
    const tags = [];
    if (hasTable) tags.push('表格');
    if (hasImg) tags.push('图片');
    dom.richStatusText.textContent = `已捕获富文本原格式（含${tags.join('与')}），导出 PDF 时将自动保留`;
    dom.richStatusBar.classList.remove('hidden');
  } else {
    dom.richStatusBar.classList.add('hidden');
  }

  dom.pastedImagesBar.innerHTML = '';
  if (capturedImages.length === 0) {
    dom.pastedImagesBar.classList.add('hidden');
    return;
  }

  capturedImages.forEach((src, index) => {
    const chip = document.createElement('div');
    chip.className = 'thumb-chip';

    const img = document.createElement('img');
    img.src = src;
    img.alt = `附带图片 ${index + 1}`;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'thumb-remove';
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      capturedImages.splice(index, 1);
      renderRichAttachments();
      updateCounter();
    });

    chip.append(img, removeBtn);
    dom.pastedImagesBar.appendChild(chip);
  });
  dom.pastedImagesBar.classList.remove('hidden');
}

function syncSegment(container, activeValue) {
  container.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === activeValue);
  });
}

function renderShortcuts(state) {
  dom.shortcutOptions.innerHTML = '';
  state.shortcuts.forEach((preset) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `shortcut-option ${state.settings.shortcut === preset.value ? 'active' : ''}`;

    const keyLabel = document.createElement('div');
    keyLabel.className = 'shortcut-option-key';
    keyLabel.textContent = state.isMac ? preset.macLabel : preset.winLabel;

    const desc = document.createElement('div');
    desc.className = 'shortcut-option-desc';
    desc.textContent = preset.desc;

    btn.append(keyLabel, desc);
    btn.addEventListener('click', () => saveSetting({ shortcut: preset.value }));
    dom.shortcutOptions.appendChild(btn);
  });
}

function renderHistory(history) {
  dom.historyCount.textContent = String(history.length);
  dom.historyList.innerHTML = '';

  if (history.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = '暂无转换记录。复制长文本、表格或截图后按快捷键即可自动生成。';
    dom.historyList.appendChild(empty);
    return;
  }

  history.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'history-item';

    const info = document.createElement('div');
    info.className = 'history-main';

    const titleRow = document.createElement('div');
    titleRow.className = 'history-title-row';

    const tag = document.createElement('span');
    tag.className = `fmt-tag fmt-${item.format}`;
    tag.textContent = item.format;

    const name = document.createElement('span');
    name.className = 'history-name';
    name.textContent = item.fileName;
    name.title = item.fileName;

    titleRow.append(tag, name);

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    const missing = item.exists ? '' : ' · 文件已清理';
    meta.textContent = `${formatTime(item.createdAt)} · 约 ${item.charCount || 0} 字 · ${formatBytes(item.sizeBytes)}${missing}`;

    info.append(titleRow, meta);

    const actions = document.createElement('div');
    actions.className = 'history-actions';

    const btnCopy = document.createElement('button');
    btnCopy.className = 'btn btn-primary btn-sm';
    btnCopy.textContent = '复制文件';
    btnCopy.disabled = !item.exists;
    btnCopy.addEventListener('click', async () => {
      const res = await bridge.copyHistoryFile(item.filePath);
      showToast(res.ok ? 'success' : 'error', res.message);
    });

    const btnOpen = document.createElement('button');
    btnOpen.className = 'btn btn-secondary btn-sm';
    btnOpen.textContent = '打开';
    btnOpen.disabled = !item.exists;
    btnOpen.addEventListener('click', () => bridge.openFile(item.filePath));

    const btnReveal = document.createElement('button');
    btnReveal.className = 'btn btn-ghost btn-sm';
    btnReveal.textContent = '定位';
    btnReveal.disabled = !item.exists;
    btnReveal.addEventListener('click', () => bridge.revealFile(item.filePath));

    actions.append(btnCopy, btnOpen, btnReveal);
    row.append(info, actions);
    dom.historyList.appendChild(row);
  });
}

function renderState(state) {
  currentState = state;
  const { settings } = state;

  dom.hotkeyBadge.textContent = state.shortcutLabel;
  dom.inlineHotkeyText.textContent = state.shortcutLabel;
  dom.trayLocationHint.textContent = state.isMac ? '屏幕顶部菜单栏' : '右下角系统托盘';

  dom.currentFormatLabel.textContent = settings.format === 'pdf'
    ? (settings.pdfStyle === 'mobile' ? 'PDF 移动阅读版' : 'PDF 标准 A4 版')
    : 'TXT 纯文本';

  dom.shortcutAlert.classList.toggle('hidden', !state.shortcutError);
  if (state.shortcutError) {
    dom.shortcutAlertText.textContent = state.shortcutError;
  }

  const needsAccessibility = state.isMac && settings.autoPaste && !state.accessibilityTrusted;
  dom.accessibilityBanner.classList.toggle('hidden', !needsAccessibility);
  dom.accessibilityOkBadge.classList.toggle('hidden', !(state.isMac && state.accessibilityTrusted));

  syncSegment(dom.formatSegment, settings.format);
  syncSegment(dom.pdfStyleSegment, settings.pdfStyle);

  const pdfAlpha = settings.format === 'pdf' ? '1' : '0.45';
  dom.pdfStyleRow.style.opacity = pdfAlpha;
  dom.richFormatRow.style.opacity = pdfAlpha;
  dom.dialogueRow.style.opacity = pdfAlpha;

  dom.chkPreserveRich.checked = Boolean(settings.preserveRichFormat);
  dom.chkDetectDialogue.checked = Boolean(settings.detectDialogue);
  dom.chkAutoPaste.checked = Boolean(settings.autoPaste);
  dom.chkNotification.checked = Boolean(settings.showNotification);
  dom.selCleanupDays.value = String(settings.cleanupDays);
  dom.chkOpenAtLogin.checked = Boolean(settings.openAtLogin);
  dom.outputDirText.textContent = state.outputDir;

  renderShortcuts(state);
  renderHistory(state.history || []);
}

async function saveSetting(patch) {
  const updated = await bridge.updateSettings(patch);
  renderState(updated);
  showToast('success', '设置已保存');
}

function handlePlaygroundPaste(event) {
  const data = event.clipboardData;
  if (!data) return;

  const html = data.getData('text/html');
  if (html && (/<table[\s>]/i.test(html) || /<img[\s>]/i.test(html))) {
    capturedHtml = html;
    renderRichAttachments();
  }

  Array.from(data.items || []).forEach((item) => {
    if (!item.type || !item.type.startsWith('image/')) return;
    const file = item.getAsFile();
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        capturedImages.push(reader.result);
        renderRichAttachments();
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
      text: dom.playgroundInput.value,
      html: capturedHtml,
      images: capturedImages,
      openAfter
    });
    if (res && res.message) {
      showToast(res.ok ? 'success' : 'warn', res.message);
    }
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
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  dom.btnConvertClipboard.addEventListener('click', async () => {
    dom.btnConvertClipboard.disabled = true;
    try {
      const res = await bridge.convertClipboard({ autoPaste: false });
      if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
    } finally {
      dom.btnConvertClipboard.disabled = false;
    }
  });

  dom.btnOpenAccessibility.addEventListener('click', async () => {
    await bridge.requestAccessibility();
    showToast('success', '已打开系统辅助功能设置，勾选本程序后点击“刷新状态”即可生效。');
  });

  dom.btnRefreshAccessibility.addEventListener('click', async () => {
    const trusted = await bridge.checkAccessibility();
    showToast(
      trusted ? 'success' : 'warn',
      trusted ? '已检测到辅助功能权限，自动粘贴已就绪。' : '尚未检测到权限，请在系统设置中勾选后再刷新。'
    );
  });

  dom.playgroundInput.addEventListener('paste', handlePlaygroundPaste);
  dom.playgroundInput.addEventListener('input', updateCounter);

  dom.btnClearRich.addEventListener('click', () => {
    capturedHtml = '';
    renderRichAttachments();
    showToast('success', '已移除富文本，将按纯文本方式排版。');
  });

  dom.btnFillSample.addEventListener('click', () => {
    capturedHtml = '';
    capturedImages = [];
    dom.playgroundInput.value = window.SAMPLE_DOCUMENT;
    renderRichAttachments();
    updateCounter();
  });

  dom.btnClearInput.addEventListener('click', () => {
    capturedHtml = '';
    capturedImages = [];
    dom.playgroundInput.value = '';
    renderRichAttachments();
    updateCounter();
  });

  dom.btnPreviewConvert.addEventListener('click', () => runPlaygroundExport(dom.btnPreviewConvert, true));
  dom.btnCopyConvert.addEventListener('click', () => runPlaygroundExport(dom.btnCopyConvert, false));

  dom.formatSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => saveSetting({ format: btn.dataset.value }));
  });
  dom.pdfStyleSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => saveSetting({ pdfStyle: btn.dataset.value }));
  });

  dom.chkPreserveRich.addEventListener('change', (e) => saveSetting({ preserveRichFormat: e.target.checked }));
  dom.chkDetectDialogue.addEventListener('change', (e) => saveSetting({ detectDialogue: e.target.checked }));
  dom.chkAutoPaste.addEventListener('change', (e) => saveSetting({ autoPaste: e.target.checked }));
  dom.chkNotification.addEventListener('change', (e) => saveSetting({ showNotification: e.target.checked }));
  dom.selCleanupDays.addEventListener('change', (e) => saveSetting({ cleanupDays: Number(e.target.value) }));
  dom.chkOpenAtLogin.addEventListener('change', (e) => saveSetting({ openAtLogin: e.target.checked }));

  dom.btnOpenOutputDir.addEventListener('click', () => bridge.openOutputFolder());
  dom.btnOpenDirFromHistory.addEventListener('click', () => bridge.openOutputFolder());
  dom.btnClearHistory.addEventListener('click', async () => {
    renderState(await bridge.clearHistory());
    showToast('success', '已清空历史列表（本地已生成的文件仍保留在输出目录中）。');
  });

  bridge.onStateUpdated(renderState);
  bridge.onToast(({ type, message }) => showToast(type, message));
}

async function bootstrap() {
  bindEvents();
  renderState(await bridge.getState());
  renderRichAttachments();
  updateCounter();
  void currentState;
}

bootstrap();
