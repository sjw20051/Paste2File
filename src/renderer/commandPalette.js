window.createCommandPalette = function createCommandPalette(ctx) {
  const {
    els,
    state,
    bridge,
    storage,
    saveSetting,
    switchTab,
    renderState,
    showToast,
    restoreHistoryItemToWorkspace,
    getEffectiveShowMeta
  } = ctx;

  const RAIL_PIN_STORAGE_KEY = 'miaotie_rail_pinned_v1';
  let filteredItems = [];
  let activeIndex = 0;

  function buildCatalog() {
    const latest = state.latest;
    const items = [
      { group: '快捷操作', title: '立即转档系统剪贴板内容', sub: latest?.shortcutLabel || '⌘⇧V', run: () => els.btnConvertClipboard.click() },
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
        title: latest?.settings?.redactEnabled ? '关闭隐私敏感信息脱敏' : '开启隐私敏感信息脱敏',
        sub: '隐私保护',
        run: () => saveSetting({ redactEnabled: !latest?.settings?.redactEnabled })
      },
      {
        group: '快捷操作',
        title: state.visualEditEnabled ? '退出右侧成稿可视化精修' : '开启右侧成稿可视化精修（直接改字/改表格）',
        sub: '成稿精修',
        run: () => {
          switchTab('workspace');
          if (els.btnToggleVisualEdit) els.btnToggleVisualEdit.click();
        }
      },
      {
        group: '快捷操作',
        title: getEffectiveShowMeta() ? '隐藏文档附加信息（时间、字数与版式标签）' : '一键添加文档附加信息（时间、字数与版式标签）',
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
      { group: '输出格式', title: '切换格式为原生 Word (.docx)', sub: 'Word', run: () => saveSetting({ format: 'docx' }, true) },
      { group: '输出格式', title: '切换格式为高清长图 PNG (.png)', sub: 'PNG', run: () => saveSetting({ format: 'png' }, true) },
      { group: '输出格式', title: '切换格式为离线网页 (.html)', sub: 'HTML', run: () => saveSetting({ format: 'html' }, true) },
      { group: '输出格式', title: '切换格式为标准 Markdown (.md)', sub: 'MD', run: () => saveSetting({ format: 'md' }, true) },
      { group: '输出格式', title: '切换格式为纯文本 (.txt)', sub: 'TXT', run: () => saveSetting({ format: 'txt' }, true) }
    ];

    (latest?.themes || []).forEach((theme) => {
      items.push({
        group: '实体纸张主题',
        title: `切换主题：${theme.name}`,
        sub: theme.tag || '主题',
        run: async () => {
          await saveSetting({ theme: theme.id }, true);
          showToast('success', `已切换文档主题：${theme.name}`);
        }
      });
    });

    (latest?.templates || []).forEach((tpl) => {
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

    (latest?.history || []).slice(0, 8).forEach((entry) => {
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

  function updateHighlight() {
    if (!els.commandList) return;
    els.commandList.querySelectorAll('.cmd-item').forEach((node) => {
      const active = Number(node.dataset.cmdIndex) === activeIndex;
      node.classList.toggle('active', active);
      if (active) node.scrollIntoView({ block: 'nearest' });
    });
  }

  function closePalette() {
    if (!els.commandPaletteBackdrop) return;
    els.commandPaletteBackdrop.classList.add('hidden');
    els.commandPaletteBackdrop.setAttribute('aria-hidden', 'true');
  }

  function executeAt(index) {
    const target = filteredItems[index];
    closePalette();
    if (target && typeof target.run === 'function') {
      target.run();
    }
  }

  function renderList(keyword = '') {
    if (!els.commandList) return;
    const q = String(keyword || '').trim().toLowerCase();
    const catalog = buildCatalog();
    filteredItems = q
      ? catalog.filter((item) => `${item.title} ${item.sub} ${item.group}`.toLowerCase().includes(q))
      : catalog;
    activeIndex = Math.min(activeIndex, Math.max(0, filteredItems.length - 1));
    els.commandList.innerHTML = '';

    if (filteredItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '没有匹配的快捷指令或记录';
      els.commandList.appendChild(empty);
      return;
    }

    let lastGroup = '';
    filteredItems.forEach((item, index) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        const heading = document.createElement('div');
        heading.className = 'cmd-group-title';
        heading.textContent = item.group;
        els.commandList.appendChild(heading);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-item ${index === activeIndex ? 'active' : ''}`;
      btn.dataset.cmdIndex = String(index);
      const t = document.createElement('span');
      t.className = 'cmd-item-title';
      t.textContent = item.title;
      const s = document.createElement('span');
      s.className = 'cmd-item-sub';
      s.textContent = item.sub;
      btn.append(t, s);
      btn.addEventListener('mouseenter', () => {
        activeIndex = index;
        updateHighlight();
      });
      btn.addEventListener('click', () => executeAt(index));
      els.commandList.appendChild(btn);
    });
  }

  function openPalette() {
    if (!els.commandPaletteBackdrop || !els.inpCommandSearch) return;
    activeIndex = 0;
    els.inpCommandSearch.value = '';
    renderList('');
    els.commandPaletteBackdrop.classList.remove('hidden');
    els.commandPaletteBackdrop.setAttribute('aria-hidden', 'false');
    setTimeout(() => els.inpCommandSearch.focus(), 20);
  }

  function bindInteractiveRail() {
    if (!els.railSlot || !els.globalRail) return;
    let collapseTimer = null;

    const setPinned = (pinned) => {
      els.railSlot.classList.toggle('is-pinned', pinned);
      if (els.btnPinRail) {
        els.btnPinRail.classList.toggle('is-pinned', pinned);
        els.btnPinRail.setAttribute('aria-pressed', String(pinned));
      }
      storage.set(RAIL_PIN_STORAGE_KEY, pinned ? '1' : '0');
    };

    if (storage.get(RAIL_PIN_STORAGE_KEY) === '1') {
      setPinned(true);
    }

    els.globalRail.addEventListener('mouseenter', () => {
      clearTimeout(collapseTimer);
      els.railSlot.classList.add('is-expanded');
    });

    els.globalRail.addEventListener('mouseleave', () => {
      clearTimeout(collapseTimer);
      collapseTimer = setTimeout(() => {
        if (!els.railSlot.classList.contains('is-pinned')) {
          els.railSlot.classList.remove('is-expanded');
        }
      }, 150);
    });

    if (els.btnPinRail) {
      els.btnPinRail.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextPinned = !els.railSlot.classList.contains('is-pinned');
        setPinned(nextPinned);
        els.railSlot.classList.toggle('is-expanded', nextPinned);
      });
    }

    if (els.railNav) {
      const navButtons = Array.from(els.railNav.querySelectorAll('.nav-btn'));
      els.railNav.addEventListener('mousemove', (e) => {
        const pointerY = e.clientY;
        navButtons.forEach((btn) => {
          const rect = btn.getBoundingClientRect();
          const dist = Math.abs(pointerY - (rect.top + rect.height / 2));
          const radius = 92;
          const scale = dist < radius ? 1 + 0.16 * Math.cos((dist / radius) * (Math.PI / 2)) : 1;
          btn.style.setProperty('--dock-scale', scale.toFixed(3));
        });
      });
      els.railNav.addEventListener('mouseleave', () => {
        navButtons.forEach((btn) => btn.style.setProperty('--dock-scale', '1'));
      });
    }
  }

  function bindQuickThemePopover() {
    if (!els.btnQuickThemePicker || !els.quickThemePopover) return;
    const closeThemePopover = () => {
      els.quickThemePopover.classList.add('hidden');
      els.btnQuickThemePicker.setAttribute('aria-expanded', 'false');
    };

    els.btnQuickThemePicker.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = els.quickThemePopover.classList.contains('hidden');
      els.quickThemePopover.classList.toggle('hidden', !willOpen);
      els.btnQuickThemePicker.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', (e) => {
      if (els.themePopoverWrap && !els.themePopoverWrap.contains(e.target)) {
        closeThemePopover();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeThemePopover();
    });
  }

  function bind() {
    if (els.btnOpenCommandPalette) {
      els.btnOpenCommandPalette.addEventListener('click', openPalette);
    }
    if (els.commandPaletteBackdrop) {
      els.commandPaletteBackdrop.addEventListener('click', (e) => {
        if (e.target === els.commandPaletteBackdrop) closePalette();
      });
    }
    if (els.inpCommandSearch) {
      els.inpCommandSearch.addEventListener('input', (e) => {
        activeIndex = 0;
        renderList(e.target.value);
      });
      els.inpCommandSearch.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (filteredItems.length) {
            activeIndex = (activeIndex + 1) % filteredItems.length;
            updateHighlight();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (filteredItems.length) {
            activeIndex = (activeIndex - 1 + filteredItems.length) % filteredItems.length;
            updateHighlight();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executeAt(activeIndex);
        }
      });
    }
    if (els.btnQuickThemeCycle) {
      els.btnQuickThemeCycle.addEventListener('click', () => {
        const order = ['system', 'light', 'dark'];
        const cur = state.latest?.settings?.appearance || 'system';
        const next = order[(order.indexOf(cur) + 1) % order.length];
        saveSetting({ appearance: next }, true);
      });
    }
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (els.commandPaletteBackdrop && !els.commandPaletteBackdrop.classList.contains('hidden')) {
          closePalette();
        } else {
          openPalette();
        }
      } else if (e.key === 'Escape' && els.commandPaletteBackdrop && !els.commandPaletteBackdrop.classList.contains('hidden')) {
        closePalette();
      }
    });

    bindInteractiveRail();
    bindQuickThemePopover();
  }

  return { bind };
};
