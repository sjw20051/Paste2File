window.createVisualEditor = function createVisualEditor(ctx) {
  const { els, state, showToast, resetPlayground, schedulePreview, scheduleDraftSave } = ctx;
  let undoBannerTimer = null;
  let lastUndoSnapshot = null;

  function getEffectiveShowMeta() {
    if (typeof state.docOverrides.showMeta === 'boolean') return state.docOverrides.showMeta;
    return Boolean(state.latest?.settings?.showDocMeta);
  }

  function getNormalizedDocOverrides() {
    const ov = state.docOverrides;
    return {
      customTitle: String(ov.customTitle || '').trim(),
      subtitle: String(ov.subtitle || '').trim(),
      customHeader: String(ov.customHeader || '').trim(),
      customWatermark: String(ov.customWatermark || '').trim(),
      showMeta: getEffectiveShowMeta(),
      metaExplicit: typeof ov.showMeta === 'boolean',
      showFooter: ov.showFooter !== false
    };
  }

  function hasCustomDocOverrides() {
    const ov = getNormalizedDocOverrides();
    const defaultMeta = Boolean(state.latest?.settings?.showDocMeta);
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
    const isDirty = Boolean(state.editedHtml);
    if (els.btnToggleVisualEdit) {
      els.btnToggleVisualEdit.classList.toggle('active', state.visualEditEnabled || isDirty);
      els.btnToggleVisualEdit.setAttribute('aria-pressed', String(state.visualEditEnabled));
      els.btnToggleVisualEdit.textContent = state.visualEditEnabled ? '精修中' : (isDirty ? '已精修' : '精修成稿');
    }
    if (els.visualEditBar) {
      els.visualEditBar.classList.toggle('hidden', !state.visualEditEnabled);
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
    if (!text && !state.capturedHtml && !state.editedHtml && state.capturedImages.length === 0) return;

    lastUndoSnapshot = {
      text,
      html: state.capturedHtml,
      editedHtml: state.editedHtml,
      images: state.capturedImages.map((img) => ({ ...img })),
      customFileName,
      docOverrides: { ...state.docOverrides },
      overwriteTarget: state.editingHistoryTarget ? { ...state.editingHistoryTarget } : null
    };

    if (els.undoBanner && els.undoBannerText) {
      els.undoBannerText.textContent = reasonLabel || '已自动留存最近快照，可随时恢复';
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
    showToast('success', '已一键恢复上一次内容');
  }

  function syncOverwriteBannerUi() {
    if (!els.overwriteBanner) return;
    if (!state.editingHistoryTarget || !state.editingHistoryTarget.filePath) {
      els.overwriteBanner.classList.add('hidden');
      return;
    }
    els.overwriteTargetName.textContent = state.editingHistoryTarget.fileName || '历史文档';
    els.overwriteBanner.classList.remove('hidden');
  }

  function getPreviewDoc() {
    const frame = els.livePreviewFrame;
    if (!frame) return null;
    try {
      return frame.contentDocument || null;
    } catch {
      return null;
    }
  }

  function applyVisualEditToIframe() {
    const doc = getPreviewDoc();
    if (!doc || !doc.body) return;

    doc.body.classList.toggle('is-editing-doc', state.visualEditEnabled);
    const editableNodes = [
      doc.querySelector('[data-editable-root]'),
      doc.querySelector('[data-editable-title]'),
      doc.querySelector('[data-editable-subtitle]')
    ].filter(Boolean);

    editableNodes.forEach((node) => {
      node.setAttribute('contenteditable', state.visualEditEnabled ? 'true' : 'false');
      node.setAttribute('spellcheck', 'false');
    });

    if (state.visualEditEnabled && !doc.body.dataset.miaotieBound) {
      doc.body.dataset.miaotieBound = '1';
      const captureChanges = () => {
        const latestRoot = doc.querySelector('[data-editable-root]');
        if (latestRoot) state.editedHtml = latestRoot.innerHTML;

        const latestTitle = doc.querySelector('[data-editable-title]');
        if (latestTitle && latestTitle.textContent.trim()) {
          state.docOverrides.customTitle = latestTitle.textContent.trim().slice(0, 80);
          syncDocMetaInputsFromState();
          if (els.previewTitleHint) els.previewTitleHint.textContent = state.docOverrides.customTitle;
        }

        const latestSub = doc.querySelector('[data-editable-subtitle]');
        if (latestSub) {
          state.docOverrides.subtitle = latestSub.textContent.trim().slice(0, 120);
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
    if (!state.visualEditEnabled) return;
    const doc = getPreviewDoc();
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
      state.editedHtml = latestRoot.innerHTML;
      syncVisualEditUi();
      scheduleDraftSave();
    }
  }

  function bind() {
    if (els.livePreviewFrame) {
      els.livePreviewFrame.addEventListener('load', applyVisualEditToIframe);
    }

    if (els.btnToggleVisualEdit) {
      els.btnToggleVisualEdit.addEventListener('click', () => {
        const fmt = state.latest?.settings?.format;
        if (fmt === 'txt' || fmt === 'md') {
          showToast('warn', '纯文本和 Markdown 预览不支持可视化精修，请直接编辑左侧或切换为 PDF / Word / 长图 / HTML');
          return;
        }
        state.visualEditEnabled = !state.visualEditEnabled;
        syncVisualEditUi();
        applyVisualEditToIframe();
        if (state.visualEditEnabled) {
          showToast('success', '已开启成稿精修：点击右侧任意文字或表格单元格即可直接改稿');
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
        saveUndoSnapshot('已还原为左侧原文（可一键恢复刚才的精修）');
        state.editedHtml = '';
        syncVisualEditUi();
        schedulePreview(true);
        scheduleDraftSave();
        showToast('success', '已还原为左侧原文排版');
      });
    }

    if (els.btnRestoreUndo) els.btnRestoreUndo.addEventListener('click', restoreUndoSnapshot);
    if (els.btnDismissUndo) els.btnDismissUndo.addEventListener('click', hideUndoBanner);

    const closeDocMeta = () => {
      if (!els.docMetaPopover) return;
      els.docMetaPopover.classList.add('hidden');
      if (els.btnDocMetaPopover) els.btnDocMetaPopover.setAttribute('aria-expanded', 'false');
    };

    if (els.btnDocMetaPopover && els.docMetaPopover) {
      els.btnDocMetaPopover.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = els.docMetaPopover.classList.contains('hidden');
        els.docMetaPopover.classList.toggle('hidden', !willOpen);
        els.btnDocMetaPopover.setAttribute('aria-expanded', String(willOpen));
      });
      document.addEventListener('click', (e) => {
        if (els.docMetaPopoverWrap && !els.docMetaPopoverWrap.contains(e.target)) {
          closeDocMeta();
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeDocMeta();
      });
    }

    const updateMetaField = (key, value) => {
      state.docOverrides[key] = value;
      syncDocMetaInputsFromState();
      schedulePreview();
      scheduleDraftSave();
    };

    if (els.btnQuickToggleMeta) {
      els.btnQuickToggleMeta.addEventListener('click', () => {
        const next = !getEffectiveShowMeta();
        state.docOverrides.showMeta = next;
        syncDocMetaInputsFromState();
        schedulePreview(true);
        scheduleDraftSave();
        showToast('success', next ? '已一键添加生成时间、字数与版式标签' : '已取消文档附加时间与版式标签');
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
        state.docOverrides = {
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
        state.editingHistoryTarget = null;
        syncOverwriteBannerUi();
        showToast('success', '已取消关联原文件，后续导出将另存为新文件');
      });
    }
  }

  return {
    getEffectiveShowMeta,
    getNormalizedDocOverrides,
    hasCustomDocOverrides,
    syncDocMetaInputsFromState,
    syncVisualEditUi,
    saveUndoSnapshot,
    syncOverwriteBannerUi,
    bind
  };
};
