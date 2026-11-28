window.DesktopViews = (() => {
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (key === 'onClick') {
        node.addEventListener('click', val);
      } else if (val !== undefined && val !== null) {
        node[key] = val;
      }
    }
    for (const child of children) {
      if (child !== undefined && child !== null) node.append(child);
    }
    return node;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
      const chip = el(
        'div',
        { className: 'thumb-chip' },
        el('img', { src, alt: `附带图片 ${index + 1}` }),
        el('button', {
          type: 'button',
          className: 'thumb-remove',
          textContent: '×',
          onClick: () => onRemoveImage(index)
        })
      );
      els.pastedImagesBar.appendChild(chip);
    });
    els.pastedImagesBar.classList.remove('hidden');
  }

  function renderShortcuts(container, state, onSelect) {
    container.innerHTML = '';
    state.shortcuts.forEach((preset) => {
      const btn = el(
        'button',
        {
          type: 'button',
          className: `shortcut-option ${state.settings.shortcut === preset.value ? 'active' : ''}`,
          onClick: () => onSelect(preset.value)
        },
        el('div', {
          className: 'shortcut-option-key',
          textContent: state.isMac ? preset.macLabel : preset.winLabel
        }),
        el('div', { className: 'shortcut-option-desc', textContent: preset.desc })
      );
      container.appendChild(btn);
    });
  }

  function buildHistoryRow(item, handlers) {
    const missing = item.exists ? '' : ' · 文件已清理';
    const metaText = `${formatTime(item.createdAt)} · 约 ${item.charCount || 0} 字 · ${formatBytes(item.sizeBytes)}${missing}`;

    const info = el(
      'div',
      { className: 'history-main' },
      el(
        'div',
        { className: 'history-title-row' },
        el('span', { className: `fmt-tag fmt-${item.format}`, textContent: item.format }),
        el('span', { className: 'history-name', textContent: item.fileName, title: item.fileName })
      ),
      el('div', { className: 'history-meta', textContent: metaText })
    );

    const disabled = !item.exists;
    const actions = el(
      'div',
      { className: 'history-actions' },
      el('button', {
        className: 'btn btn-primary btn-sm',
        textContent: '复制文件',
        disabled,
        onClick: () => handlers.onCopy(item.filePath)
      }),
      el('button', {
        className: 'btn btn-secondary btn-sm',
        textContent: '打开',
        disabled,
        onClick: () => handlers.onOpen(item.filePath)
      }),
      el('button', {
        className: 'btn btn-ghost btn-sm',
        textContent: '定位',
        disabled,
        onClick: () => handlers.onReveal(item.filePath)
      })
    );

    return el('div', { className: 'history-item' }, info, actions);
  }

  function renderHistory(els, history, handlers) {
    els.historyCount.textContent = String(history.length);
    els.historyList.innerHTML = '';

    if (history.length === 0) {
      els.historyList.appendChild(
        el('div', {
          className: 'history-empty',
          textContent: '暂无转换记录。复制长文本、表格或截图后按快捷键即可自动生成。'
        })
      );
      return;
    }

    history.forEach((item) => {
      els.historyList.appendChild(buildHistoryRow(item, handlers));
    });
  }

  return {
    renderRichAttachments,
    renderShortcuts,
    renderHistory
  };
})();
