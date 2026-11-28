const { clipboard, Notification, shell } = require('electron');
const { getPasteKeyLabel } = require('./config');
const { exportContent, cleanupOldFiles } = require('./export/fileExporter');
const { stripHtmlTags } = require('./parser/htmlSanitizer');
const { copyFileToClipboard, copyFileAndPaste } = require('./platform/bridge');

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readClipboardContent() {
  const text = clipboard.readText() || '';
  const html = clipboard.readHTML() || '';
  const images = [];
  try {
    const img = clipboard.readImage();
    if (img && !img.isEmpty()) {
      images.push(img.toDataURL());
    }
  } catch (err) {
    console.warn('[clipboard] 跳过无法解析的剪贴板图片:', err.message);
  }
  return { text, html, images };
}

function normalizePayload(payload) {
  const text = String(payload?.text || '');
  const html = String(payload?.html || '');
  const images = Array.isArray(payload?.images) ? payload.images.filter(Boolean) : [];
  const plainText = text.trim() || stripHtmlTags(html).trim();
  const hasImages = images.length > 0 || /<img[\s>]/i.test(html);
  return { text, html, images, plainText, hasText: Boolean(plainText), hasImages };
}

function validateInput(input, settings, source) {
  if (!input.hasText && !input.hasImages) {
    const message = source === 'hotkey'
      ? '剪贴板里没有检测到文字、表格或图片，请先复制内容再按快捷键。'
      : '内容为空，请先输入或粘贴文字、表格或图片。';
    return { reason: 'EMPTY_CONTENT', title: '没有可转换的内容', message };
  }

  if (settings.format === 'txt' && !input.hasText && input.hasImages) {
    return {
      reason: 'IMAGE_NOT_SUPPORTED_IN_TXT',
      title: 'TXT 格式不支持图片',
      message: '剪贴板内容为图片，TXT 纯文本不支持图片，请切换到 PDF 格式后重试。'
    };
  }
  return null;
}

function buildFeedbackMessage(generated, bridge, openAfter) {
  const sizeText = formatBytes(generated.sizeBytes);
  const pasteKey = getPasteKeyLabel();
  const modeNote = generated.mode === 'rich-html'
    ? '（已保留原表格/图文排版）'
    : generated.mode === 'image'
      ? '（图片已转为 PDF）'
      : '';

  if (openAfter) {
    return {
      level: 'success',
      message: `已生成 ${generated.fileName}（${sizeText}）${modeNote}，已打开预览并放入剪贴板。`
    };
  }
  if (bridge.pasted) {
    return {
      level: 'success',
      notifyTitle: '已转为文件并粘贴',
      notifyBody: `${generated.fileName}（${sizeText}）`,
      message: `已生成 ${generated.fileName}（${sizeText}）${modeNote}并自动粘贴到当前会话窗口。`
    };
  }
  if (bridge.copied && bridge.reason === 'NO_ACCESSIBILITY') {
    return {
      level: 'success',
      notifyTitle: '文件已放入剪贴板',
      notifyBody: `请按一次 ${pasteKey} 粘贴 ${generated.fileName}`,
      message: `已生成 ${generated.fileName}（${sizeText}）${modeNote}并放入剪贴板，请按一次 ${pasteKey} 粘贴（开启辅助功能后可自动粘贴）。`
    };
  }
  if (bridge.copied) {
    return {
      level: 'success',
      notifyTitle: '文件已放入剪贴板',
      notifyBody: `${generated.fileName}（${sizeText}），按 ${pasteKey} 粘贴发送`,
      message: `已生成 ${generated.fileName}（${sizeText}）${modeNote}并放入剪贴板，在聊天窗口按 ${pasteKey} 即可发送。`
    };
  }
  return {
    level: 'error',
    notifyTitle: '文件已生成，但复制失败',
    notifyBody: generated.fileName,
    message: `文件已生成：${generated.fileName}，但写入剪贴板失败（${bridge.reason || '未知原因'}）。`
  };
}

function buildHistoryRecord(generated, plainText, hasImages) {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: generated.title,
    fileName: generated.fileName,
    filePath: generated.filePath,
    format: generated.format,
    pdfStyle: generated.pdfStyle || null,
    mode: generated.mode || null,
    charCount: plainText.replace(/\s/g, '').length,
    sizeBytes: generated.sizeBytes,
    createdAt: new Date().toISOString(),
    previewText: plainText.replace(/\s+/g, ' ').slice(0, 90) || (hasImages ? '[图片文档]' : '')
  };
}

async function deliverGeneratedFile(filePath, { openAfter, autoPaste, allowAutoPaste }) {
  if (openAfter) {
    const res = await copyFileToClipboard(filePath);
    await shell.openPath(filePath);
    return res;
  }
  return copyFileAndPaste(filePath, { autoPaste: Boolean(autoPaste && allowAutoPaste) });
}

function createConversionService({ store, onToast, onStateChange }) {
  let busy = false;

  function notify(title, body) {
    if (!store.getSettings().showNotification) return;
    if (Notification.isSupported()) {
      new Notification({ title, body, silent: true }).show();
    }
  }

  async function convertPayload(payload, { autoPaste = false, openAfter = false, source = 'manual' } = {}) {
    const settings = store.getSettings();
    const input = normalizePayload(payload);
    const invalid = validateInput(input, settings, source);
    if (invalid) {
      notify(invalid.title, invalid.message);
      onToast('warn', invalid.message);
      return { ok: false, reason: invalid.reason, message: invalid.message };
    }
    if (busy) {
      return { ok: false, reason: 'BUSY', message: '正在转换上一条内容，请稍候。' };
    }

    busy = true;
    try {
      const generated = await exportContent(input, store.outputDir, settings, new Date());
      const record = buildHistoryRecord(generated, input.plainText, input.hasImages);
      store.addHistory(record);
      cleanupOldFiles(store.outputDir, settings.cleanupDays);

      const bridgeResult = await deliverGeneratedFile(generated.filePath, {
        openAfter,
        autoPaste,
        allowAutoPaste: settings.autoPaste
      });

      const feedback = buildFeedbackMessage(generated, bridgeResult, openAfter);
      if (feedback.notifyTitle) notify(feedback.notifyTitle, feedback.notifyBody);
      onToast(feedback.level, feedback.message);
      await onStateChange();

      return { ok: true, file: record, bridge: bridgeResult, message: feedback.message };
    } catch (err) {
      const message = `转换失败：${err.message}`;
      notify('转换出错', message);
      onToast('error', message);
      return { ok: false, reason: 'ERROR', message };
    } finally {
      busy = false;
    }
  }

  function convertClipboard({ fromHotkey = false, autoPaste = null, openAfter = false } = {}) {
    const shouldAutoPaste = autoPaste !== null ? autoPaste : fromHotkey;
    return convertPayload(readClipboardContent(), {
      autoPaste: shouldAutoPaste,
      openAfter,
      source: fromHotkey ? 'hotkey' : 'clipboard'
    });
  }

  return { notify, convertClipboard, convertPayload };
}

module.exports = {
  createConversionService,
  formatBytes
};
