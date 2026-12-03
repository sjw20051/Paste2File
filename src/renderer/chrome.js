window.WorkspaceChrome = (() => {
  const { el, readStorage, writeStorage, removeStorage } = window.RendererDom;

  const SPLIT_STORAGE_KEY = 'miaotie_split_ratio_v1';
  const RAIL_PIN_STORAGE_KEY = 'miaotie_rail_pinned_v1';

  function bindPopover(trigger, popover, wrap) {
    if (!trigger || !popover) return { close: () => {} };

    const close = () => {
      popover.classList.add('hidden');
      trigger.setAttribute('aria-expanded', 'false');
    };

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const opening = popover.classList.contains('hidden');
      popover.classList.toggle('hidden', !opening);
      trigger.setAttribute('aria-expanded', String(opening));
    });

    document.addEventListener('click', (e) => {
      if (wrap && !wrap.contains(e.target)) close();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
    });

    return { close };
  }

  function bindSplitResizer(els) {
    if (!els.splitResizer || !els.splitCanvas) return;

    const saved = Number(readStorage(SPLIT_STORAGE_KEY));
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
      if (!Number.isNaN(current)) writeStorage(SPLIT_STORAGE_KEY, current.toFixed(2));
    });

    els.splitResizer.addEventListener('dblclick', () => {
      els.splitCanvas.style.setProperty('--split-left', '50%');
      removeStorage(SPLIT_STORAGE_KEY);
    });
  }

  function bindRail(els) {
    if (!els.railSlot || !els.globalRail) return;
    let collapseTimer = null;

    const setPinned = (pinned) => {
      els.railSlot.classList.toggle('is-pinned', pinned);
      if (els.btnPinRail) {
        els.btnPinRail.classList.toggle('is-pinned', pinned);
        els.btnPinRail.setAttribute('aria-pressed', String(pinned));
      }
      writeStorage(RAIL_PIN_STORAGE_KEY, pinned ? '1' : '0');
    };

    if (readStorage(RAIL_PIN_STORAGE_KEY) === '1') {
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
        const y = e.clientY;
        navButtons.forEach((btn) => {
          const rect = btn.getBoundingClientRect();
          const dist = Math.abs(y - (rect.top + rect.height / 2));
          const scale = dist < 92 ? 1 + 0.16 * Math.cos((dist / 92) * (Math.PI / 2)) : 1;
          btn.style.setProperty('--dock-scale', scale.toFixed(3));
        });
      });
      els.railNav.addEventListener('mouseleave', () => {
        navButtons.forEach((btn) => btn.style.setProperty('--dock-scale', '1'));
      });
    }
  }

  function bindCommandPalette(els, buildCatalog) {
    let filtered = [];
    let activeIndex = 0;

    const syncHighlight = () => {
      if (!els.commandList) return;
      els.commandList.querySelectorAll('.cmd-item').forEach((node) => {
        const active = Number(node.dataset.cmdIndex) === activeIndex;
        node.classList.toggle('active', active);
        if (active) node.scrollIntoView({ block: 'nearest' });
      });
    };

    const close = () => {
      if (!els.commandPaletteBackdrop) return;
      els.commandPaletteBackdrop.classList.add('hidden');
      els.commandPaletteBackdrop.setAttribute('aria-hidden', 'true');
    };

    const executeAt = (idx) => {
      const target = filtered[idx];
      close();
      if (target && typeof target.run === 'function') target.run();
    };

    const renderList = (keyword = '') => {
      if (!els.commandList) return;
      const q = String(keyword || '').trim().toLowerCase();
      const catalog = buildCatalog();
      filtered = q
        ? catalog.filter((item) => `${item.title} ${item.sub} ${item.group}`.toLowerCase().includes(q))
        : catalog;
      activeIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));
      els.commandList.innerHTML = '';

      if (filtered.length === 0) {
        els.commandList.appendChild(el('div', { className: 'empty-state', textContent: '没有匹配的快捷指令或记录' }));
        return;
      }

      let lastGroup = '';
      filtered.forEach((item, idx) => {
        if (item.group !== lastGroup) {
          lastGroup = item.group;
          els.commandList.appendChild(el('div', { className: 'cmd-group-title', textContent: item.group }));
        }
        const btn = el(
          'button',
          {
            type: 'button',
            className: `cmd-item ${idx === activeIndex ? 'active' : ''}`,
            onMouseEnter: () => {
              activeIndex = idx;
              syncHighlight();
            },
            onClick: () => executeAt(idx)
          },
          el('span', { className: 'cmd-item-title', textContent: item.title }),
          el('span', { className: 'cmd-item-sub', textContent: item.sub })
        );
        btn.dataset.cmdIndex = String(idx);
        els.commandList.appendChild(btn);
      });
    };

    const open = () => {
      if (!els.commandPaletteBackdrop || !els.inpCommandSearch) return;
      activeIndex = 0;
      els.inpCommandSearch.value = '';
      renderList('');
      els.commandPaletteBackdrop.classList.remove('hidden');
      els.commandPaletteBackdrop.setAttribute('aria-hidden', 'false');
      setTimeout(() => els.inpCommandSearch.focus(), 20);
    };

    if (els.btnOpenCommandPalette) {
      els.btnOpenCommandPalette.addEventListener('click', open);
    }
    if (els.commandPaletteBackdrop) {
      els.commandPaletteBackdrop.addEventListener('click', (e) => {
        if (e.target === els.commandPaletteBackdrop) close();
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
          if (filtered.length) {
            activeIndex = (activeIndex + 1) % filtered.length;
            syncHighlight();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (filtered.length) {
            activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
            syncHighlight();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executeAt(activeIndex);
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      const isOpen = els.commandPaletteBackdrop && !els.commandPaletteBackdrop.classList.contains('hidden');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) close();
        else open();
      } else if (e.key === 'Escape' && isOpen) {
        close();
      }
    });
  }

  return {
    bindPopover,
    bindSplitResizer,
    bindRail,
    bindCommandPalette
  };
})();
