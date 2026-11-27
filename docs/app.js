(function () {
  const SAMPLE_TEXT = `我：周末聚餐和活动方案太长了，直接发微信群太刷屏，帮我整理一下发成文件吧。

AI：没问题！已经为你梳理好清晰版本，群里点开文件一眼看完：

### 一、时间与地点
- **时间**：本周六 14:30 集合，18:00 聚餐
- **地点**：市中心创意园东门咖啡馆

### 二、活动流程
1. 下午先喝咖啡、聊聊近期近况与项目想法；
2. 傍晚步行 5 分钟到旁边的川菜馆聚餐；
3. 饭后自由散步或去桌游店接着玩。

> 提示：用 Paste2File 手机版转成小文件发到微信群，大家点开就像一篇精美文章，干净不刷屏！

我：太顺手了，这就发到群里！`;

  const STORAGE_KEY = 'paste2file_mobile_prefs_v1';
  let prefs = {
    format: 'pdf',
    pdfStyle: 'mobile',
    detectDialogue: true
  };
  let lastResult = null;
  let toastTimer = null;

  const els = {
    wechatBrowserTip: document.getElementById('wechatBrowserTip'),
    btnPasteAndShare: document.getElementById('btnPasteAndShare'),
    formatSeg: document.getElementById('formatSeg'),
    styleSeg: document.getElementById('styleSeg'),
    pdfStyleGroup: document.getElementById('pdfStyleGroup'),
    dialogueToggleRow: document.getElementById('dialogueToggleRow'),
    chkDialogue: document.getElementById('chkDialogue'),
    textInput: document.getElementById('textInput'),
    charCount: document.getElementById('charCount'),
    fileNamePreview: document.getElementById('fileNamePreview'),
    btnSample: document.getElementById('btnSample'),
    btnClear: document.getElementById('btnClear'),
    btnShare: document.getElementById('btnShare'),
    btnDownload: document.getElementById('btnDownload'),
    btnPreview: document.getElementById('btnPreview'),
    previewCard: document.getElementById('previewCard'),
    previewMeta: document.getElementById('previewMeta'),
    previewImages: document.getElementById('previewImages'),
    btnShareFromPreview: document.getElementById('btnShareFromPreview'),
    toast: document.getElementById('toast')
  };

  function showToast(message, type) {
    els.toast.textContent = message;
    els.toast.className = `toast ${type || ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3600);
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved.format === 'pdf' || saved.format === 'txt') prefs.format = saved.format;
      if (saved.pdfStyle === 'mobile' || saved.pdfStyle === 'a4') prefs.pdfStyle = saved.pdfStyle;
      if (typeof saved.detectDialogue === 'boolean') prefs.detectDialogue = saved.detectDialogue;
    } catch (_) {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function syncUi() {
    els.formatSeg.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.value === prefs.format);
    });
    els.styleSeg.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.value === prefs.pdfStyle);
    });
    const isPdf = prefs.format === 'pdf';
    els.pdfStyleGroup.style.opacity = isPdf ? '1' : '0.45';
    els.dialogueToggleRow.style.opacity = isPdf ? '1' : '0.45';
    els.chkDialogue.checked = prefs.detectDialogue;
    updateTextMeta();
  }

  function updateTextMeta() {
    const raw = els.textInput.value;
    const count = raw.replace(/\s/g, '').length;
    els.charCount.textContent = `约 ${count.toLocaleString('zh-CN')} 字`;
    if (raw.trim()) {
      const { fileName } = window.Paste2FileParser.buildSmartFilename(raw, prefs.format);
      els.fileNamePreview.textContent = fileName;
    } else {
      els.fileNamePreview.textContent = '将自动智能起名';
    }
  }

  function buildOutput(rawText) {
    const text = String(rawText || '').trim();
    if (!text) {
      showToast('请先复制或粘贴一段文字', 'warn');
      return null;
    }

    if (prefs.format === 'txt') {
      const { title, fileName } = window.Paste2FileParser.buildSmartFilename(text, 'txt');
      const content = window.Paste2FileParser.formatTxtContent(text);
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      lastResult = {
        format: 'txt',
        title,
        fileName,
        blob,
        mimeType: 'text/plain',
        previewDataUrls: []
      };
      return lastResult;
    }

    const pdf = window.Paste2FilePdfEngine.renderTextToPdf(text, {
      pdfStyle: prefs.pdfStyle,
      detectDialogue: prefs.detectDialogue
    });
    lastResult = {
      format: 'pdf',
      title: pdf.title,
      fileName: pdf.fileName,
      blob: pdf.blob,
      mimeType: 'application/pdf',
      pageCount: pdf.pageCount,
      previewDataUrls: pdf.previewDataUrls
    };
    return lastResult;
  }

  function triggerDownload(result) {
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`已下载 ${result.fileName}（${formatBytes(result.blob.size)}）`, 'success');
  }

  async function shareResult(result) {
    if (!result) return;
    const file = new File([result.blob], result.fileName, { type: result.mimeType });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: result.title
        });
        showToast('已调起系统分享，选择微信好友发送即可！', 'success');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    triggerDownload(result);
    showToast('当前浏览器不支持直接分享文件，已为你保存到本地。', 'warn');
  }

  function renderPreview(result) {
    if (!result) return;
    if (result.format === 'txt') {
      els.previewCard.classList.add('hidden');
      showToast(`已生成 TXT（${formatBytes(result.blob.size)}），可直接点“分享到微信”`, 'success');
      return;
    }
    els.previewImages.innerHTML = '';
    result.previewDataUrls.forEach((src, i) => {
      const img = document.createElement('img');
      img.src = src;
      img.alt = `第 ${i + 1} 页预览`;
      els.previewImages.appendChild(img);
    });
    els.previewMeta.textContent = `${result.fileName} · 共 ${result.pageCount} 页 · ${formatBytes(result.blob.size)}`;
    els.previewCard.classList.remove('hidden');
    els.previewCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleOneTapPasteAndShare() {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      els.textInput.focus();
      showToast('请长按下方输入框粘贴文字，再点“生成并分享到微信”', 'warn');
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText || !clipText.trim()) {
        showToast('剪贴板里暂时没有文字，请先复制一段对话', 'warn');
        return;
      }
      els.textInput.value = clipText;
      updateTextMeta();
      const result = buildOutput(clipText);
      if (result) {
        if (result.format === 'pdf') renderPreview(result);
        await shareResult(result);
      }
    } catch (_) {
      els.textInput.focus();
      showToast('浏览器未授予剪贴板权限，请直接粘贴到下方输入框再点分享', 'warn');
    }
  }

  function init() {
    loadPrefs();
    syncUi();

    // Detect WeChat built-in browser
    if (/MicroMessenger/i.test(navigator.userAgent)) {
      els.wechatBrowserTip.classList.remove('hidden');
    }

    els.formatSeg.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        prefs.format = btn.dataset.value;
        savePrefs();
        syncUi();
      });
    });

    els.styleSeg.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        prefs.pdfStyle = btn.dataset.value;
        savePrefs();
        syncUi();
      });
    });

    els.chkDialogue.addEventListener('change', (e) => {
      prefs.detectDialogue = e.target.checked;
      savePrefs();
    });

    els.textInput.addEventListener('input', updateTextMeta);

    els.btnSample.addEventListener('click', () => {
      els.textInput.value = SAMPLE_TEXT;
      updateTextMeta();
    });

    els.btnClear.addEventListener('click', () => {
      els.textInput.value = '';
      els.previewCard.classList.add('hidden');
      updateTextMeta();
    });

    els.btnPasteAndShare.addEventListener('click', handleOneTapPasteAndShare);

    els.btnShare.addEventListener('click', async () => {
      const result = buildOutput(els.textInput.value);
      if (result) {
        if (result.format === 'pdf') renderPreview(result);
        await shareResult(result);
      }
    });

    els.btnDownload.addEventListener('click', () => {
      const result = buildOutput(els.textInput.value);
      if (result) triggerDownload(result);
    });

    els.btnPreview.addEventListener('click', () => {
      const result = buildOutput(els.textInput.value);
      if (result) renderPreview(result);
    });

    els.btnShareFromPreview.addEventListener('click', () => {
      if (lastResult) shareResult(lastResult);
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  init();
})();
