/**
 * 模块名称：桌面端无框极简视图组件渲染器
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：以纯净 DOM API 渲染极简无边框列表、纸片主题色卡、图片图注条、
 *           底部状态栏指标、可调序批量队列、历史列表与健康检查清单。
 */

window.DesktopViews = (() => {
  const MODE_LABEL_MAP = {
    dialogue: '对话卡片',
    'rich-html': '图文表格',
    markdown: '结构长文',
    image: '图片转档',
    edited: '精修成稿',
    text: '纯文本'
  };

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (key === 'onClick') {
        node.addEventListener('click', val);
      } else if (key === 'onInput') {
        node.addEventListener('input', val);
      } else if (key === 'style' && typeof val === 'object') {
        Object.assign(node.style, val);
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

  function renderRichAttachments(els, html, images, handlers) {
    const hasTable = /<table[\s>]/i.test(html);
    const hasImg = /<img[\s>]/i.test(html);

    if (html && (hasTable || hasImg)) {
      const parts = [];
      if (hasTable) parts.push('表格');
      if (hasImg) parts.push('图片');
      els.richStatusText.textContent = `已捕获富文本原格式（含${parts.join('与')}）`;
      els.richStatusBar.classList.remove('hidden');
    } else {
      els.richStatusBar.classList.add('hidden');
    }

    els.pastedImagesBar.innerHTML = '';
    if (!images || images.length === 0) {
      els.pastedImagesBar.classList.add('hidden');
      return;
    }

    images.forEach((item, index) => {
      const src = typeof item === 'string' ? item : item.src;
      const caption = typeof item === 'object' ? (item.caption || '') : '';
      els.pastedImagesBar.appendChild(
        el(
          'div',
          { className: 'img-row' },
          el('img', { className: 'img-thumb', src, alt: caption || `图片 ${index + 1}` }),
          el('input', {
            type: 'text',
            className: 'img-caption-input',
            value: caption,
            placeholder: `图 ${index + 1} 图注（可选）`,
            onInput: (e) => handlers.onCaption(index, e.target.value)
          }),
          el(
            'div',
            { className: 'img-ops' },
            el('button', {
              type: 'button',
              className: 'icon-mini-btn',
              title: '上移',
              textContent: '↑',
              disabled: index === 0,
              onClick: () => handlers.onMove(index, -1)
            }),
            el('button', {
              type: 'button',
              className: 'icon-mini-btn',
              title: '下移',
              textContent: '↓',
              disabled: index === images.length - 1,
              onClick: () => handlers.onMove(index, 1)
            }),
            el('button', {
              type: 'button',
              className: 'icon-mini-btn',
              title: '移除',
              textContent: '×',
              onClick: () => handlers.onRemove(index)
            })
          )
        )
      );
    });
    els.pastedImagesBar.classList.remove('hidden');
  }

  function renderAnalysisMetrics(els, analysis, redactEnabled) {
    if (!analysis || analysis.isEmpty) {
      els.detectedModeBadge.textContent = '等待输入';
      els.previewTitleHint.textContent = '实时成稿预览';
      els.metricMedia.textContent = '0 表 / 0 图';
      els.metricPages.textContent = '0 页';
      els.metricReadTime.textContent = '0 分钟';
      els.metricRedact.textContent = '敏感项 0';
      return;
    }

    els.detectedModeBadge.textContent = analysis.modeLabel || '结构化长文';
    els.previewTitleHint.textContent = analysis.suggestedTitle || '未命名文档';
    els.metricMedia.textContent = `${analysis.tableCount || 0} 表 / ${analysis.imageCount || 0} 图`;
    els.metricPages.textContent = `约 ${analysis.estimatedPages || 1} 页`;
    els.metricReadTime.textContent = `${analysis.readMinutes || 1} 分钟阅读`;
    const hits = analysis.redactHitCount || 0;
    els.metricRedact.textContent = hits > 0 ? (redactEnabled ? `已脱敏 ${hits} 处` : `检出 ${hits} 处敏感项`) : '敏感项 0';
    els.metricRedact.title = analysis.redactSummary || '';
  }

  function renderTemplates(container, templates, themes, handlers) {
    container.innerHTML = '';
    const themeNameMap = Object.fromEntries((themes || []).map((t) => [t.id, t.name]));

    (templates || []).forEach((tpl) => {
      const patch = tpl.patch || {};
      const fmtMap = { pdf: 'PDF', docx: 'Word', png: 'PNG', html: 'HTML', md: 'Markdown', txt: 'TXT' };
      const fmt = fmtMap[patch.format] || 'PDF';
      const orient = patch.pdfOrientation === 'landscape' ? '横向 ' : '';
      const style = patch.format === 'md' || patch.format === 'txt'
        ? ''
        : ` · ${orient}${patch.pdfStyle === 'a4' ? 'A4' : '移动版'} · ${themeNameMap[patch.theme] || '晴空苹果蓝'}`;

      container.appendChild(
        el(
          'div',
          { className: 'template-row' },
          el(
            'div',
            { className: 'template-main' },
            el(
              'div',
              { className: 'template-title-row' },
              el('span', { className: 'template-name', textContent: tpl.name }),
              el('span', { className: 'template-spec', textContent: `${fmt}${style}` })
            ),
            tpl.desc ? el('p', { className: 'template-desc', textContent: tpl.desc }) : null
          ),
          el(
            'div',
            { className: 'row-actions' },
            !tpl.builtin
              ? el('button', {
                  type: 'button',
                  className: 'flat-btn flat-danger',
                  textContent: '删除',
                  onClick: () => handlers.onDelete(tpl.id)
                })
              : null,
            el('button', {
              type: 'button',
              className: 'flat-btn',
              textContent: '套用',
              onClick: () => handlers.onApply(tpl.id, tpl.name)
            })
          )
        )
      );
    });
  }

  function buildMiniPaperSpecimen(theme) {
    const paperStyle = {
      background: theme.paperBg || '#FFFFFF',
      borderColor: theme.ruleColor || '#E5E7EB',
      color: theme.ink || '#18181B'
    };
    const headClass = `specimen-head specimen-${theme.id}`;
    const headStyle = {
      borderColor: theme.headerBorder || theme.accent,
      '--spec-accent': theme.accent,
      '--spec-ink': theme.ink || '#18181B',
      '--spec-rule': theme.ruleColor || '#E5E7EB'
    };
    return el(
      'div',
      { className: 'theme-specimen', style: paperStyle },
      el(
        'div',
        { className: headClass, style: headStyle },
        el('span', {
          className: 'specimen-title',
          textContent: theme.id === 'editorial' || theme.id === 'academic' ? 'Aa 典雅' : (theme.id === 'technical' ? '01_SPEC' : 'Aa 标题'),
          style: { fontFamily: theme.headingFont || 'inherit', color: theme.ink || '#18181B' }
        }),
        el('span', { className: 'specimen-dot', style: { background: theme.accent } })
      ),
      el('div', { className: 'specimen-line w-85', style: { background: theme.ink || '#18181B' } }),
      el('div', { className: 'specimen-line w-65', style: { background: theme.mutedInk || '#6B7280' } }),
      el('div', { className: 'specimen-bar', style: { background: theme.surfaceBg || '#F3F4F6', borderLeftColor: theme.accent } })
    );
  }

  function renderThemeGrid(container, themes, activeThemeId, onSelect, compact = false) {
    if (!container) return;
    container.innerHTML = '';
    (themes || []).forEach((theme) => {
      container.appendChild(
        el(
          'button',
          {
            type: 'button',
            className: `theme-tile ${compact ? 'theme-tile-compact' : ''} ${theme.id === activeThemeId ? 'active' : ''}`,
            onClick: () => onSelect(theme.id)
          },
          buildMiniPaperSpecimen(theme),
          el(
            'div',
            { className: 'theme-meta-row' },
            el('span', { className: 'theme-name', textContent: theme.name }),
            theme.tag ? el('span', { className: 'theme-tag', textContent: theme.tag }) : null
          ),
          !compact ? el('div', { className: 'theme-sub', textContent: theme.desc.split('，')[0] }) : null
        )
      );
    });
  }

  function renderShortcuts(container, state, onSelect) {
    container.innerHTML = '';
    (state.shortcuts || []).forEach((preset) => {
      container.appendChild(
        el(
          'button',
          {
            type: 'button',
            className: `shortcut-choice ${state.settings.shortcut === preset.value ? 'active' : ''}`,
            onClick: () => onSelect(preset.value)
          },
          el('span', {
            className: 'shortcut-key',
            textContent: state.isMac ? preset.macLabel : preset.winLabel
          }),
          el('span', { className: 'shortcut-desc', textContent: preset.desc })
        )
      );
    });
  }

  function renderBatchQueue(els, files, handlers) {
    els.batchCount.textContent = String(files.length);
    els.batchCount.classList.toggle('is-zero', files.length === 0);
    els.batchQueueSummary.textContent = `${files.length} 个文件`;
    els.batchQueueList.innerHTML = '';

    if (files.length === 0) {
      els.batchQueueList.appendChild(
        el('div', {
          className: 'empty-state',
          textContent: '拖入多个 .txt / .md / .html 文件至此窗口，或点击上方“添加文件…”开始排队'
        })
      );
      return;
    }

    files.forEach((file, index) => {
      els.batchQueueList.appendChild(
        el(
          'div',
          { className: 'list-row' },
          el(
            'div',
            { className: 'row-main' },
            el(
              'div',
              { className: 'row-title-line' },
              el('span', { className: 'fmt-text', textContent: `#${index + 1}` }),
              el('span', { className: 'row-name', textContent: file.fileName, title: file.filePath })
            ),
            el('div', { className: 'row-meta', textContent: `${formatBytes(file.sizeBytes)} · ${file.filePath}` })
          ),
          el(
            'div',
            { className: 'row-actions' },
            el('button', {
              type: 'button',
              className: 'icon-mini-btn',
              title: '上移',
              textContent: '↑',
              disabled: index === 0,
              onClick: () => handlers.onMove(index, -1)
            }),
            el('button', {
              type: 'button',
              className: 'icon-mini-btn',
              title: '下移',
              textContent: '↓',
              disabled: index === files.length - 1,
              onClick: () => handlers.onMove(index, 1)
            }),
            el('button', {
              type: 'button',
              className: 'flat-btn flat-muted',
              textContent: '移出',
              onClick: () => handlers.onRemove(index)
            })
          )
        )
      );
    });
  }

  function renderBatchResults(els, summary, handlers) {
    if (!summary || !Array.isArray(summary.results) || summary.results.length === 0) {
      els.batchResultCard.classList.add('hidden');
      return;
    }

    els.batchResultCard.classList.remove('hidden');
    els.batchResultSummary.textContent = summary.mergeMode
      ? `已合并 ${summary.succeeded} 份文档，耗时 ${(summary.durationMs / 1000).toFixed(2)}s`
      : `成功 ${summary.succeeded} / 失败 ${summary.failed}，耗时 ${(summary.durationMs / 1000).toFixed(2)}s`;
    els.batchResultList.innerHTML = '';

    summary.results.forEach((item) => {
      els.batchResultList.appendChild(
        el(
          'div',
          { className: 'list-row' },
          el(
            'div',
            { className: 'row-main' },
            el(
              'div',
              { className: 'row-title-line' },
              el('span', {
                className: `fmt-text ${item.ok ? `fmt-${item.format}` : 'fmt-pdf'}`,
                textContent: item.ok ? item.format : 'ERR'
              }),
              el('span', {
                className: 'row-name',
                textContent: item.ok ? item.fileName : `${item.sourceName}（${item.error || '失败'}）`
              })
            ),
            el('div', {
              className: 'row-meta',
              textContent: item.ok
                ? `${item.sourceName} · ${(item.charCount || 0).toLocaleString('zh-CN')} 字 · ${formatBytes(item.sizeBytes)}`
                : item.sourcePath
            })
          ),
          item.ok
            ? el(
                'div',
                { className: 'row-actions' },
                el('button', { type: 'button', className: 'flat-btn', textContent: '复制', onClick: () => handlers.onCopy(item.filePath) }),
                el('button', { type: 'button', className: 'flat-btn', textContent: '打开', onClick: () => handlers.onOpen(item.filePath) }),
                el('button', { type: 'button', className: 'flat-btn flat-muted', textContent: '定位', onClick: () => handlers.onReveal(item.filePath) })
              )
            : null
        )
      );
    });
  }

  function renderStats(els, stats) {
    const safe = stats || {};
    const byFmt = safe.byFormat || {};
    els.statTotalCount.textContent = String(safe.totalCount || 0);
    els.statTotalChars.textContent = (safe.totalChars || 0).toLocaleString('zh-CN');
    els.statDiskFiles.textContent = `${safe.diskFileCount || 0} 个`;
    els.statDiskBytes.textContent = formatBytes(safe.diskTotalBytes || 0);
    els.statFormatSplit.textContent =
      `PDF ${byFmt.pdf || 0} · Word ${byFmt.docx || 0} · PNG ${byFmt.png || 0} · HTML ${byFmt.html || 0} · MD ${byFmt.md || 0} · TXT ${byFmt.txt || 0}`;
  }

  function renderHistory(els, history, filter, handlers) {
    els.historyCount.textContent = String(history.length);
    els.historyCount.classList.toggle('is-zero', history.length === 0);
    const keyword = String(filter?.keyword || '').trim().toLowerCase();
    const format = filter?.format || 'all';

    const filtered = history.filter((item) => {
      if (format !== 'all' && item.format !== format) return false;
      if (!keyword) return true;
      const hay = `${item.fileName || ''} ${item.title || ''} ${item.previewText || ''}`.toLowerCase();
      return hay.includes(keyword);
    });

    els.historyList.innerHTML = '';
    if (filtered.length === 0) {
      els.historyList.appendChild(
        el('div', {
          className: 'empty-state',
          textContent: history.length === 0
            ? '暂无历史记录。在工作台点击“生成并复制”或按下全局热键即可开始。'
            : '没有匹配当前筛选条件的记录'
        })
      );
      return;
    }

    filtered.forEach((item) => {
      const modeText = MODE_LABEL_MAP[item.mode] ? `${MODE_LABEL_MAP[item.mode]} · ` : '';
      const redactText = item.redactHitCount > 0 ? ` · 脱敏 ${item.redactHitCount} 处` : '';
      const missingText = item.exists ? '' : ' · 已清理';
      const meta = `${formatTime(item.createdAt)} · ${modeText}${(item.charCount || 0).toLocaleString('zh-CN')} 字 · ${formatBytes(item.sizeBytes)}${redactText}${missingText}`;
      const disabled = !item.exists;
      const canRestore = Boolean(item.sourceSnapshot && (item.sourceSnapshot.text || item.sourceSnapshot.html || item.sourceSnapshot.editedHtml));

      els.historyList.appendChild(
        el(
          'div',
          { className: 'list-row' },
          el(
            'div',
            { className: 'row-main' },
            el(
              'div',
              { className: 'row-title-line' },
              el('span', { className: `fmt-text fmt-${item.format}`, textContent: item.format }),
              el('span', { className: 'row-name', textContent: item.fileName, title: item.fileName })
            ),
            el('div', { className: 'row-meta', textContent: meta })
          ),
          el(
            'div',
            { className: 'row-actions' },
            canRestore
              ? el('button', { type: 'button', className: 'flat-btn flat-accent', textContent: '载入编辑', onClick: () => handlers.onRestore(item) })
              : null,
            el('button', { type: 'button', className: 'flat-btn', textContent: '复制', disabled, onClick: () => handlers.onCopy(item.filePath) }),
            el('button', { type: 'button', className: 'flat-btn', textContent: '打开', disabled, onClick: () => handlers.onOpen(item.filePath) }),
            el('button', { type: 'button', className: 'flat-btn flat-muted', textContent: '定位', disabled, onClick: () => handlers.onReveal(item.filePath) }),
            el('button', { type: 'button', className: 'flat-btn flat-danger', textContent: '删除', onClick: () => handlers.onDelete(item.id) })
          )
        )
      );
    });
  }

  function renderDiagnostics(els, diag) {
    if (!diag) return;
    const id = diag.identity || {};
    const env = diag.environment || {};

    els.aboutIdentityList.innerHTML = '';
    [
      ['软件全称', id.appName || '秒贴长文智能转档软件'],
      ['软件简称', id.shortName || '秒贴'],
      ['版本号', id.version || 'V1.0'],
      ['开发方式', id.developerMode || '个人独立开发']
    ].forEach(([k, v]) => {
      els.aboutIdentityList.appendChild(el('dt', { textContent: k }));
      els.aboutIdentityList.appendChild(el('dd', { textContent: v }));
    });

    els.aboutEnvList.innerHTML = '';
    [
      ['操作系统', env.osLabel || '-'],
      ['处理器架构', env.arch || '-'],
      ['Electron', env.electronVersion || '-'],
      ['Node.js', env.nodeVersion || '-'],
      ['Chromium', env.chromeVersion || '-']
    ].forEach(([k, v]) => {
      els.aboutEnvList.appendChild(el('dt', { textContent: k }));
      els.aboutEnvList.appendChild(el('dd', { textContent: v }));
    });

    els.diagChecksList.innerHTML = '';
    (diag.checks || []).forEach((check) => {
      els.diagChecksList.appendChild(
        el(
          'div',
          { className: 'health-item' },
          el('span', { className: `health-dot ${check.ok ? 'ok' : 'warn'}` }),
          el('span', { className: 'health-name', textContent: check.label }),
          el('span', { className: 'health-detail', textContent: check.detail })
        )
      );
    });

    els.aboutCapabilities.innerHTML = '';
    (diag.capabilities || []).forEach((cap) => {
      els.aboutCapabilities.appendChild(el('li', { textContent: cap }));
    });
  }

  return {
    formatBytes,
    renderRichAttachments,
    renderAnalysisMetrics,
    renderTemplates,
    renderThemeGrid,
    renderShortcuts,
    renderBatchQueue,
    renderBatchResults,
    renderStats,
    renderHistory,
    renderDiagnostics
  };
})();
