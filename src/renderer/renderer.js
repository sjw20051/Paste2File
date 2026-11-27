const SAMPLE_DIALOGUE = `我：今天讨论一下周末出行的安排，大家先说一下时间、预算和想去的景点吧，免得在微信里一条条刷屏看不清。

AI：好的！我帮你把讨论要点整理成清晰的 3 个模块，方便大家直接对齐：

### 一、推荐行程方案
- **方案 A（轻松周边游）**：周六上午 9:00 出发，去郊区湖畔露营 + 徒步，周日下午 4:00 返程。
- **方案 B（城市文化慢游）**：上午逛博物馆特展，中午吃特色菜，下午找一家安静咖啡馆聊项目。

### 二、预算与分工建议
1. 交通拼车：人均约 60 元，由开车同学提前确认集合点。
2. 餐饮与零食：人均约 150 元，统一记账后 AA。
3. 装备清单：充电宝、防风外套、一次性雨衣、折叠椅。

> 小提示：把这样的长段对话转成小文件发到微信群里，大家手机点开就像读一篇清爽的小卡片，再也不用翻半天聊天记录了！

我：太清楚了，那我就直接转成 PDF 发到群里让大家投票！`;

let appState = null;
let toastTimer = null;

const els = {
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
  playgroundInput: document.getElementById('playgroundInput'),
  charCounter: document.getElementById('charCounter'),
  btnFillSample: document.getElementById('btnFillSample'),
  btnClearInput: document.getElementById('btnClearInput'),
  btnPreviewConvert: document.getElementById('btnPreviewConvert'),
  btnCopyConvert: document.getElementById('btnCopyConvert'),
  formatSegment: document.getElementById('formatSegment'),
  pdfStyleSegment: document.getElementById('pdfStyleSegment'),
  pdfStyleRow: document.getElementById('pdfStyleRow'),
  dialogueRow: document.getElementById('dialogueRow'),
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
  els.toast.className = `toast ${type || ''}`;
  els.toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 4200);
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(iso) {
  try {
    const d = new Date(iso);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  } catch (_) {
    return '';
  }
}

function updateCharCounter() {
  const count = els.playgroundInput.value.replace(/\s/g, '').length;
  els.charCounter.textContent = `当前约 ${count.toLocaleString('zh-CN')} 字`;
}

function setSegmentedActive(container, value) {
  container.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === value);
  });
}

function renderShortcutOptions(state) {
  els.shortcutOptions.innerHTML = '';
  state.shortcuts.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `shortcut-option ${state.settings.shortcut === item.value ? 'active' : ''}`;
    const label = state.isMac ? item.macLabel : item.winLabel;
    btn.innerHTML = `
      <div class="shortcut-option-key">${label}</div>
      <div class="shortcut-option-desc">${item.desc}</div>
    `;
    btn.addEventListener('click', () => {
      updateSetting({ shortcut: item.value });
    });
    els.shortcutOptions.appendChild(btn);
  });
}

function renderHistory(history) {
  els.historyCount.textContent = String(history.length);
  if (!history.length) {
    els.historyList.innerHTML = '<div class="history-empty">还没有转换记录。复制一段长文字，按下快捷键试试看！</div>';
    return;
  }

  els.historyList.innerHTML = '';
  history.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'history-item';

    const main = document.createElement('div');
    main.className = 'history-main';

    const titleRow = document.createElement('div');
    titleRow.className = 'history-title-row';

    const tag = document.createElement('span');
    tag.className = `fmt-tag fmt-${item.format}`;
    tag.textContent = item.format;

    const name = document.createElement('span');
    name.className = 'history-name';
    name.textContent = item.fileName;
    name.title = item.fileName;

    titleRow.appendChild(tag);
    titleRow.appendChild(name);

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    const missingText = item.exists ? '' : ' · 文件已清理';
    meta.textContent = `${formatTime(item.createdAt)} · 约 ${item.charCount || 0} 字 · ${formatBytes(item.sizeBytes)}${missingText}`;

    main.appendChild(titleRow);
    main.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'history-actions';

    const btnCopy = document.createElement('button');
    btnCopy.className = 'btn btn-primary btn-sm';
    btnCopy.textContent = '复制文件';
    btnCopy.disabled = !item.exists;
    btnCopy.addEventListener('click', async () => {
      const res = await window.paste2file.copyHistoryFile(item.filePath);
      showToast(res.ok ? 'success' : 'error', res.message);
    });

    const btnOpen = document.createElement('button');
    btnOpen.className = 'btn btn-secondary btn-sm';
    btnOpen.textContent = '打开';
    btnOpen.disabled = !item.exists;
    btnOpen.addEventListener('click', () => window.paste2file.openFile(item.filePath));

    const btnReveal = document.createElement('button');
    btnReveal.className = 'btn btn-ghost btn-sm';
    btnReveal.textContent = '定位';
    btnReveal.disabled = !item.exists;
    btnReveal.addEventListener('click', () => window.paste2file.revealFile(item.filePath));

    actions.appendChild(btnCopy);
    actions.appendChild(btnOpen);
    actions.appendChild(btnReveal);

    row.appendChild(main);
    row.appendChild(actions);
    els.historyList.appendChild(row);
  });
}

function renderState(state) {
  appState = state;
  const { settings } = state;

  els.hotkeyBadge.textContent = state.shortcutLabel;
  els.inlineHotkeyText.textContent = state.shortcutLabel;
  els.trayLocationHint.textContent = state.isMac ? '屏幕顶部菜单栏' : '右下角系统托盘';

  const fmtLabel = settings.format === 'pdf'
    ? (settings.pdfStyle === 'mobile' ? 'PDF（手机易读版）' : 'PDF（标准 A4 版）')
    : 'TXT（纯文本）';
  els.currentFormatLabel.textContent = fmtLabel;

  // Shortcut error
  if (state.shortcutError) {
    els.shortcutAlert.classList.remove('hidden');
    els.shortcutAlertText.textContent = state.shortcutError;
  } else {
    els.shortcutAlert.classList.add('hidden');
  }

  // Mac Accessibility status
  if (state.isMac && settings.autoPaste && !state.accessibilityTrusted) {
    els.accessibilityBanner.classList.remove('hidden');
    els.accessibilityOkBadge.classList.add('hidden');
  } else if (state.isMac && state.accessibilityTrusted) {
    els.accessibilityBanner.classList.add('hidden');
    els.accessibilityOkBadge.classList.remove('hidden');
  } else {
    els.accessibilityBanner.classList.add('hidden');
    els.accessibilityOkBadge.classList.add('hidden');
  }

  // Settings controls
  setSegmentedActive(els.formatSegment, settings.format);
  setSegmentedActive(els.pdfStyleSegment, settings.pdfStyle);
  els.pdfStyleRow.style.opacity = settings.format === 'pdf' ? '1' : '0.45';
  els.dialogueRow.style.opacity = settings.format === 'pdf' ? '1' : '0.45';
  els.chkDetectDialogue.checked = Boolean(settings.detectDialogue);
  els.chkAutoPaste.checked = Boolean(settings.autoPaste);
  els.chkNotification.checked = Boolean(settings.showNotification);
  els.selCleanupDays.value = String(settings.cleanupDays);
  els.chkOpenAtLogin.checked = Boolean(settings.openAtLogin);
  els.outputDirText.textContent = state.outputDir;

  renderShortcutOptions(state);
  renderHistory(state.history || []);
}

async function updateSetting(patch) {
  const nextState = await window.paste2file.updateSettings(patch);
  renderState(nextState);
  showToast('success', '设置已保存');
}

function bindEvents() {
  // Tabs
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // Topbar convert clipboard
  els.btnConvertClipboard.addEventListener('click', async () => {
    els.btnConvertClipboard.disabled = true;
    try {
      const res = await window.paste2file.convertClipboard({ autoPaste: false });
      if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
    } finally {
      els.btnConvertClipboard.disabled = false;
    }
  });

  // Accessibility buttons
  els.btnOpenAccessibility.addEventListener('click', async () => {
    await window.paste2file.requestAccessibility();
    showToast('success', '已打开系统“辅助功能”设置，勾选 Paste2File 后点“刷新状态”即可。');
  });

  els.btnRefreshAccessibility.addEventListener('click', async () => {
    const trusted = await window.paste2file.checkAccessibility();
    showToast(
      trusted ? 'success' : 'warn',
      trusted ? '已检测到辅助功能权限，全自动粘贴已启用！' : '尚未检测到权限，请在系统设置勾选 Paste2File 后再试。'
    );
  });

  // Playground
  els.playgroundInput.addEventListener('input', updateCharCounter);
  els.btnFillSample.addEventListener('click', () => {
    els.playgroundInput.value = SAMPLE_DIALOGUE;
    updateCharCounter();
  });
  els.btnClearInput.addEventListener('click', () => {
    els.playgroundInput.value = '';
    updateCharCounter();
  });

  els.btnPreviewConvert.addEventListener('click', async () => {
    els.btnPreviewConvert.disabled = true;
    try {
      const res = await window.paste2file.convertCustomText({
        text: els.playgroundInput.value,
        openAfter: true
      });
      if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
    } finally {
      els.btnPreviewConvert.disabled = false;
    }
  });

  els.btnCopyConvert.addEventListener('click', async () => {
    els.btnCopyConvert.disabled = true;
    try {
      const res = await window.paste2file.convertCustomText({
        text: els.playgroundInput.value,
        openAfter: false
      });
      if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
    } finally {
      els.btnCopyConvert.disabled = false;
    }
  });

  // Settings segmented controls
  els.formatSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => updateSetting({ format: btn.dataset.value }));
  });
  els.pdfStyleSegment.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => updateSetting({ pdfStyle: btn.dataset.value }));
  });

  els.chkDetectDialogue.addEventListener('change', (e) => updateSetting({ detectDialogue: e.target.checked }));
  els.chkAutoPaste.addEventListener('change', (e) => updateSetting({ autoPaste: e.target.checked }));
  els.chkNotification.addEventListener('change', (e) => updateSetting({ showNotification: e.target.checked }));
  els.selCleanupDays.addEventListener('change', (e) => updateSetting({ cleanupDays: Number(e.target.value) }));
  els.chkOpenAtLogin.addEventListener('change', (e) => updateSetting({ openAtLogin: e.target.checked }));

  els.btnOpenOutputDir.addEventListener('click', () => window.paste2file.openOutputFolder());
  els.btnOpenDirFromHistory.addEventListener('click', () => window.paste2file.openOutputFolder());
  els.btnClearHistory.addEventListener('click', async () => {
    const nextState = await window.paste2file.clearHistory();
    renderState(nextState);
    showToast('success', '已清空列表记录（本地文件本身仍保留在文件夹中）');
  });

  window.paste2file.onStateUpdated((state) => renderState(state));
  window.paste2file.onToast((payload) => showToast(payload.type, payload.message));
}

async function init() {
  bindEvents();
  const state = await window.paste2file.getState();
  renderState(state);
  updateCharCounter();
}

init();
