(function () {
  const SAMPLE_TEXT = `我：周末聚餐和活动方案太长了，顺便把两个方案的费用对比列成表，发微信群太刷屏，帮我转成文件吧。

AI：没问题！已经为你梳理好清晰表格与流程，群里点开文件一眼看完：

### 一、两个方案费用对比

| 对比项 | 方案 A（周边露营） | 方案 B（城市慢游） |
| --- | --- | --- |
| 集合时间 | 周六 09:00 | 周六 14:30 |
| 人均交通 | 60 元（拼车） | 20 元（地铁） |
| 人均餐饮 | 150 元（烧烤） | 180 元（川菜+咖啡） |

### 二、活动流程
1. 下午集合喝咖啡、聊聊近期近况与想法；
2. 傍晚步行 5 分钟去川菜馆聚餐；
3. 饭后自由散步或桌游。

> 提示：现在手机网页版也支持**表格绘制**和**添加/粘贴图片合成 PDF**，100% 本地转换不上传！

我：太顺手了，这就发到群里！`;

  const STORAGE_KEY = 'paste2file_mobile_prefs_v1';
  let prefs = {
    format: 'pdf',
    pdfStyle: 'mobile',
    detectDialogue: true
  };
  let capturedRichHtml = '';
  let attachedImages = [];
  let justPastedRich = false;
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
    richBadge: document.getElementById('richBadge'),
    richBadgeText: document.getElementById('richBadgeText'),
    btnClearRich: document.getElementById('btnClearRich'),
    textInput: document.getElementById('textInput'),
    imgFileInput: document.getElementById('imgFileInput'),
    imgCountText: document.getElementById('imgCountText'),
    imageThumbs: document.getElementById('imageThumbs'),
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

  function renderAttachments() {
    if (capturedRichHtml && (/<table[\s>]/i.test(capturedRichHtml) || /<img[\s>]/i.test(capturedRichHtml))) {
      els.richBadge.classList.remove('hidden');
    } else {
      els.richBadge.classList.add('hidden');
    }

    if (attachedImages.length > 0) {
      els.imgCountText.textContent = `已选 ${attachedImages.length} 张图片`;
      els.imageThumbs.innerHTML = '';
      attachedImages.forEach((dataUrl, idx) => {
        const box = document.createElement('div');
        box.className = 'thumb-item';
        const img = document.createElement('img');
        img.src = dataUrl;
        img.alt = `图片 ${idx + 1}`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'thumb-del';
        del.textContent = '×';
        del.addEventListener('click', () => {
          attachedImages.splice(idx, 1);
          renderAttachments();
          updateTextMeta();
        });
        box.appendChild(img);
        box.appendChild(del);
        els.imageThumbs.appendChild(box);
      });
      els.imageThumbs.classList.remove('hidden');
    } else {
      els.imgCountText.textContent = '';
      els.imageThumbs.classList.add('hidden');
    }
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
    renderAttachments();
    updateTextMeta();
  }

  function updateTextMeta() {
    const raw = els.textInput.value;
    const count = raw.replace(/\s/g, '').length;
    const imgSuffix = attachedImages.length ? ` · ${attachedImages.length} 张图` : '';
    els.charCount.textContent = `约 ${count.toLocaleString('zh-CN')} 字${imgSuffix}`;
    if (raw.trim() || attachedImages.length) {
      const fb = !raw.trim() && attachedImages.length ? '图片文档' : '长文对话';
      const { fileName } = window.Paste2FileParser.buildSmartFilename(raw, prefs.format, new Date(), fb);
      els.fileNamePreview.textContent = fileName;
    } else {
      els.fileNamePreview.textContent = '将自动智能起名';
    }
  }

  function readBlobAsDataUrl(blob) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  }

  async function buildOutput(rawText) {
    const text = String(rawText || '').trim();
    const hasRich = Boolean(capturedRichHtml && (/<table[\s>]/i.test(capturedRichHtml) || /<img[\s>]/i.test(capturedRichHtml)));
    const hasImages = attachedImages.length > 0;

    if (!text && !hasRich && !hasImages) {
      showToast('请先粘贴文字、表格或添加图片', 'warn');
      return null;
    }

    if (prefs.format === 'txt') {
      if (!text) {
        showToast('TXT 纯文本不支持图片，请切换到“精美 PDF”格式', 'warn');
        return null;
      }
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

    const pdf = await window.Paste2FilePdfEngine.renderTextToPdf(text, {
      pdfStyle: prefs.pdfStyle,
      detectDialogue: prefs.detectDialogue,
      preserveRichFormat: true,
      richHtml: hasRich ? capturedRichHtml : '',
      images: attachedImages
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
        await navigator.share({ files: [file], title: result.title });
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
    let text = '';
    let html = '';
    const imgs = [];

    // Try rich clipboard API first (supports HTML tables & images on modern Safari/Chrome)
    if (navigator.clipboard && navigator.clipboard.read) {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/html')) {
            const blob = await item.getType('text/html');
            html = await blob.text();
          }
          if (item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            text = await blob.text();
          }
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const dataUrl = await readBlobAsDataUrl(blob);
            if (dataUrl) imgs.push(dataUrl);
          }
        }
      } catch (_) {
        // Fallback to readText below
      }
    }

    if (!text && !html && imgs.length === 0 && navigator.clipboard && navigator.clipboard.readText) {
      try {
        text = await navigator.clipboard.readText();
      } catch (_) {}
    }

    if (!text.trim() && !html.trim() && imgs.length === 0) {
      els.textInput.focus();
      showToast('请长按下方输入框粘贴文字/表格，或点“添加图片”后再分享', 'warn');
      return;
    }

    els.textInput.value = text;
    capturedRichHtml = /<table[\s>]/i.test(html) || /<img[\s>]/i.test(html) ? html : '';
    justPastedRich = false;
    attachedImages = imgs;
    renderAttachments();
    updateTextMeta();

    const result = await buildOutput(els.textInput.value);
    if (result) {
      if (result.format === 'pdf') renderPreview(result);
      await shareResult(result);
    }
  }

  function init() {
    loadPrefs();
    syncUi();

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

    // Capture pasted HTML tables & images inside textarea
    els.textInput.addEventListener('paste', async (event) => {
      const dt = event.clipboardData;
      if (!dt) return;
      const html = dt.getData('text/html');
      const plain = dt.getData('text/plain');
      if (html && (/<table[\s>]/i.test(html) || /<img[\s>]/i.test(html))) {
        capturedRichHtml = html;
        justPastedRich = Boolean(plain);
        renderAttachments();
      } else if (plain) {
        capturedRichHtml = '';
        justPastedRich = false;
        renderAttachments();
      }
      const items = Array.from(dt.items || []);
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            const dataUrl = await readBlobAsDataUrl(file);
            if (dataUrl) {
              attachedImages.push(dataUrl);
              renderAttachments();
              updateTextMeta();
            }
          }
        }
      }
    });

    els.imgFileInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        const dataUrl = await readBlobAsDataUrl(f);
        if (dataUrl) attachedImages.push(dataUrl);
      }
      els.imgFileInput.value = '';
      renderAttachments();
      updateTextMeta();
    });

    els.btnClearRich.addEventListener('click', () => {
      capturedRichHtml = '';
      justPastedRich = false;
      renderAttachments();
      showToast('已切回纯文字/Markdown 排版', 'success');
    });

    els.textInput.addEventListener('input', () => {
      if (justPastedRich) {
        justPastedRich = false;
      } else if (capturedRichHtml) {
        capturedRichHtml = '';
        renderAttachments();
      }
      updateTextMeta();
    });

    els.btnSample.addEventListener('click', () => {
      capturedRichHtml = '';
      justPastedRich = false;
      attachedImages = [];
      els.textInput.value = SAMPLE_TEXT;
      renderAttachments();
      updateTextMeta();
    });

    els.btnClear.addEventListener('click', () => {
      capturedRichHtml = '';
      justPastedRich = false;
      attachedImages = [];
      els.textInput.value = '';
      els.previewCard.classList.add('hidden');
      renderAttachments();
      updateTextMeta();
    });

    els.btnPasteAndShare.addEventListener('click', handleOneTapPasteAndShare);

    els.btnShare.addEventListener('click', async () => {
      const result = await buildOutput(els.textInput.value);
      if (result) {
        if (result.format === 'pdf') renderPreview(result);
        await shareResult(result);
      }
    });

    els.btnDownload.addEventListener('click', async () => {
      const result = await buildOutput(els.textInput.value);
      if (result) triggerDownload(result);
    });

    els.btnPreview.addEventListener('click', async () => {
      const result = await buildOutput(els.textInput.value);
      if (result) renderPreview(result);
    });

    els.btnShareFromPreview.addEventListener('click', async () => {
      if (lastResult) await shareResult(lastResult);
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  init();
})();
