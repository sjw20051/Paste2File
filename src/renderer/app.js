const bridge = window.desktopBridge;
const views = window.DesktopViews;
const chrome = window.WorkspaceChrome;
const { els, syncSegment, readStorage, writeStorage, removeStorage } = window.RendererDom;

const DRAFT_STORAGE_KEY = 'miaotie_workspace_draft_v1';

const TAB_TITLES = {
  workspace: '工作台',
  templates: '排版与脱敏',
  batch: '批量合订',
  history: '历史记录',
  system: '设置与关于'
};

const MARKDOWN_SNIPPETS = {
  table: {
    text: '\n| 指标 | 当前方案 | 调整后方案 |\n| --- | --- | --- |\n| 耗时 | 120ms | 38ms |\n| 准确率 | 92.4% | 98.1% |\n',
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

let toastTimer = null;
let previewTimer = null;
let draftTimer = null;
let undoBannerTimer = null;
let lastUndoSnapshot = null;
let previewSeq = 0;
let dragDepth = 0;

let latestState = null;
let activeTab = 'workspace';
let capturedHtml = '';
let capturedImages = [];
let editedDocumentHtml = '';
let visualEditEnabled = false;
let docOverrides = {
  customTitle: '',
  subtitle: '',
  customHeader: '',
  customWatermark: '',
  showMeta: null,
  showFooter: true
};
let editingHistoryTarget = null;
let justPastedRich = false;
let batchFiles = [];
let batchMode = 'single';
let previewZoom = 'fit';
let historyFilter = { keyword: '', format: 'all' };

function showToast(type, message) {
  if (!message) return;
  els.toast.className = `toast ${type || ''}`;
  els.toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3800);
}

function updateCounter() {
  const count = els.playgroundInput.value.replace(/\s/g, '').length;
  const imgPart = capturedImages.length ? ` · ${capturedImages.length} 图` : '';
  els.charCounter.textContent = `${count.toLocaleString('zh-CN')} 字${imgPart}`;
}

function refreshAttachments() {
  views.renderRichAttachments(els, capturedHtml, capturedImages, {
    onCaption: (index, caption) => {
      if (!capturedImages[index]) return;
      capturedImages[index] = { ...capturedImages[index], caption };
      schedulePreview();
    },
    onMove: (index, delta) => {
      const target = index + delta;
      if (target < 0 || target >= capturedImages.length) return;
      const [moved] = capturedImages.splice(index, 1);
      capturedImages.splice(target, 0, moved);
      refreshAttachments();
      schedulePreview(true);
    },
    onRemove: (index) => {
      capturedImages.splice(index, 1);
      refreshAttachments();
      updateCounter();
      schedulePreview(true);
    }
  });
}

function getEffectiveShowMeta() {
  if (typeof docOverrides.showMeta === 'boolean') return docOverrides.showMeta;
  return Boolean(latestState?.settings?.showDocMeta);
}

function getNormalizedDocOverrides() {
  return {
    customTitle: String(docOverrides.customTitle || '').trim(),
    subtitle: String(docOverrides.subtitle || '').trim(),
    customHeader: String(docOverrides.customHeader || '').trim(),
    customWatermark: String(docOverrides.customWatermark || '').trim(),
    showMeta: getEffectiveShowMeta(),
    metaExplicit: typeof docOverrides.showMeta === 'boolean',
    showFooter: docOverrides.showFooter !== false
  };
}

function hasCustomDocOverrides() {
  const ov = getNormalizedDocOverrides();
  const defaultMeta = Boolean(latestState?.settings?.showDocMeta);
  return Boolean(
    ov.customTitle ||
    ov.subtitle ||
    ov.customHeader ||
    ov.customWatermark ||
    ov.showMeta !== defaultMeta ||
    !ov.showFooter
  );
}

function syncDocMetaInputsFromState() {
  const ov = getNormalizedDocOverrides();
  if (els.inpDocCustomTitle && document.activeElement !== els.inpDocCustomTitle) els.inpDocCustomTitle.value = ov.customTitle;
  if (els.inpDocSubtitle && document.activeElement !== els.inpDocSubtitle) els.inpDocSubtitle.value = ov.subtitle;
  if (els.inpDocCustomHeader && document.activeElement !== els.inpDocCustomHeader) els.inpDocCustomHeader.value = ov.customHeader;
  if (els.inpDocCustomWatermark && document.activeElement !== els.inpDocCustomWatermark) els.inpDocCustomWatermark.value = ov.customWatermark;
  if (els.chkDocShowMeta) els.chkDocShowMeta.checked = ov.showMeta;
  if (els.chkDocShowFooter) els.chkDocShowFooter.checked = ov.showFooter;
  if (els.btnQuickToggleMeta) {
    els.btnQuickToggleMeta.classList.toggle('active', ov.showMeta);
    els.btnQuickToggleMeta.setAttribute('aria-pressed', String(ov.showMeta));
    els.btnQuickToggleMeta.textContent = ov.showMeta ? '已加信息' : '+ 附加信息';
  }
  if (els.btnDocMetaPopover) els.btnDocMetaPopover.classList.toggle('active', hasCustomDocOverrides());
}

function syncVisualEditUi() {
  const isDirty = Boolean(editedDocumentHtml);
  if (els.btnToggleVisualEdit) {
    els.btnToggleVisualEdit.classList.toggle('active', visualEditEnabled || isDirty);
    els.btnToggleVisualEdit.setAttribute('aria-pressed', String(visualEditEnabled));
    els.btnToggleVisualEdit.textContent = visualEditEnabled ? '精修中' : (isDirty ? '已精修' : '精修成稿');
  }
  if (els.visualEditBar) {
    els.visualEditBar.classList.toggle('hidden', !visualEditEnabled);
  }
  if (els.visualEditStateBadge) {
    els.visualEditStateBadge.textContent = isDirty
      ? '已精修 · 导出将采用右侧终稿'
      : '点击右侧任意文字或表格即可直接修改';
    els.visualEditStateBadge.classList.toggle('is-dirty', isDirty);
  }
  if (els.btnResetVisualEdits) {
    els.btnResetVisualEdits.classList.toggle('hidden', !isDirty);
  }
}

function hideUndoBanner() {
  clearTimeout(undoBannerTimer);
  if (els.undoBanner) els.undoBanner.classList.add('hidden');
}

function saveUndoSnapshot(reasonLabel) {
  const text = els.playgroundInput ? els.playgroundInput.value : '';
  const customFileName = els.inpCustomFileName ? els.inpCustomFileName.value : '';
  if (!text && !capturedHtml && !editedDocumentHtml && capturedImages.length === 0) return;

  lastUndoSnapshot = {
    text,
    html: capturedHtml,
    editedHtml: editedDocumentHtml,
    images: capturedImages.map((img) => ({ ...img })),
    customFileName,
    docOverrides: { ...docOverrides },
    overwriteTarget: editingHistoryTarget ? { ...editingHistoryTarget } : null
  };

  if (els.undoBanner && els.undoBannerText) {
    els.undoBannerText.textContent = reasonLabel || '已留存最近快照，可随时恢复';
    els.undoBanner.classList.remove('hidden');
    clearTimeout(undoBannerTimer);
    undoBannerTimer = setTimeout(hideUndoBanner, 12000);
  }
}

function restoreUndoSnapshot() {
  if (!lastUndoSnapshot) return;
  const snap = lastUndoSnapshot;
  lastUndoSnapshot = null;
  hideUndoBanner();
  resetPlayground(snap.text, snap.html, snap.images, snap.customFileName, {
    editedHtml: snap.editedHtml,
    docOverrides: snap.docOverrides,
    overwriteTarget: snap.overwriteTarget
  });
  showToast('success', '已恢复上一次内容');
}

function syncOverwriteBannerUi() {
  if (!els.overwriteBanner) return;
  if (!editingHistoryTarget || !editingHistoryTarget.filePath) {
    els.overwriteBanner.classList.add('hidden');
    return;
  }
  els.overwriteTargetName.textContent = editingHistoryTarget.fileName || '历史文档';
  els.overwriteBanner.classList.remove('hidden');
}

function applyVisualEditToIframe() {
  const frame = els.livePreviewFrame;
  if (!frame) return;
  let doc;
  try {
    doc = frame.contentDocument;
  } catch {
    return;
  }
  if (!doc || !doc.body) return;

  doc.body.classList.toggle('is-editing-doc', visualEditEnabled);
  const editableNodes = [
    doc.querySelector('[data-editable-root]'),
    doc.querySelector('[data-editable-title]'),
    doc.querySelector('[data-editable-subtitle]')
  ].filter(Boolean);

  editableNodes.forEach((node) => {
    node.setAttribute('contenteditable', visualEditEnabled ? 'true' : 'false');
    node.setAttribute('spellcheck', 'false');
  });

  if (visualEditEnabled && !doc.body.dataset.miaotieBound) {
    doc.body.dataset.miaotieBound = '1';
    const captureChanges = () => {
      const latestRoot = doc.querySelector('[data-editable-root]');
      if (latestRoot) editedDocumentHtml = latestRoot.innerHTML;
      const latestTitle = doc.querySelector('[data-editable-title]');
      if (latestTitle && latestTitle.textContent.trim()) {
        docOverrides.customTitle = latestTitle.textContent.trim().slice(0, 80);
        syncDocMetaInputsFromState();
        if (els.previewTitleHint) els.previewTitleHint.textContent = docOverrides.customTitle;
      }
      const latestSub = doc.querySelector('[data-editable-subtitle]');
      if (latestSub) {
        docOverrides.subtitle = latestSub.textContent.trim().slice(0, 120);
        syncDocMetaInputsFromState();
      }
      syncVisualEditUi();
      scheduleDraftSave();
    };
    doc.body.addEventListener('input', captureChanges);
    doc.body.addEventListener('keyup', (e) => {
      if ((e.metaKey || e.ctrlKey) && ['b', 'i', 'u', 'z', 'y'].includes(e.key.toLowerCase())) {
        setTimeout(captureChanges, 20);
      }
    });
  }
}

function execVisualFormatCommand(cmd) {
  const frame = els.livePreviewFrame;
  if (!frame || !visualEditEnabled) return;
  let doc;
  try {
    doc = frame.contentDocument;
  } catch {
    return;
  }
  if (!doc) return;

  if (cmd === 'highlight') {
    doc.execCommand('hiliteColor', false, '#fef08a');
  } else if (cmd === 'h2' || cmd === 'h3' || cmd === 'p' || cmd === 'blockquote') {
    doc.execCommand('formatBlock', false, `<${cmd}>`);
  } else if (cmd === 'hr') {
    doc.execCommand('insertHorizontalRule', false, null);
  } else {
    doc.execCommand(cmd, false, null);
  }

  const latestRoot = doc.querySelector('[data-editable-root]');
  if (latestRoot) {
    editedDocumentHtml = latestRoot.innerHTML;
    syncVisualEditUi();
    scheduleDraftSave();
  }
}

function scheduleDraftSave() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    const text = els.playgroundInput.value || '';
    const customFileName = els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '';
    if (!text.trim() && !capturedHtml && !editedDocumentHtml && !customFileName && !hasCustomDocOverrides()) {
      removeStorage(DRAFT_STORAGE_KEY);
      if (els.draftSavedHint) els.draftSavedHint.classList.add('hidden');
      return;
    }

    const payload = {
      text: text.slice(0, 200000),
      html: capturedHtml && capturedHtml.length <= 120000 ? capturedHtml : '',
      editedHtml: editedDocumentHtml && editedDocumentHtml.length <= 120000 ? editedDocumentHtml : '',
      customFileName,
      docOverrides: getNormalizedDocOverrides(),
      updatedAt: Date.now()
    };
    writeStorage(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    if (els.draftSavedHint) els.draftSavedHint.classList.remove('hidden');
  }, 420);
}

function loadSavedDraft() {
  const raw = readStorage(DRAFT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.text || parsed.html || parsed.customFileName)) return parsed;
  } catch {}
  return null;
}

function clearSavedDraft() {
  removeStorage(DRAFT_STORAGE_KEY);
  if (els.draftSavedHint) els.draftSavedHint.classList.add('hidden');
}

function schedulePreview(immediate = false) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(runPreviewNow, immediate ? 0 : 160);
}

async function runPreviewNow() {
  const seq = ++previewSeq;
  try {
    const ov = getNormalizedDocOverrides();
    const res = await bridge.renderPreview({
      text: els.playgroundInput.value,
      html: capturedHtml,
      editedHtml: editedDocumentHtml,
      images: capturedImages,
      customFileName: els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '',
      docOverrides: ov
    });
    if (seq !== previewSeq || !res) return;
    views.renderAnalysisMetrics(els, res.analysis, Boolean(latestState?.settings?.redactEnabled));
    const displayTitle = ov.customTitle || (els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '');
    if (displayTitle) els.previewTitleHint.textContent = displayTitle;
    if (editedDocumentHtml) els.detectedModeBadge.textContent = '精修成稿';
    els.livePreviewFrame.srcdoc = res.html || '';
  } catch (err) {
    console.warn('[preview] render failed:', err);
  }
}

function resetPlayground(text = '', html = '', images = [], customFileName = '', options = {}) {
  capturedHtml = html;
  capturedImages = (images || []).map((img, i) => (
    typeof img === 'string' ? { src: img, caption: `图片 ${i + 1}` } : { src: img.src, caption: img.caption || '' }
  ));
  editedDocumentHtml = String(options.editedHtml || '');
  const incomingOv = options.docOverrides && typeof options.docOverrides === 'object' ? options.docOverrides : {};
  const restoredShowMeta = incomingOv.metaExplicit === true && typeof incomingOv.showMeta === 'boolean'
    ? incomingOv.showMeta
    : (incomingOv.showMeta === false ? false : null);
  docOverrides = {
    customTitle: String(incomingOv.customTitle || ''),
    subtitle: String(incomingOv.subtitle || ''),
    customHeader: String(incomingOv.customHeader || ''),
    customWatermark: String(incomingOv.customWatermark || ''),
    showMeta: restoredShowMeta,
    showFooter: incomingOv.showFooter !== false
  };
  if (!options.keepOverwriteTarget) {
    editingHistoryTarget = options.overwriteTarget || null;
  }
  justPastedRich = false;
  els.playgroundInput.value = text;
  if (els.inpCustomFileName) els.inpCustomFileName.value = customFileName || '';
  syncDocMetaInputsFromState();
  syncVisualEditUi();
  syncOverwriteBannerUi();
  refreshAttachments();
  updateCounter();
  schedulePreview(true);
  if (text || html || editedDocumentHtml || customFileName || hasCustomDocOverrides()) {
    scheduleDraftSave();
  } else {
    clearSavedDraft();
  }
}

function applyPreviewZoom(mode) {
  previewZoom = mode || 'fit';
  syncSegment(els.previewZoomSegment, previewZoom, '.zoom-opt');
  if (!els.paperViewport) return;
  const naturalWidth = latestState?.settings?.pdfStyle === 'a4' ? 820 : 520;
  els.paperViewport.style.setProperty('--paper-natural-w', `${naturalWidth}px`);
  els.paperViewport.classList.toggle('zoom-100', previewZoom === '100');
  els.paperViewport.classList.toggle('zoom-125', previewZoom === '125');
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

function formatActiveProfile(settings, themes) {
  const themeObj = (themes || []).find((t) => t.id === settings.theme);
  const themeName = themeObj?.name || '苹果简报';
  if (settings.format === 'txt') return 'TXT · UTF-8 BOM';
  if (settings.format === 'md') return 'Markdown · 格式清洗';
  const fmtMap = { pdf: 'PDF', docx: 'Word', png: '长图 PNG', html: 'HTML' };
  const orient = settings.pdfOrientation === 'landscape' ? '横向 ' : '';
  const style = settings.format === 'docx'
    ? `${orient}A4`
    : `${orient}${settings.pdfStyle === 'a4' ? 'A4' : '移动版'}`;
  return `${fmtMap[settings.format] || 'PDF'} · ${style} · ${themeName}`;
}

function renderState(state) {
  latestState = state;
  const { settings } = state;

  document.documentElement.dataset.theme = state.effectiveColorScheme === 'dark' ? 'dark' : 'light';
  document.body.classList.toggle('platform-win', !state.isMac);

  els.brandShortName.textContent = state.appShortName || '秒贴';
  els.brandAppName.textContent = state.appName || '秒贴长文智能转档软件';
  els.brandVersionTag.textContent = state.appVersion || 'V1.0';
  els.hotkeyBadge.textContent = state.shortcutLabel.replace(/\s*\+\s*/g, '');
  els.inlineHotkeyText.textContent = state.shortcutLabel;
  els.trayLocationHint.textContent = state.isMac ? '顶部菜单栏' : '系统托盘';

  const profileSummary = formatActiveProfile(settings, state.themes);
  els.activeProfileBadge.textContent = profileSummary;
  els.batchActiveSpec.textContent = profileSummary;
  const currentThemeObj = (state.themes || []).find((t) => t.id === settings.theme) || (state.themes || [])[0];
  if (els.activeThemeDot && currentThemeObj) {
    els.activeThemeDot.style.background = currentThemeObj.accent || '#0071E3';
  }
  if (els.popoverThemeCount && state.themes) {
    els.popoverThemeCount.textContent = `${state.themes.length} 套`;
  }

  els.chkQuickRedact.checked = Boolean(settings.redactEnabled);
  const toggleEl = els.chkQuickRedact.closest('.redact-pill-toggle');
  if (toggleEl) toggleEl.classList.toggle('active', Boolean(settings.redactEnabled));
  els.quickRedactLabel.textContent = settings.redactEnabled ? '隐私脱敏已开' : '隐私脱敏';
  if (els.cmdKbdHint) els.cmdKbdHint.textContent = state.isMac ? '⌘K' : 'Ctrl K';
  if (els.railThemeLabel) {
    const labelMap = { system: '自动', light: '浅色', dark: '深色' };
    els.railThemeLabel.textContent = labelMap[settings.appearance] || '自动';
  }

  els.shortcutAlert.classList.toggle('hidden', !state.shortcutError);
  if (state.shortcutError) els.shortcutAlertText.textContent = state.shortcutError;

  const needsAccessibility = state.isMac && settings.autoPaste && !state.accessibilityTrusted;
  els.accessibilityBanner.classList.toggle('hidden', !needsAccessibility);
  els.accessibilityOkBadge.classList.toggle('hidden', !(state.isMac && state.accessibilityTrusted));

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
  applyPreviewZoom(previewZoom);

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
  els.outputDirText.textContent = state.outputDir;
  if (els.btnResetOutputDir) {
    els.btnResetOutputDir.classList.toggle('hidden', !state.isCustomOutputDir);
  }

  if (document.activeElement !== els.inpHeaderText) els.inpHeaderText.value = settings.headerText || '';
  if (document.activeElement !== els.inpWatermarkText) els.inpWatermarkText.value = settings.watermarkText || '';
  if (document.activeElement !== els.inpFilenamePrefix) els.inpFilenamePrefix.value = settings.filenamePrefix || '秒贴';
  if (document.activeElement !== els.txtCustomRedactTerms) els.txtCustomRedactTerms.value = settings.customRedactTerms || '';
  els.inpFilenamePrefix.disabled = settings.filenamePattern !== 'prefix_title';

  views.renderTemplates(els.templateGrid, state.templates, state.themes, {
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

  const selectTheme = async (themeId) => {
    if (els.paperSheet) {
      els.paperSheet.classList.add('is-refreshing');
      setTimeout(() => els.paperSheet && els.paperSheet.classList.remove('is-refreshing'), 210);
    }
    await saveSetting({ theme: themeId }, true);
  };

  views.renderThemeGrid(els.themeGrid, state.themes, settings.theme, selectTheme, false);
  views.renderThemeGrid(els.quickThemeGrid, state.themes, settings.theme, async (theme) => {
    await selectTheme(theme);
    const chosen = (state.themes || []).find((t) => t.id === theme);
    if (chosen) showToast('success', `已切换主题：${chosen.name}`);
  }, true);
  views.renderShortcuts(els.shortcutOptions, state, (shortcut) => saveSetting({ shortcut }));
  views.renderStats(els, state.stats);
  syncDocMetaInputsFromState();
  renderHistorySection();
  schedulePreview();
}

function restoreHistoryItemToWorkspace(item) {
  if (!item || !item.sourceSnapshot) return;
  const snap = item.sourceSnapshot;
  const overwriteTarget = item.exists
    ? { id: item.id, filePath: item.filePath, fileName: item.fileName, format: item.format }
    : null;
  resetPlayground(snap.text || '', snap.html || '', [], snap.customFileName || '', {
    editedHtml: snap.editedHtml || '',
    docOverrides: snap.docOverrides || {},
    overwriteTarget
  });
  switchTab('workspace');
  if (item.format && latestState?.settings?.format !== item.format) {
    saveSetting({ format: item.format }, true);
  }
  const note = snap.imageCount > 0 ? '（原附带图片需重新拖入）' : '';
  showToast('success', `已载入「${item.title || item.fileName}」，可直接修改并覆盖更新${note}`);
}

function renderHistorySection() {
  if (!latestState) return;
  views.renderHistory(els, latestState.history || [], historyFilter, {
    onRestore: restoreHistoryItemToWorkspace,
    onCopy: async (filePath) => {
      const res = await bridge.copyHistoryFile(filePath);
      showToast(res.ok ? 'success' : 'error', res.message);
    },
    onOpen: (filePath) => bridge.openFile(filePath),
    onReveal: (filePath) => bridge.revealFile(filePath),
    onDelete: async (id) => {
      renderState(await bridge.deleteHistoryItem({ id, removeFile: false }));
      showToast('success', '已移出该条记录');
    }
  });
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
  activeTab = tabKey;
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
        capturedImages.push({ src: reader.result, caption: `截图 ${capturedImages.length + 1}` });
        refreshAttachments();
        updateCounter();
        schedulePreview(true);
      }
    };
    reader.readAsDataURL(file);
  });
}

function addFilesToBatchQueue(files) {
  const existing = new Set(batchFiles.map((f) => f.filePath));
  let added = 0;
  for (const file of files || []) {
    if (!existing.has(file.filePath)) {
      batchFiles.push(file);
      existing.add(file.filePath);
      added++;
    }
  }
  refreshBatchQueueUi();
  return added;
}

function bindDragAndDrop() {
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    els.dropOverlay.classList.remove('hidden');
  });

  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });

  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.classList.add('hidden');
  });

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.classList.add('hidden');
    if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;

    const res = await bridge.readDroppedFiles(e.dataTransfer.files);
    if (!res) return;

    if (res.batchCandidates.length > 1 || (activeTab === 'batch' && res.batchCandidates.length > 0)) {
      const added = addFilesToBatchQueue(res.batchCandidates);
      switchTab('batch');
      showToast('success', `已将 ${added} 个文档加入批量队列`);
      return;
    }

    let handled = false;
    if (res.docs.length > 0) {
      const doc = res.docs[0];
      capturedHtml = doc.html || '';
      els.playgroundInput.value = doc.text || '';
      justPastedRich = false;
      handled = true;
      switchTab('workspace');
      showToast('success', `已载入：${doc.sourceName}`);
    }

    if (res.images.length > 0) {
      for (const img of res.images) {
        capturedImages.push({ src: img.src, caption: img.caption || `图片 ${capturedImages.length + 1}` });
      }
      handled = true;
      switchTab('workspace');
      showToast('success', `已添加 ${res.images.length} 张图片`);
    }

    if (handled) {
      refreshAttachments();
      updateCounter();
      schedulePreview(true);
    } else if (res.skipped.length > 0) {
      showToast('warn', `暂不支持：${res.skipped.slice(0, 3).join('、')}`);
    }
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
      const nextRules = { ...(latestState?.settings?.redactRules || {}), [ruleKey]: e.target.checked };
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

function refreshBatchQueueUi() {
  views.renderBatchQueue(els, batchFiles, {
    onMove: (index, delta) => {
      const target = index + delta;
      if (target < 0 || target >= batchFiles.length) return;
      const [moved] = batchFiles.splice(index, 1);
      batchFiles.splice(target, 0, moved);
      refreshBatchQueueUi();
    },
    onRemove: (index) => {
      batchFiles.splice(index, 1);
      refreshBatchQueueUi();
    }
  });
}

function bindBatchControls() {
  els.batchModeSegment.querySelectorAll('.seg-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      batchMode = btn.dataset.value;
      syncSegment(els.batchModeSegment, batchMode);
      els.inpMergeTitle.classList.toggle('hidden', batchMode !== 'merge');
      els.btnRunBatch.textContent = batchMode === 'merge' ? '生成合订本' : '开始转档';
    });
  });

  els.btnSelectBatchFiles.addEventListener('click', async () => {
    const res = await bridge.selectBatchFiles();
    if (!res || res.canceled || !res.files.length) return;
    const added = addFilesToBatchQueue(res.files);
    showToast('success', `已添加 ${added} 个文件`);
  });

  els.btnClearBatchQueue.addEventListener('click', () => {
    batchFiles = [];
    refreshBatchQueueUi();
    els.batchProgressBox.classList.add('hidden');
  });

  els.btnRunBatch.addEventListener('click', () => {
    if (batchFiles.length === 0) {
      showToast('warn', '请先拖入或添加待处理的文件');
      return;
    }
    els.batchProgressBox.classList.remove('hidden');
    els.batchProgressFill.style.width = '0%';
    els.batchProgressPercent.textContent = '0%';
    els.batchProgressText.textContent = batchMode === 'merge' ? '正在整理合订本…' : '正在准备转档…';

    withButtonLock(els.btnRunBatch, async () => {
      const summary = await bridge.runBatchConvert({
        filePaths: batchFiles.map((f) => f.filePath),
        mergeMode: batchMode === 'merge',
        mergeTitle: els.inpMergeTitle.value.trim()
      });
      if (summary && summary.results) {
        views.renderBatchResults(els, summary, {
          onCopy: async (filePath) => {
            const res = await bridge.copyHistoryFile(filePath);
            showToast(res.ok ? 'success' : 'error', res.message);
          },
          onOpen: (filePath) => bridge.openFile(filePath),
          onReveal: (filePath) => bridge.revealFile(filePath)
        });
      }
      return summary;
    });
  });

  els.btnOpenOutputFromBatch.addEventListener('click', () => bridge.openOutputFolder());

  bridge.onBatchProgress((progress) => {
    if (!progress || !progress.total) return;
    const ratio = Math.min(100, Math.round((progress.current / progress.total) * 100));
    els.batchProgressBox.classList.remove('hidden');
    els.batchProgressFill.style.width = `${ratio}%`;
    els.batchProgressPercent.textContent = `${ratio}%`;
    const verb = progress.status === 'processing' ? '正在处理' : progress.status === 'done' ? '已完成' : '失败';
    els.batchProgressText.textContent = `(${progress.current}/${progress.total}) ${verb}：${progress.sourceName}`;
  });
}

function buildCommandCatalog() {
  const items = [
    { group: '快捷操作', title: '立即转档系统剪贴板内容', sub: latestState?.shortcutLabel || '⌘⇧V', run: () => els.btnConvertClipboard.click() },
    {
      group: '快捷操作',
      title: '另存为当前编辑文档（自选桌面或文件夹）',
      sub: '另存为',
      run: () => {
        switchTab('workspace');
        if (els.btnSaveAsConvert) els.btnSaveAsConvert.click();
      }
    },
    {
      group: '快捷操作',
      title: '更改默认导出保存文件夹',
      sub: '目录设置',
      run: () => {
        if (els.btnSelectOutputDir) els.btnSelectOutputDir.click();
      }
    },
    {
      group: '快捷操作',
      title: latestState?.settings?.redactEnabled ? '关闭隐私敏感信息脱敏' : '开启隐私敏感信息脱敏',
      sub: '隐私保护',
      run: () => saveSetting({ redactEnabled: !latestState?.settings?.redactEnabled })
    },
    {
      group: '快捷操作',
      title: visualEditEnabled ? '退出右侧成稿精修' : '开启右侧成稿精修（直接修改正文与表格）',
      sub: '成稿精修',
      run: () => {
        switchTab('workspace');
        if (els.btnToggleVisualEdit) els.btnToggleVisualEdit.click();
      }
    },
    {
      group: '快捷操作',
      title: getEffectiveShowMeta() ? '隐藏文档附加信息（时间、字数与版式标签）' : '添加文档附加信息（时间、字数与版式标签）',
      sub: '附加信息',
      run: () => {
        switchTab('workspace');
        if (els.btnQuickToggleMeta) els.btnQuickToggleMeta.click();
      }
    },
    {
      group: '快捷操作',
      title: '定制单篇文档信息（标题 / 作者署名 / 页眉水印）',
      sub: '文档信息',
      run: () => {
        switchTab('workspace');
        if (els.btnDocMetaPopover) els.btnDocMetaPopover.click();
      }
    },
    { group: '快捷操作', title: '切换到：工作台', sub: '导航', run: () => switchTab('workspace') },
    { group: '快捷操作', title: '切换到：排版与脱敏', sub: '导航', run: () => switchTab('templates') },
    { group: '快捷操作', title: '切换到：批量合订', sub: '导航', run: () => switchTab('batch') },
    { group: '快捷操作', title: '切换到：历史记录', sub: '导航', run: () => switchTab('history') },
    { group: '快捷操作', title: '切换到：设置与关于', sub: '导航', run: () => switchTab('system') },
    { group: '快捷操作', title: '切换外观：浅色模式', sub: '外观', run: () => saveSetting({ appearance: 'light' }, true) },
    { group: '快捷操作', title: '切换外观：深色模式', sub: '外观', run: () => saveSetting({ appearance: 'dark' }, true) },
    { group: '快捷操作', title: '切换外观：跟随系统', sub: '外观', run: () => saveSetting({ appearance: 'system' }, true) },
    { group: '输出格式', title: '切换格式为 PDF 文档 (.pdf)', sub: 'PDF', run: () => saveSetting({ format: 'pdf' }, true) },
    { group: '输出格式', title: '切换格式为 Word (.docx)', sub: 'Word', run: () => saveSetting({ format: 'docx' }, true) },
    { group: '输出格式', title: '切换格式为长图 PNG (.png)', sub: 'PNG', run: () => saveSetting({ format: 'png' }, true) },
    { group: '输出格式', title: '切换格式为离线网页 (.html)', sub: 'HTML', run: () => saveSetting({ format: 'html' }, true) },
    { group: '输出格式', title: '切换格式为 Markdown (.md)', sub: 'MD', run: () => saveSetting({ format: 'md' }, true) },
    { group: '输出格式', title: '切换格式为纯文本 (.txt)', sub: 'TXT', run: () => saveSetting({ format: 'txt' }, true) }
  ];

  (latestState?.themes || []).forEach((theme) => {
    items.push({
      group: '排版主题',
      title: `切换主题：${theme.name}`,
      sub: theme.tag || '主题',
      run: async () => {
        await saveSetting({ theme: theme.id }, true);
        showToast('success', `已切换文档主题：${theme.name}`);
      }
    });
  });

  (latestState?.templates || []).forEach((tpl) => {
    items.push({
      group: '场景模板',
      title: `套用模板：${tpl.name}`,
      sub: tpl.badge || '模板',
      run: async () => {
        const res = await bridge.applyTemplate(tpl.id);
        if (res.ok && res.state) {
          renderState(res.state);
          showToast('success', `已套用模板：${tpl.name}`);
        }
      }
    });
  });

  (latestState?.history || []).slice(0, 8).forEach((entry) => {
    items.push({
      group: '最近历史',
      title: entry.fileName || entry.title || '历史文档',
      sub: entry.sourceSnapshot ? '载入编辑' : (entry.format || '').toUpperCase(),
      run: () => {
        if (entry.sourceSnapshot && (entry.sourceSnapshot.text || entry.sourceSnapshot.html || entry.sourceSnapshot.editedHtml)) {
          restoreHistoryItemToWorkspace(entry);
        } else if (entry.exists) {
          bridge.openFile(entry.filePath);
        }
      }
    });
  });

  return items;
}

function bindDocumentCustomization() {
  if (els.livePreviewFrame) {
    els.livePreviewFrame.addEventListener('load', applyVisualEditToIframe);
  }

  if (els.btnToggleVisualEdit) {
    els.btnToggleVisualEdit.addEventListener('click', () => {
      const fmt = latestState?.settings?.format;
      if (fmt === 'txt' || fmt === 'md') {
        showToast('warn', '纯文本和 Markdown 预览不支持直接精修，请编辑左侧原文或切换为 PDF / Word / 长图 / HTML');
        return;
      }
      visualEditEnabled = !visualEditEnabled;
      syncVisualEditUi();
      applyVisualEditToIframe();
      if (visualEditEnabled) {
        showToast('success', '已开启成稿精修：点击右侧文字或表格单元格即可直接修改');
      }
    });
  }

  if (els.visualEditBar) {
    els.visualEditBar.querySelectorAll('.vedit-btn').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => execVisualFormatCommand(btn.dataset.cmd));
    });
  }

  if (els.btnResetVisualEdits) {
    els.btnResetVisualEdits.addEventListener('click', () => {
      saveUndoSnapshot('已还原为左侧原文（可恢复刚才的精修内容）');
      editedDocumentHtml = '';
      syncVisualEditUi();
      schedulePreview(true);
      scheduleDraftSave();
      showToast('success', '已还原为左侧原文排版');
    });
  }

  if (els.btnRestoreUndo) els.btnRestoreUndo.addEventListener('click', restoreUndoSnapshot);
  if (els.btnDismissUndo) els.btnDismissUndo.addEventListener('click', hideUndoBanner);

  chrome.bindPopover(els.btnDocMetaPopover, els.docMetaPopover, els.docMetaPopoverWrap);

  const updateMetaField = (key, value) => {
    docOverrides[key] = value;
    syncDocMetaInputsFromState();
    schedulePreview();
    scheduleDraftSave();
  };

  if (els.btnQuickToggleMeta) {
    els.btnQuickToggleMeta.addEventListener('click', () => {
      const next = !getEffectiveShowMeta();
      docOverrides.showMeta = next;
      syncDocMetaInputsFromState();
      schedulePreview(true);
      scheduleDraftSave();
      showToast('success', next ? '已添加生成时间、字数与版式标签' : '已隐藏文档附加信息');
    });
  }

  if (els.inpDocCustomTitle) els.inpDocCustomTitle.addEventListener('input', (e) => updateMetaField('customTitle', e.target.value));
  if (els.inpDocSubtitle) els.inpDocSubtitle.addEventListener('input', (e) => updateMetaField('subtitle', e.target.value));
  if (els.inpDocCustomHeader) els.inpDocCustomHeader.addEventListener('input', (e) => updateMetaField('customHeader', e.target.value));
  if (els.inpDocCustomWatermark) els.inpDocCustomWatermark.addEventListener('input', (e) => updateMetaField('customWatermark', e.target.value));
  if (els.chkDocShowMeta) els.chkDocShowMeta.addEventListener('change', (e) => updateMetaField('showMeta', e.target.checked));
  if (els.chkDocShowFooter) els.chkDocShowFooter.addEventListener('change', (e) => updateMetaField('showFooter', e.target.checked));

  if (els.btnResetDocMeta) {
    els.btnResetDocMeta.addEventListener('click', () => {
      docOverrides = {
        customTitle: '',
        subtitle: '',
        customHeader: '',
        customWatermark: '',
        showMeta: null,
        showFooter: true
      };
      syncDocMetaInputsFromState();
      schedulePreview(true);
      scheduleDraftSave();
      showToast('success', '已重置单篇文档信息');
    });
  }

  if (els.btnCancelOverwrite) {
    els.btnCancelOverwrite.addEventListener('click', () => {
      editingHistoryTarget = null;
      syncOverwriteBannerUi();
      showToast('success', '已取消关联原文件，后续导出将另存为新文件');
    });
  }
}

function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  bindSettingControls();
  bindBatchControls();
  bindDragAndDrop();
  chrome.bindSplitResizer(els);
  chrome.bindRail(els);
  chrome.bindPopover(els.btnQuickThemePicker, els.quickThemePopover, els.themePopoverWrap);
  chrome.bindCommandPalette(els, buildCommandCatalog);
  bindDocumentCustomization();

  if (els.btnQuickThemeCycle) {
    els.btnQuickThemeCycle.addEventListener('click', () => {
      const order = ['system', 'light', 'dark'];
      const cur = latestState?.settings?.appearance || 'system';
      saveSetting({ appearance: order[(order.indexOf(cur) + 1) % order.length] }, true);
    });
  }

  const insertMenu = chrome.bindPopover(els.btnInsertSnippet, els.insertMenuPopover, els.insertMenuWrap);
  if (els.insertMenuPopover) {
    els.insertMenuPopover.querySelectorAll('.popover-item').forEach((itemBtn) => {
      itemBtn.addEventListener('click', () => {
        insertSnippetAtCursor(itemBtn.dataset.snippet);
        insertMenu.close();
      });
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
    showToast('success', '已打开辅助功能设置，授权后点击刷新状态');
  });

  els.btnRefreshAccessibility.addEventListener('click', async () => {
    const trusted = await bridge.checkAccessibility();
    showToast(trusted ? 'success' : 'warn', trusted ? '自动粘贴权限已就绪' : '尚未检测到权限');
  });

  els.playgroundInput.addEventListener('paste', handlePlaygroundPaste);
  els.playgroundInput.addEventListener('input', () => {
    const hadEdited = Boolean(editedDocumentHtml);
    const hadRich = Boolean(capturedHtml && !justPastedRich);
    if (hadEdited || hadRich) {
      saveUndoSnapshot(hadEdited ? '左侧已修改，已留存刚才的右侧精修快照' : '左侧已修改，已留存原富文本表格快照');
    }
    if (justPastedRich) {
      justPastedRich = false;
    } else if (capturedHtml) {
      capturedHtml = '';
      refreshAttachments();
    }
    if (editedDocumentHtml) {
      editedDocumentHtml = '';
      syncVisualEditUi();
    }
    updateCounter();
    schedulePreview();
    scheduleDraftSave();
  });

  els.btnClearRich.addEventListener('click', () => {
    if (capturedHtml) saveUndoSnapshot('已转为纯文本，可恢复原富文本表格');
    capturedHtml = '';
    justPastedRich = false;
    refreshAttachments();
    schedulePreview(true);
  });

  els.selQuickSample.addEventListener('change', (e) => {
    const key = e.target.value;
    if (key && window.SAMPLE_DOCUMENTS[key]) {
      resetPlayground(window.SAMPLE_DOCUMENTS[key]);
    }
    e.target.value = '';
  });

  els.btnClearInput.addEventListener('click', () => {
    saveUndoSnapshot('已清空工作台，误操作可恢复');
    resetPlayground('');
  });

  els.btnImportFile.addEventListener('click', async () => {
    const res = await bridge.importLocalFile();
    if (!res || res.canceled) return;
    if (!res.ok) {
      showToast('error', res.message || '导入失败');
      return;
    }
    resetPlayground(res.doc.text || '', res.doc.html || '', capturedImages);
    showToast('success', `已导入：${res.doc.sourceName}`);
  });

  els.btnImportImages.addEventListener('click', async () => {
    const res = await bridge.importLocalImages();
    if (!res || res.canceled || !res.images.length) return;
    for (const img of res.images) {
      capturedImages.push({ src: img.src, caption: img.caption || `图片 ${capturedImages.length + 1}` });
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
        html: capturedHtml,
        editedHtml: editedDocumentHtml,
        images: capturedImages,
        customFileName: els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '',
        docOverrides: getNormalizedDocOverrides(),
        overwriteTarget: useOverwrite ? editingHistoryTarget : null,
        openAfter
      });
      if (useOverwrite && res && res.ok && res.file) {
        editingHistoryTarget = {
          id: res.file.id,
          filePath: res.file.filePath,
          fileName: res.file.fileName,
          format: res.file.format
        };
        syncOverwriteBannerUi();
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
          html: capturedHtml,
          editedHtml: editedDocumentHtml,
          images: capturedImages,
          customFileName: els.inpCustomFileName ? els.inpCustomFileName.value.trim() : '',
          docOverrides: getNormalizedDocOverrides(),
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

  els.inpHistorySearch.addEventListener('input', (e) => {
    historyFilter.keyword = e.target.value;
    renderHistorySection();
  });

  els.historyFormatFilter.querySelectorAll('.seg-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      historyFilter.format = btn.dataset.value;
      syncSegment(els.historyFormatFilter, historyFilter.format);
      renderHistorySection();
    });
  });

  if (els.btnSelectOutputDir) {
    els.btnSelectOutputDir.addEventListener('click', async () => {
      const res = await bridge.selectOutputFolder();
      if (!res || res.canceled) return;
      if (res.ok && res.state) {
        renderState(res.state);
        showToast('success', `已将默认保存目录切换至：${res.outputDir}`);
      }
    });
  }
  if (els.btnResetOutputDir) {
    els.btnResetOutputDir.addEventListener('click', async () => {
      await saveSetting({ customOutputDir: '' }, true);
      showToast('success', '已恢复为默认保存目录');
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
  refreshBatchQueueUi();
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
