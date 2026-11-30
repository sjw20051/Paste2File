/**
 * 模块名称：桌面端主界面交互控制器（无框原生极简版）
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：驱动左侧毛玻璃导航、浅/深色外观同步、通栏双屏实时预览、全窗口文档与多图拖拽、
 *           图片排序与图注、隐私脱敏规则、批量合订本调度及运行诊断刷新。
 */

const bridge = window.desktopBridge;
const views = window.DesktopViews;

let toastTimer = null;
let previewTimer = null;
let previewSeq = 0;
let dragDepth = 0;

let latestState = null;
let activeTab = 'workspace';
let capturedHtml = '';
let capturedImages = [];
let justPastedRich = false;
let batchFiles = [];
let batchMode = 'single';
let historyFilter = { keyword: '', format: 'all' };

const TAB_TITLES = {
  workspace: '工作台',
  templates: '排版与脱敏',
  batch: '批量合订',
  history: '历史记录',
  system: '设置与关于'
};

const ELEMENT_IDS = [
  'brandShortName', 'brandAppName', 'brandVersionTag', 'stageHeading',
  'activeProfileBadge', 'hotkeyBadge', 'inlineHotkeyText', 'trayLocationHint',
  'appearanceSegment', 'chkQuickRedact', 'quickRedactLabel',
  'shortcutAlert', 'shortcutAlertText', 'accessibilityBanner', 'accessibilityOkBadge',
  'btnConvertClipboard', 'btnOpenAccessibility', 'btnRefreshAccessibility',
  'btnReadClipboard', 'btnImportFile', 'btnImportImages', 'selQuickSample', 'btnClearInput',
  'richStatusBar', 'richStatusText', 'btnClearRich', 'pastedImagesBar',
  'playgroundInput', 'charCounter', 'quickFormatSegment', 'quickStyleSegment',
  'btnPreviewConvert', 'btnCopyConvert', 'detectedModeBadge', 'previewTitleHint',
  'metricMedia', 'metricPages', 'metricReadTime', 'metricRedact', 'livePreviewFrame',
  'templateGrid', 'inpTemplateName', 'inpTemplateDesc', 'btnSaveTemplate',
  'formatSegment', 'pdfStyleSegment', 'pdfStyleRow', 'selPdfOrientation', 'selPdfMargin',
  'selPdfPageNumber', 'themeGrid', 'typographyRow', 'selFontScale', 'selLineHeight',
  'richFormatRow', 'dialogueRow', 'tocRow', 'headerWatermarkRow',
  'chkPreserveRich', 'chkDetectDialogue', 'chkIncludeToc',
  'inpHeaderText', 'inpWatermarkText', 'selFilenamePattern', 'inpFilenamePrefix',
  'chkRedactEnabled', 'chkRulePhone', 'chkRuleIdCard', 'chkRuleEmail',
  'chkRuleBankCard', 'chkRuleSecretKey', 'chkRuleIpv4', 'txtCustomRedactTerms',
  'batchCount', 'btnSelectBatchFiles', 'btnClearBatchQueue', 'btnRunBatch',
  'batchModeSegment', 'inpMergeTitle', 'batchActiveSpec', 'batchQueueSummary',
  'batchProgressBox', 'batchProgressText', 'batchProgressPercent', 'batchProgressFill',
  'batchQueueList', 'batchResultCard', 'batchResultSummary', 'batchResultList',
  'btnOpenOutputFromBatch',
  'statTotalCount', 'statFormatSplit', 'statTotalChars', 'statDiskFiles', 'statDiskBytes',
  'inpHistorySearch', 'historyFormatFilter', 'btnOpenDirFromHistory', 'btnClearHistory',
  'historyList', 'historyCount',
  'shortcutOptions', 'selGuardMinChars', 'chkClipboardGuard', 'chkAutoPaste',
  'chkNotification', 'selCleanupDays', 'chkOpenAtLogin',
  'outputDirText', 'btnOpenOutputDir', 'btnResetSettings',
  'btnRefreshDiagnostics', 'aboutIdentityList', 'aboutEnvList', 'diagChecksList',
  'aboutCapabilities', 'dropOverlay', 'toast'
];

const els = Object.fromEntries(ELEMENT_IDS.map((id) => [id, document.getElementById(id)]));

const CHECKBOX_BINDINGS = [
  ['chkPreserveRich', 'preserveRichFormat'],
  ['chkDetectDialogue', 'detectDialogue'],
  ['chkIncludeToc', 'includeToc'],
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

function schedulePreview(immediate = false) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(runPreviewNow, immediate ? 0 : 160);
}

async function runPreviewNow() {
  const currentSeq = ++previewSeq;
  try {
    const res = await bridge.renderPreview({
      text: els.playgroundInput.value,
      html: capturedHtml,
      images: capturedImages
    });
    if (currentSeq !== previewSeq || !res) return;
    views.renderAnalysisMetrics(els, res.analysis, Boolean(latestState?.settings?.redactEnabled));
    els.livePreviewFrame.srcdoc = res.html || '';
  } catch (err) {
    console.warn('[preview] 实时预览刷新失败:', err);
  }
}

function resetPlayground(text = '', html = '', images = []) {
  capturedHtml = html;
  capturedImages = (images || []).map((img, i) => (
    typeof img === 'string' ? { src: img, caption: `图片 ${i + 1}` } : { src: img.src, caption: img.caption || '' }
  ));
  justPastedRich = false;
  els.playgroundInput.value = text;
  refreshAttachments();
  updateCounter();
  schedulePreview(true);
}

function syncSegment(container, activeValue, selector = '.seg-opt, .mode-seg') {
  if (!container) return;
  container.querySelectorAll(selector).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === activeValue);
  });
}

function formatActiveProfile(settings, themes) {
  const themeName = (themes || []).find((t) => t.id === settings.theme)?.name || '晴空苹果蓝';
  if (settings.format === 'txt') return 'TXT · UTF-8 BOM';
  if (settings.format === 'md') return 'Markdown · 反向清洗';
  const fmtMap = { pdf: 'PDF', docx: 'Word', html: 'HTML' };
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

  els.chkQuickRedact.checked = Boolean(settings.redactEnabled);
  const toggleEl = els.chkQuickRedact.closest('.toolbar-toggle');
  if (toggleEl) toggleEl.classList.toggle('active', Boolean(settings.redactEnabled));
  els.quickRedactLabel.textContent = settings.redactEnabled ? '隐私脱敏已开' : '隐私脱敏';

  els.shortcutAlert.classList.toggle('hidden', !state.shortcutError);
  if (state.shortcutError) {
    els.shortcutAlertText.textContent = state.shortcutError;
  }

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
  [els.pdfStyleRow, els.typographyRow, els.dialogueRow, els.tocRow, els.headerWatermarkRow].forEach((row) => {
    if (row) row.style.opacity = visualAlpha;
  });
  els.quickStyleSegment.style.opacity = (settings.format === 'pdf' || settings.format === 'html') ? '1' : '0.35';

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

  views.renderThemeGrid(els.themeGrid, state.themes, settings.theme, (theme) => saveSetting({ theme }));
  views.renderShortcuts(els.shortcutOptions, state, (shortcut) => saveSetting({ shortcut }));
  views.renderStats(els, state.stats);
  renderHistorySection();
  schedulePreview();
}

function renderHistorySection() {
  if (!latestState) return;
  views.renderHistory(els, latestState.history || [], historyFilter, {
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
      added += 1;
    }
  }
  refreshBatchQueueUi();
  return added;
}

function bindDragAndDrop() {
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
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

function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  bindSettingControls();
  bindBatchControls();
  bindDragAndDrop();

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
    if (justPastedRich) {
      justPastedRich = false;
    } else if (capturedHtml) {
      capturedHtml = '';
      refreshAttachments();
    }
    updateCounter();
    schedulePreview();
  });

  els.btnClearRich.addEventListener('click', () => {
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

  els.btnClearInput.addEventListener('click', () => resetPlayground(''));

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
  resetPlayground(window.SAMPLE_DOCUMENTS.dialogue);
  await refreshDiagnostics();
}

init();
