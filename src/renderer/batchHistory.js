window.createBatchHistory = function createBatchHistory(ctx) {
  const {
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
  } = ctx;

  let dragDepth = 0;

  function refreshBatchQueueUi() {
    views.renderBatchQueue(els, state.batchFiles, {
      onMove: (index, delta) => {
        const target = index + delta;
        if (target < 0 || target >= state.batchFiles.length) return;
        const [moved] = state.batchFiles.splice(index, 1);
        state.batchFiles.splice(target, 0, moved);
        refreshBatchQueueUi();
      },
      onRemove: (index) => {
        state.batchFiles.splice(index, 1);
        refreshBatchQueueUi();
      }
    });
  }

  function addFilesToBatchQueue(files) {
    const existing = new Set(state.batchFiles.map((f) => f.filePath));
    let added = 0;
    for (const file of files || []) {
      if (!existing.has(file.filePath)) {
        state.batchFiles.push(file);
        existing.add(file.filePath);
        added += 1;
      }
    }
    refreshBatchQueueUi();
    return added;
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
    if (item.format && state.latest?.settings?.format !== item.format) {
      saveSetting({ format: item.format }, true);
    }
    const note = snap.imageCount > 0 ? '（原附带图片需重新拖入）' : '';
    showToast('success', `已载入「${item.title || item.fileName}」，可直接精修并覆盖更新${note}`);
  }

  function renderHistorySection() {
    if (!state.latest) return;
    views.renderHistory(els, state.latest.history || [], state.historyFilter, {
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

      if (res.batchCandidates.length > 1 || (state.activeTab === 'batch' && res.batchCandidates.length > 0)) {
        const added = addFilesToBatchQueue(res.batchCandidates);
        switchTab('batch');
        showToast('success', `已将 ${added} 个文档加入批量队列`);
        return;
      }

      let handled = false;
      if (res.docs.length > 0) {
        const doc = res.docs[0];
        state.capturedHtml = doc.html || '';
        els.playgroundInput.value = doc.text || '';
        state.justPastedRich = false;
        handled = true;
        switchTab('workspace');
        showToast('success', `已载入：${doc.sourceName}`);
      }

      if (res.images.length > 0) {
        for (const img of res.images) {
          state.capturedImages.push({ src: img.src, caption: img.caption || `图片 ${state.capturedImages.length + 1}` });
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

  function bindBatchControls() {
    els.batchModeSegment.querySelectorAll('.seg-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.batchMode = btn.dataset.value;
        syncSegment(els.batchModeSegment, state.batchMode);
        els.inpMergeTitle.classList.toggle('hidden', state.batchMode !== 'merge');
        els.btnRunBatch.textContent = state.batchMode === 'merge' ? '生成合订本' : '开始转档';
      });
    });

    els.btnSelectBatchFiles.addEventListener('click', async () => {
      const res = await bridge.selectBatchFiles();
      if (!res || res.canceled || !res.files.length) return;
      const added = addFilesToBatchQueue(res.files);
      showToast('success', `已添加 ${added} 个文件`);
    });

    els.btnClearBatchQueue.addEventListener('click', () => {
      state.batchFiles = [];
      refreshBatchQueueUi();
      els.batchProgressBox.classList.add('hidden');
    });

    els.btnRunBatch.addEventListener('click', () => {
      if (state.batchFiles.length === 0) {
        showToast('warn', '请先拖入或添加待处理的文件');
        return;
      }
      els.batchProgressBox.classList.remove('hidden');
      els.batchProgressFill.style.width = '0%';
      els.batchProgressPercent.textContent = '0%';
      els.batchProgressText.textContent = state.batchMode === 'merge' ? '正在整理合订本…' : '正在准备转档…';

      withButtonLock(els.btnRunBatch, async () => {
        const summary = await bridge.runBatchConvert({
          filePaths: state.batchFiles.map((f) => f.filePath),
          mergeMode: state.batchMode === 'merge',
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

  function bindHistoryControls() {
    els.inpHistorySearch.addEventListener('input', (e) => {
      state.historyFilter.keyword = e.target.value;
      renderHistorySection();
    });

    els.historyFormatFilter.querySelectorAll('.seg-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.historyFilter.format = btn.dataset.value;
        syncSegment(els.historyFormatFilter, state.historyFilter.format);
        renderHistorySection();
      });
    });
  }

  function bind() {
    bindBatchControls();
    bindHistoryControls();
    bindDragAndDrop();
  }

  return {
    refreshBatchQueueUi,
    restoreHistoryItemToWorkspace,
    renderHistorySection,
    bind
  };
};
