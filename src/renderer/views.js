window.DesktopViews = (() => {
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

  function renderRichAttachments(els, html, images, onRemoveImage) {
    const hasTable = /<table[\s>]/i.test(html);
    const hasImg = /<img[\s>]/i.test(html);

    if (html && (hasTable || hasImg)) {
      const parts = [];
      if (hasTable) parts.push('表格');
      if (hasImg) parts.push('图片');
      els.richStatusText.textContent = `已捕获富文本原格式（含${parts.join('与')}），导出 PDF 时将自动保留`;
      els.richStatusBar.classList.remove('hidden');
    } else {
      els.richStatusBar.classList.add('hidden');
    }

    els.pastedImagesBar.innerHTML = '';
    if (images.length === 0) {
      els.pastedImagesBar.classList.add('hidden');
      return;
    }

    images.forEach((src, index) => {
      const chip = document.createElement('div');
      chip.className = 'thumb-chip';

      const img = document.createElement('img');
      img.src = src;
      img.alt = `附带图片 ${index + 1}`;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'thumb-remove';
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => onRemoveImage(index));

      chip.append(img, removeBtn);
      els.pastedImagesBar.appendChild(chip);
    });
    els.pastedImagesBar.classList.remove('hidden');
  }

  function renderShortcuts(container, state, onSelect) {
    container.innerHTML = '';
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
      btn.addEventListener('click', () => onSelect(preset.value));
      container.appendChild(btn);
    });
  }

  function renderHistory(els, history, handlers) {
    els.historyCount.textContent = String(history.length);
    els.historyList.innerHTML = '';

    if (history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = '暂无转换记录。复制长文本、表格或截图后按快捷键即可自动生成。';
      els.historyList.appendChild(empty);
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
      btnCopy.addEventListener('click', () => handlers.onCopy(item.filePath));

      const btnOpen = document.createElement('button');
      btnOpen.className = 'btn btn-secondary btn-sm';
      btnOpen.textContent = '打开';
      btnOpen.disabled = !item.exists;
      btnOpen.addEventListener('click', () => handlers.onOpen(item.filePath));

      const btnReveal = document.createElement('button');
      btnReveal.className = 'btn btn-ghost btn-sm';
      btnReveal.textContent = '定位';
      btnReveal.disabled = !item.exists;
      btnReveal.addEventListener('click', () => handlers.onReveal(item.filePath));

      actions.append(btnCopy, btnOpen, btnReveal);
      row.append(info, actions);
      els.historyList.appendChild(row);
    });
  }

  return {
    renderRichAttachments,
    renderShortcuts,
    renderHistory
  };
})();
