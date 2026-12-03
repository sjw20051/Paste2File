window.RendererDom = (() => {
  const cache = new Map();

  const els = new Proxy({}, {
    get(_, prop) {
      if (typeof prop !== 'string') return undefined;
      const cached = cache.get(prop);
      if (cached && cached.isConnected) return cached;
      const node = document.getElementById(prop);
      if (node) cache.set(prop, node);
      return node;
    }
  });

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (key === 'onClick') {
        node.addEventListener('click', val);
      } else if (key === 'onInput') {
        node.addEventListener('input', val);
      } else if (key === 'onMouseEnter') {
        node.addEventListener('mouseenter', val);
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

  function formatShortTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function syncSegment(container, activeValue, selector = '.seg-opt, .mode-seg') {
    if (!container) return;
    container.querySelectorAll(selector).forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.value === activeValue);
    });
  }

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {}
  }

  function removeStorage(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {}
  }

  return {
    els,
    el,
    formatBytes,
    formatShortTime,
    syncSegment,
    readStorage,
    writeStorage,
    removeStorage
  };
})();
