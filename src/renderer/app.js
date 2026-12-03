const bridge = window.desktopBridge;
const views = window.DesktopViews;

const DRAFT_STORAGE_KEY = 'miaotie_workspace_draft_v1';
const SPLIT_STORAGE_KEY = 'miaotie_split_ratio_v1';

const storage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore quota/security errors
    }
  }
};

const domCache = Object.create(null);
const els = new Proxy(domCache, {
  get(target, prop) {
    if (typeof prop !== 'string') return target[prop];
    if (!(prop in target)) target[prop] = document.getElementById(prop);
    return target[prop];
  }
});

const state = {
  latest: null,
  activeTab: 'workspace',
  capturedHtml: '',
  capturedImages: [],
  editedHtml: '',
  visualEditEnabled: false,
  docOverrides: {
    customTitle: '',
    subtitle: '',
    customHeader: '',
    customWatermark: '',
    showMeta: null,
    showFooter: true
  },
  editingHistoryTarget: null,
  justPastedRich: false,
  batchFiles: [],
  batchMode: 'single',
  previewZoom: 'fit',
  historyFilter: { keyword: '', format: 'all' }
};

let toastTimer = null;
let previewTimer = null;
let draftTimer = null;
let previewSeq = 0;

const MARKDOWN_SNIPPETS = {
  table: {
    text: '\n| 指标 | 当前方案 | 优化后方案 |\n| --- | --- | --- |\n| 耗时 | 120ms | 38ms |\n| 准确率 | 92.4% | 98.1% |\n',
    selectOffset: [3, 5]
  },
  code: {
    text: '\n```python\ndef process(items):\n    return [x for x in items if x is not None]\n```\n',
    selectOffset: [4, 10]
  },
  formula: {
    text: '\n$$\\Delta\\Delta G^\\ddagger = -RT \\ln\\left(\\frac{k_R}{k_S}\\right)$$\n',
    selectOffset: [3, 27]
  },
  task: {
    text: '\n- [x] 已完成事项\n- [ ] 待跟进事项\n',
    selectOffset: [7, 12]
  },
  footnote: {
    text: '[^1]\n\n[^1]: 在此填写参考来源或补充注释说明。\n',
    selectOffset: [12, 27]
  },
  divider: {
    text: '\n\n---\n\n',
    selectOffset: [6, 6]
  }
};

const TAB_TITLES = {
  workspace: '工作台',
  templates: '排版与脱敏',
  batch: '批量合订',
  history: '历史记录',
  system: '设置与关于'
};

const CHECKBOX_BINDINGS = [
  ['chkPreserveRich', 'preserveRichFormat'],
  ['chkDetectDialogue', 'detectDialogue'],
  ['chkIncludeToc', 'includeToc'],
  ['chkShowDocMeta', 'showDocMeta'],
  ['chkRedactEnabled', 'redactEnabled'],
  ['chkClipboardGuard', 'clipboardGuardEnabled'],
  ['chkAutoPaste', 'autoPaste'],
  ['chkNotification', 'showNotification'],
  ['chkOpenAtLogin', 'openAtLogin']
];

const REDACT_RULE_BINDINGS = [
  ['chkRulePhone', 'phone'],
  ['chkRuleIdCard', 'idCard'],
  ['chkRuleEmail', 'email'],
  ['chkRuleBankCard', 'bankCard'],
  ['chkRuleSecretKey', 'secretKey'],
  ['chkRuleIpv4', 'ipv4']
];

const visualEditor = window.createVisualEditor({
  els,
  state,
  showToast,
  resetPlayground,
  schedulePreview,
  scheduleDraftSave
});

const batchHistory = window.createBatchHistory({
  els,
  state,
  bridge,
  views,
  showToast,
  withButtonLock,
  syncSegment,
  switchTab,
  renderState,
  saveSetting,
  resetPlayground,
  refreshAttachments,
  updateCounter,
  schedulePreview
});

const commandPalette = window.createCommandPalette({
  els,
  state,
  bridge,
  storage,
  saveSetting,
  switchTab,
  renderState,
  showToast,
  restoreHistoryItemToWorkspace: batchHistory.restoreHistoryItemToWorkspace,
  getEffectiveShowMeta: visualEditor.getEffectiveShowMeta
});

function showToast(type, message) {
  if (!message) return;
  els.toast.className = `toast ${type || ''}`;
  els.toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3800);
}

function updateCounter() {
  const count = els.playgroundInput.value.replace(/\s/g, '').length;
  const imgPart = state.capturedImages.length ? ` · ${state.capturedImages.length} 图` : '';
  els.charCounter.textContent = `${count.toLocaleString('zh-CN')} 字${imgPart}`;
}

function refreshAttachments() {
  views.renderRichAttachments(els, state.capturedHtml, state.capturedImages, {
    onCaption: (index, caption) => {
      if (!state.capturedImages[index]) return;
      state.capturedImages[index] = { ...state.capturedImages[index], caption };
      schedulePreview();
    },
    onMove: (index, delta) => {
      const target = index + delta;
      if (target < 0 || target >= state.capturedImages.length) return;
      const [moved] = state.capturedImages.splice(index, 1);
      state.capturedImages.splice(target, 0, moved);
      refreshAttachments();
      schedulePreview(true);
    },
    onRemove: (index) => {
      state.capturedImages.splice(index, 1);
      refreshAttachments();
      updateCounter();
      schedulePreview(true);
    }
  });
}

function scheduleDraftSave() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    const text = els.playgroundInput.value || '';
    const customFileName = els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '';
    if (!text.trim() && !state.capturedHtml && !state.editedHtml && !customFileName && !visualEditor.hasCustomDocOverrides()) {
      storage.remove(DRAFT_STORAGE_KEY);
      if (els.draftSavedHint) els.draftSavedHint.classList.add('hidden');
      return;
    }
    const payload = {
      text: text.slice(0, 200000),
      html: state.capturedHtml && state.capturedHtml.length <= 120000 ? state.capturedHtml : '',
      editedHtml: state.editedHtml && state.editedHtml.length <= 120000 ? state.editedHtml : '',
      customFileName,
      docOverrides: visualEditor.getNormalizedDocOverrides(),
      updatedAt: Date.now()
    };
    if (storage.set(DRAFT_STORAGE_KEY, JSON.stringify(payload)) && els.draftSavedHint) {
      els.draftSavedHint.classList.remove('hidden');
    }
  }, 420);
}

function loadSavedDraft() {
  const raw = storage.get(DRAFT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.text || parsed.html || parsed.customFileName)) return parsed;
  } catch {
    return null;
  }
  return null;
}

function clearSavedDraft() {
  storage.remove(DRAFT_STORAGE_KEY);
  if (els.draftSavedHint) els.draftSavedHint.classList.add('hidden');
}

function schedulePreview(immediate = false) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(runPreviewNow, immediate ? 0 : 160);
}

async function runPreviewNow() {
  const currentSeq = ++previewSeq;
  try {
    const ov = visualEditor.getNormalizedDocOverrides();
    const res = await bridge.renderPreview({
      text: els.playgroundInput.value,
      html: state.capturedHtml,
      editedHtml: state.editedHtml,
      images: state.capturedImages,
      customFileName: els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '',
      docOverrides: ov
    });
    if (currentSeq !== previewSeq || !res) return;
    views.renderAnalysisMetrics(els, res.analysis, Boolean(state.latest?.settings?.redactEnabled));
    const displayTitle = ov.customTitle || (els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '');
    if (displayTitle) els.previewTitleHint.textContent = displayTitle;
    if (state.editedHtml) els.detectedModeBadge.textContent = '精修成稿';
    els.livePreviewFrame.srcdoc = res.html || '';
  } catch (err) {
    console.warn('[preview] 实时预览刷新失败:', err);
  }
}

function resetPlayground(text = '', html = '', images = [], customFileName = '', options = {}) {
  state.capturedHtml = html;
  state.capturedImages = (images || []).map((img, i) => (
    typeof img === 'string' ? { src: img, caption: `图片 ${i + 1}` } : { src: img.src, caption: img.caption || '' }
  ));
  state.editedHtml = String(options.editedHtml || '');
  const incomingOv = options.docOverrides && typeof options.docOverrides === 'object' ? options.docOverrides : {};
  const restoredShowMeta = incomingOv.metaExplicit === true && typeof incomingOv.showMeta === 'boolean'
    ? incomingOv.showMeta
    : (incomingOv.showMeta === false ? false : null);
  state.docOverrides = {
    customTitle: String(incomingOv.customTitle || ''),
    subtitle: String(incomingOv.subtitle || ''),
    customHeader: String(incomingOv.customHeader || ''),
    customWatermark: String(incomingOv.customWatermark || ''),
    showMeta: restoredShowMeta,
    showFooter: incomingOv.showFooter !== false
  };
  if (!options.keepOverwriteTarget) {
    state.editingHistoryTarget = options.overwriteTarget || null;
  }
  state.justPastedRich = false;
  els.playgroundInput.value = text;
  if (els.inpCustomFileName) els.inpCustomFileName.value = customFileName || '';

  visualEditor.syncDocMetaInputsFromState();
  visualEditor.syncVisualEditUi();
  visualEditor.syncOverwriteBannerUi();
  refreshAttachments();
  updateCounter();
  schedulePreview(true);
  if (text || html || state.editedHtml || customFileName || visualEditor.hasCustomDocOverrides()) {
    scheduleDraftSave();
  } else {
    clearSavedDraft();
  }
}

function applyPreviewZoom(mode) {
  state.previewZoom = mode || 'fit';
  syncSegment(els.previewZoomSegment, state.previewZoom, '.zoom-opt');
  if (!els.paperViewport) return;
  const naturalWidth = state.latest?.settings?.pdfStyle === 'a4' ? 820 : 520;
  els.paperViewport.style.setProperty('--paper-natural-w', `${naturalWidth}px`);
  els.paperViewport.classList.toggle('zoom-100', state.previewZoom === '100');
  els.paperViewport.classList.toggle('zoom-125', state.previewZoom === '125');
}

function insertSnippetAtCursor(key) {
  const snippet = MARKDOWN_SNIPPETS[key];
  if (!snippet) return;
  const input = els.playgroundInput;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = `${input.value.slice(0, start)}${snippet.text}${input.value.slice(end)}`;
  const [selStart, selEnd] = snippet.selectOffset || [snippet.text.length, snippet.text.length];
  input.focus();
  input.setSelectionRange(start + selStart, start + selEnd);
  updateCounter();
  schedulePreview(true);
  scheduleDraftSave();
}

function bindSplitResizer() {
  if (!els.splitResizer || !els.splitCanvas) return;
  const saved = Number(storage.get(SPLIT_STORAGE_KEY));
  if (saved >= 32 && saved <= 68) {
    els.splitCanvas.style.setProperty('--split-left', `${saved}%`);
  }

  let dragging = false;

  els.splitResizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    dragging = true;
    els.splitCanvas.classList.add('is-resizing');
    document.body.style.cursor = 'col-resize';
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const rect = els.splitCanvas.getBoundingClientRect();
    if (!rect.width) return;
    const pct = Math.min(68, Math.max(32, ((e.clientX - rect.left) / rect.width) * 100));
    els.splitCanvas.style.setProperty('--split-left', `${pct.toFixed(2)}%`);
  });

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    els.splitCanvas.classList.remove('is-resizing');
    document.body.style.cursor = '';
    const current = parseFloat(els.splitCanvas.style.getPropertyValue('--split-left'));
    if (!Number.isNaN(current)) storage.set(SPLIT_STORAGE_KEY, current.toFixed(2));
  });

  els.splitResizer.addEventListener('dblclick', () => {
    els.splitCanvas.style.setProperty('--split-left', '50%');
    storage.remove(SPLIT_STORAGE_KEY);
  });
}

function syncSegment(container, activeValue, selector = '.seg-opt, .mode-seg') {
  if (!container) return;
  container.querySelectorAll(selector).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === activeValue);
  });
}

function formatActiveProfile(settings, themes) {
  const themeObj = (themes || []).find((t) => t.id === settings.theme);
  const themeName = themeObj?.name || '苹果简报';
  if (settings.format === 'txt') return 'TXT · UTF-8 BOM';
  if (settings.format === 'md') return 'Markdown · 反向清洗';
  const fmtMap = { pdf: 'PDF', docx: 'Word', png: '长图 PNG', html: 'HTML' };
  const orient = settings.pdfOrientation === 'landscape' ? '横向 ' : '';
  const style = settings.format === 'docx'
    ? `${orient}A4`
    : `${orient}${settings.pdfStyle === 'a4' ? 'A4' : '移动版'}`;
  return `${fmtMap[settings.format] || 'PDF'} · ${style} · ${themeName}`;
}

function renderState(appState) {
  state.latest = appState;
  const { settings } = appState;

  document.documentElement.dataset.theme = appState.effectiveColorScheme === 'dark' ? 'dark' : 'light';
  document.body.classList.toggle('platform-win', !appState.isMac);

  els.brandShortName.textContent = appState.appShortName || '秒贴';
  els.brandAppName.textContent = appState.appName || '秒贴长文智能转档软件';
  els.brandVersionTag.textContent = appState.appVersion || 'V1.0';
  els.hotkeyBadge.textContent = appState.shortcutLabel.replace(/\s*\+\s*/g, '');
  els.inlineHotkeyText.textContent = appState.shortcutLabel;
  els.trayLocationHint.textContent = appState.isMac ? '顶部菜单栏' : '系统托盘';

  const profileSummary = formatActiveProfile(settings, appState.themes);
  els.activeProfileBadge.textContent = profileSummary;
  els.batchActiveSpec.textContent = profileSummary;
  const currentThemeObj = (appState.themes || []).find((t) => t.id === settings.theme) || (appState.themes || [])[0];
  if (els.activeThemeDot && currentThemeObj) {
    els.activeThemeDot.style.background = currentThemeObj.accent || '#0071E3';
  }
  if (els.popoverThemeCount && appState.themes) {
    els.popoverThemeCount.textContent = `${appState.themes.length} 套`;
  }

  els.chkQuickRedact.checked = Boolean(settings.redactEnabled);
  const toggleEl = els.chkQuickRedact.closest('.redact-pill-toggle');
  if (toggleEl) toggleEl.classList.toggle('active', Boolean(settings.redactEnabled));
  els.quickRedactLabel.textContent = settings.redactEnabled ? '隐私脱敏已开' : '隐私脱敏';
  if (els.cmdKbdHint) els.cmdKbdHint.textContent = appState.isMac ? '⌘K' : 'Ctrl K';
  if (els.railThemeLabel) {
    const themeLabelMap = { system: '自动', light: '浅色', dark: '深色' };
    els.railThemeLabel.textContent = themeLabelMap[settings.appearance] || '自动';
  }

  els.shortcutAlert.classList.toggle('hidden', !appState.shortcutError);
  if (appState.shortcutError) els.shortcutAlertText.textContent = appState.shortcutError;

  const needsAccessibility = appState.isMac && settings.autoPaste && !appState.accessibilityTrusted;
  els.accessibilityBanner.classList.toggle('hidden', !needsAccessibility);
  els.accessibilityOkBadge.classList.toggle('hidden', !(appState.isMac && appState.accessibilityTrusted));

  syncSegment(els.appearanceSegment, settings.appearance || 'system');
  syncSegment(els.formatSegment, settings.format);
  syncSegment(els.quickFormatSegment, settings.format);
  syncSegment(els.pdfStyleSegment, settings.pdfStyle);
  syncSegment(els.quickStyleSegment, settings.pdfStyle);

  const isVisual = settings.format !== 'txt' && settings.format !== 'md';
  const visualAlpha = isVisual ? '1' : '0.4';
  [els.pdfStyleRow, els.typographyRow, els.dialogueRow, els.tocRow, els.docMetaDefaultRow, els.headerWatermarkRow].forEach((row) => {
    if (row) row.style.opacity = visualAlpha;
  });
  els.quickStyleSegment.style.opacity = (settings.format === 'pdf' || settings.format === 'png' || settings.format === 'html') ? '1' : '0.35';
  applyPreviewZoom(state.previewZoom);

  for (const [elKey, settingKey] of CHECKBOX_BINDINGS) {
    els[elKey].checked = Boolean(settings[settingKey]);
  }
  for (const [elKey, ruleKey] of REDACT_RULE_BINDINGS) {
    els[elKey].checked = Boolean(settings.redactRules && settings.redactRules[ruleKey]);
  }

  els.selPdfOrientation.value = settings.pdfOrientation || 'portrait';
  els.selPdfMargin.value = settings.pdfMargin || 'normal';
  els.selPdfPageNumber.value = settings.pdfPageNumber || 'center';
  els.selFontScale.value = settings.fontScale || 'normal';
  els.selLineHeight.value = settings.lineHeight || 'normal';
  els.selFilenamePattern.value = settings.filenamePattern || 'title_time';
  els.selGuardMinChars.value = String(settings.clipboardGuardMinChars || 400);
  els.selCleanupDays.value = String(settings.cleanupDays);
  els.outputDirText.textContent = appState.outputDir;
  if (els.btnResetOutputDir) {
    els.btnResetOutputDir.classList.toggle('hidden', !appState.isCustomOutputDir);
  }

  if (document.activeElement !== els.inpHeaderText) els.inpHeaderText.value = settings.headerText || '';
  if (document.activeElement !== els.inpWatermarkText) els.inpWatermarkText.value = settings.watermarkText || '';
  if (document.activeElement !== els.inpFilenamePrefix) els.inpFilenamePrefix.value = settings.filenamePrefix || '秒贴';
  if (document.activeElement !== els.txtCustomRedactTerms) els.txtCustomRedactTerms.value = settings.customRedactTerms || '';
  els.inpFilenamePrefix.disabled = settings.filenamePattern !== 'prefix_title';

  views.renderTemplates(els.templateGrid, appState.templates, appState.themes, {
    onApply: async (id, name) => {
      const res = await bridge.applyTemplate(id);
      if (res.ok && res.state) {
        renderState(res.state);
        showToast('success', `已套用模板：${name}`);
      } else {
        showToast('error', res.message || '套用失败');
      }
    },
    onDelete: async (id) => {
      const res = await bridge.deleteCustomTemplate(id);
      if (res.state) renderState(res.state);
      showToast('success', '已删除自定义模板');
    }
  });

  const selectThemeWithTransition = async (themeId) => {
    if (els.paperSheet) {
      els.paperSheet.classList.add('is-refreshing');
      setTimeout(() => els.paperSheet && els.paperSheet.classList.remove('is-refreshing'), 210);
    }
    await saveSetting({ theme: themeId }, true);
  };

  views.renderThemeGrid(els.themeGrid, appState.themes, settings.theme, selectThemeWithTransition, false);
  views.renderThemeGrid(els.quickThemeGrid, appState.themes, settings.theme, async (theme) => {
    await selectThemeWithTransition(theme);
    const chosen = (appState.themes || []).find((t) => t.id === theme);
    if (chosen) showToast('success', `已切换主题：${chosen.name}`);
  }, true);
  views.renderShortcuts(els.shortcutOptions, appState, (shortcut) => saveSetting({ shortcut }));
  views.renderStats(els, appState.stats);

  visualEditor.syncDocMetaInputsFromState();
  batchHistory.renderHistorySection();
  schedulePreview();
}

async function refreshDiagnostics() {
  try {
    views.renderDiagnostics(els, await bridge.getDiagnostics());
  } catch (err) {
    showToast('error', `自检失败：${err.message || '未知错误'}`);
  }
}

async function saveSetting(patch, silent = false) {
  renderState(await bridge.updateSettings(patch));
  if (!silent) showToast('success', '已保存');
}

async function withButtonLock(button, task) {
  button.disabled = true;
  try {
    const res = await task();
    if (res && res.message) showToast(res.ok ? 'success' : 'warn', res.message);
    return res;
  } catch (err) {
    showToast('error', `操作失败：${err.message || '未知错误'}`);
    return null;
  } finally {
    button.disabled = false;
  }
}

function switchTab(tabKey) {
  state.activeTab = tabKey;
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabKey);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabKey}`);
  });
  els.stageHeading.textContent = TAB_TITLES[tabKey] || '工作台';
  if (tabKey === 'system') refreshDiagnostics();
}

function handlePlaygroundPaste(event) {
  const data = event.clipboardData;
  if (!data) return;

  const html = data.getData('text/html');
  const plain = data.getData('text/plain');
  if (html && (/<table[\s>]/i.test(html) || /<img[\s>]/i.test(html))) {
    state.capturedHtml = html;
    state.justPastedRich = Boolean(plain);
    refreshAttachments();
  } else if (plain) {
    state.capturedHtml = '';
    state.justPastedRich = false;
    refreshAttachments();
  }

  Array.from(data.items || []).forEach((item) => {
    if (!item.type || !item.type.startsWith('image/')) return;
    const file = item.getAsFile();
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        state.capturedImages.push({ src: reader.result, caption: `截图 ${state.capturedImages.length + 1}` });
        refreshAttachments();
        updateCounter();
        schedulePreview(true);
      }
    };
    reader.readAsDataURL(file);
  });
}

function bindSettingControls() {
  const bindSeg = (container, key) => {
    if (!container) return;
    container.querySelectorAll('.seg-opt, .mode-seg').forEach((btn) => {
      btn.addEventListener('click', () => saveSetting({ [key]: btn.dataset.value }, true));
    });
  };
  bindSeg(els.appearanceSegment, 'appearance');
  bindSeg(els.formatSegment, 'format');
  bindSeg(els.quickFormatSegment, 'format');
  bindSeg(els.pdfStyleSegment, 'pdfStyle');
  bindSeg(els.quickStyleSegment, 'pdfStyle');

  els.chkQuickRedact.addEventListener('change', (e) => {
    saveSetting({ redactEnabled: e.target.checked }, true);
  });

  for (const [elKey, settingKey] of CHECKBOX_BINDINGS) {
    els[elKey].addEventListener('change', (e) => saveSetting({ [settingKey]: e.target.checked }, true));
  }

  for (const [elKey, ruleKey] of REDACT_RULE_BINDINGS) {
    els[elKey].addEventListener('change', (e) => {
      const nextRules = { ...(state.latest?.settings?.redactRules || {}), [ruleKey]: e.target.checked };
      saveSetting({ redactRules: nextRules }, true);
    });
  }

  els.selPdfOrientation.addEventListener('change', (e) => saveSetting({ pdfOrientation: e.target.value }, true));
  els.selPdfMargin.addEventListener('change', (e) => saveSetting({ pdfMargin: e.target.value }, true));
  els.selPdfPageNumber.addEventListener('change', (e) => saveSetting({ pdfPageNumber: e.target.value }, true));
  els.selFontScale.addEventListener('change', (e) => saveSetting({ fontScale: e.target.value }, true));
  els.selLineHeight.addEventListener('change', (e) => saveSetting({ lineHeight: e.target.value }, true));
  els.selFilenamePattern.addEventListener('change', (e) => saveSetting({ filenamePattern: e.target.value }, true));
  els.selGuardMinChars.addEventListener('change', (e) => saveSetting({ clipboardGuardMinChars: Number(e.target.value) }, true));
  els.selCleanupDays.addEventListener('change', (e) => saveSetting({ cleanupDays: Number(e.target.value) }, true));

  els.inpHeaderText.addEventListener('change', (e) => saveSetting({ headerText: e.target.value }));
  els.inpWatermarkText.addEventListener('change', (e) => saveSetting({ watermarkText: e.target.value }));
  els.inpFilenamePrefix.addEventListener('change', (e) => saveSetting({ filenamePrefix: e.target.value }));
  els.txtCustomRedactTerms.addEventListener('change', (e) => saveSetting({ customRedactTerms: e.target.value }));
}

function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  bindSettingControls();
  bindSplitResizer();
  visualEditor.bind();
  batchHistory.bind();
  commandPalette.bind();

  const closeInsertPopover = () => {
    if (!els.insertMenuPopover) return;
    els.insertMenuPopover.classList.add('hidden');
    if (els.btnInsertSnippet) els.btnInsertSnippet.setAttribute('aria-expanded', 'false');
  };

  if (els.btnInsertSnippet && els.insertMenuPopover) {
    els.btnInsertSnippet.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = els.insertMenuPopover.classList.contains('hidden');
      els.insertMenuPopover.classList.toggle('hidden', !willOpen);
      els.btnInsertSnippet.setAttribute('aria-expanded', String(willOpen));
    });
    els.insertMenuPopover.querySelectorAll('.popover-item').forEach((itemBtn) => {
      itemBtn.addEventListener('click', () => {
        insertSnippetAtCursor(itemBtn.dataset.snippet);
        closeInsertPopover();
      });
    });
    document.addEventListener('click', (e) => {
      if (els.insertMenuWrap && !els.insertMenuWrap.contains(e.target)) closeInsertPopover();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeInsertPopover();
    });
  }

  if (els.previewZoomSegment) {
    els.previewZoomSegment.querySelectorAll('.zoom-opt').forEach((btn) => {
      btn.addEventListener('click', () => applyPreviewZoom(btn.dataset.value));
    });
  }

  if (els.inpCustomFileName) {
    els.inpCustomFileName.addEventListener('input', () => {
      schedulePreview();
      scheduleDraftSave();
    });
  }

  els.btnConvertClipboard.addEventListener('click', () => {
    withButtonLock(els.btnConvertClipboard, () => bridge.convertClipboard({ autoPaste: false }));
  });

  els.btnReadClipboard.addEventListener('click', async () => {
    const snap = await bridge.readClipboardPreview();
    if (!snap || (!snap.text && !snap.html && (!snap.images || !snap.images.length))) {
      showToast('warn', '剪贴板为空');
      return;
    }
    resetPlayground(snap.text || '', snap.html || '', snap.images || []);
    showToast('success', '已载入剪贴板内容');
  });

  els.btnOpenAccessibility.addEventListener('click', async () => {
    await bridge.requestAccessibility();
    showToast('success', '已打开辅助功能设置，勾选秒贴后点击刷新即可');
  });

  els.btnRefreshAccessibility.addEventListener('click', async () => {
    const trusted = await bridge.checkAccessibility();
    showToast(trusted ? 'success' : 'warn', trusted ? '自动粘贴权限已就绪' : '尚未检测到权限');
  });

  els.playgroundInput.addEventListener('paste', handlePlaygroundPaste);
  els.playgroundInput.addEventListener('input', () => {
    const hadEdited = Boolean(state.editedHtml);
    const hadRich = Boolean(state.capturedHtml && !state.justPastedRich);
    if (hadEdited || hadRich) {
      visualEditor.saveUndoSnapshot(hadEdited ? '左侧已修改，已留存刚才的右侧精修快照' : '左侧已修改，已留存原富文本表格快照');
    }
    if (state.justPastedRich) {
      state.justPastedRich = false;
    } else if (state.capturedHtml) {
      state.capturedHtml = '';
      refreshAttachments();
    }
    if (state.editedHtml) {
      state.editedHtml = '';
      visualEditor.syncVisualEditUi();
    }
    updateCounter();
    schedulePreview();
    scheduleDraftSave();
  });

  els.btnClearRich.addEventListener('click', () => {
    if (state.capturedHtml) visualEditor.saveUndoSnapshot('已转为纯文本，可一键恢复原富文本表格');
    state.capturedHtml = '';
    state.justPastedRich = false;
    refreshAttachments();
    schedulePreview(true);
  });

  els.selQuickSample.addEventListener('change', (e) => {
    const key = e.target.value;
    if (key && window.SAMPLE_DOCUMENTS[key]) resetPlayground(window.SAMPLE_DOCUMENTS[key]);
    e.target.value = '';
  });

  els.btnClearInput.addEventListener('click', () => {
    visualEditor.saveUndoSnapshot('已清空工作台，误操作可一键恢复');
    resetPlayground('');
  });

  els.btnImportFile.addEventListener('click', async () => {
    const res = await bridge.importLocalFile();
    if (!res || res.canceled) return;
    if (!res.ok) {
      showToast('error', res.message || '导入失败');
      return;
    }
    resetPlayground(res.doc.text || '', res.doc.html || '', state.capturedImages);
    showToast('success', `已导入：${res.doc.sourceName}`);
  });

  els.btnImportImages.addEventListener('click', async () => {
    const res = await bridge.importLocalImages();
    if (!res || res.canceled || !res.images.length) return;
    for (const img of res.images) {
      state.capturedImages.push({ src: img.src, caption: img.caption || `图片 ${state.capturedImages.length + 1}` });
    }
    refreshAttachments();
    updateCounter();
    schedulePreview(true);
    showToast('success', `已添加 ${res.images.length} 张图片`);
  });

  const exportPlayground = (button, openAfter, useOverwrite = false) => {
    withButtonLock(button, async () => {
      const res = await bridge.convertCustomText({
        text: els.playgroundInput.value,
        html: state.capturedHtml,
        editedHtml: state.editedHtml,
        images: state.capturedImages,
        customFileName: els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '',
        docOverrides: visualEditor.getNormalizedDocOverrides(),
        overwriteTarget: useOverwrite ? state.editingHistoryTarget : null,
        openAfter
      });
      if (useOverwrite && res && res.ok && res.file) {
        state.editingHistoryTarget = {
          id: res.file.id,
          filePath: res.file.filePath,
          fileName: res.file.fileName,
          format: res.file.format
        };
        visualEditor.syncOverwriteBannerUi();
      }
      return res;
    });
  };
  els.btnPreviewConvert.addEventListener('click', () => exportPlayground(els.btnPreviewConvert, true, false));
  els.btnCopyConvert.addEventListener('click', () => exportPlayground(els.btnCopyConvert, false, false));

  if (els.btnSaveAsConvert) {
    els.btnSaveAsConvert.addEventListener('click', () => {
      withButtonLock(els.btnSaveAsConvert, async () => {
        const res = await bridge.saveAsCustomText({
          text: els.playgroundInput.value,
          html: state.capturedHtml,
          editedHtml: state.editedHtml,
          images: state.capturedImages,
          customFileName: els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '',
          docOverrides: visualEditor.getNormalizedDocOverrides(),
          openAfter: false
        });
        return res && !res.canceled ? res : null;
      });
    });
  }
  if (els.btnOverwriteTarget) {
    els.btnOverwriteTarget.addEventListener('click', () => exportPlayground(els.btnOverwriteTarget, false, true));
  }

  els.btnSaveTemplate.addEventListener('click', async () => {
    const name = els.inpTemplateName.value.trim();
    const desc = els.inpTemplateDesc.value.trim();
    if (!name) {
      showToast('warn', '请输入模板名称');
      els.inpTemplateName.focus();
      return;
    }
    const res = await bridge.saveCustomTemplate({ name, desc });
    if (res.ok && res.state) {
      els.inpTemplateName.value = '';
      els.inpTemplateDesc.value = '';
      renderState(res.state);
      showToast('success', `已保存模板：${name}`);
    } else {
      showToast('error', res.message || '保存失败');
    }
  });

  if (els.btnSelectOutputDir) {
    els.btnSelectOutputDir.addEventListener('click', async () => {
      const res = await bridge.selectOutputFolder();
      if (!res || res.canceled) return;
      if (res.ok && res.state) {
        renderState(res.state);
        showToast('success', `已将默认保存文件夹切换至：${res.outputDir}`);
      }
    });
  }
  if (els.btnResetOutputDir) {
    els.btnResetOutputDir.addEventListener('click', async () => {
      await saveSetting({ customOutputDir: '' }, true);
      showToast('success', '已恢复为默认受管保存目录');
    });
  }
  els.btnOpenOutputDir.addEventListener('click', () => bridge.openOutputFolder());
  els.btnOpenDirFromHistory.addEventListener('click', () => bridge.openOutputFolder());
  els.btnClearHistory.addEventListener('click', async () => {
    renderState(await bridge.clearHistory());
    showToast('success', '已清空历史列表');
  });

  els.btnResetSettings.addEventListener('click', async () => {
    renderState(await bridge.resetSettings());
    showToast('success', '已恢复默认设置');
  });

  els.btnRefreshDiagnostics.addEventListener('click', async () => {
    await refreshDiagnostics();
    showToast('success', '诊断已刷新');
  });

  bridge.onStateUpdated(renderState);
  bridge.onToast(({ type, message }) => showToast(type, message));
}

async function init() {
  bindEvents();
  batchHistory.refreshBatchQueueUi();
  renderState(await bridge.getState());
  refreshAttachments();
  updateCounter();
  const draft = loadSavedDraft();
  if (draft) {
    resetPlayground(draft.text || '', draft.html || '', [], draft.customFileName || '', {
      editedHtml: draft.editedHtml || '',
      docOverrides: draft.docOverrides || {}
    });
    if (els.draftSavedHint) els.draftSavedHint.classList.remove('hidden');
  } else {
    resetPlayground(window.SAMPLE_DOCUMENTS.dialogue);
  }
  await refreshDiagnostics();
}

init();
