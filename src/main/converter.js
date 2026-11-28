const { clipboard, Notification, shell } = require('electron');
const { exportContent, cleanupOldFiles } = require('./export/fileExporter');
const { stripHtmlTags } = require('./parser/htmlSanitizer');
const { copyFileToClipboard, copyFileAndPaste } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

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
  } catch {
    // 剪贴板图片格式不受支持时忽略，不影响文本与 HTML 转换
  }
  return { text, html, images };
}

class ConversionService {
  constructor({ store, onToast, onStateChange }) {
    this.store = store;
    this.onToast = onToast;
    this.onStateChange = onStateChange;
    this.busy = false;
  }

  notify(title, body) {
    if (!this.store.getSettings().showNotification) return;
    if (Notification.isSupported()) {
      new Notification({ title, body, silent: true }).show();
    }
  }

  async convertClipboard({ fromHotkey = false, autoPaste = null, openAfter = false } = {}) {
    const payload = readClipboardContent();
    const shouldAutoPaste = autoPaste !== null ? autoPaste : fromHotkey;
    return this.convertPayload(payload, {
      autoPaste: shouldAutoPaste,
      openAfter,
      source: fromHotkey ? 'hotkey' : 'clipboard'
    });
  }

  async convertPayload(payload, { autoPaste = false, openAfter = false, source = 'manual' } = {}) {
    const text = String(payload?.text || '');
    const html = String(payload?.html || '');
    const images = Array.isArray(payload?.images) ? payload.images.filter(Boolean) : [];
    const settings = this.store.getSettings();

    const hasText = Boolean(text.trim() || stripHtmlTags(html).trim());
    const hasImages = images.length > 0 || /<img[\s>]/i.test(html);

    if (!hasText && !hasImages) {
      const msg = source === 'hotkey'
        ? '剪贴板里没有检测到文字、表格或图片，请先复制内容再按快捷键。'
        : '内容为空，请先输入或粘贴文字、表格或图片。';
      this.notify('没有可转换的内容', msg);
      this.onToast('warn', msg);
      return { ok: false, reason: 'EMPTY_CONTENT', message: msg };
    }

    if (settings.format === 'txt' && !hasText && hasImages) {
      const msg = '剪贴板内容为图片，TXT 纯文本不支持图片，请切换到 PDF 格式后重试。';
      this.notify('TXT 格式不支持图片', msg);
      this.onToast('warn', msg);
      return { ok: false, reason: 'IMAGE_NOT_SUPPORTED_IN_TXT', message: msg };
    }

    if (this.busy) {
      return { ok: false, reason: 'BUSY', message: '正在转换上一条内容，请稍候。' };
    }

    this.busy = true;
    try {
      const generated = await exportContent({ text, html, images }, this.store.outputDir, settings, new Date());
      const plainText = text.trim() || stripHtmlTags(html).trim();

      const record = {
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
      this.store.addHistory(record);
      cleanupOldFiles(this.store.outputDir, settings.cleanupDays);

      let bridgeResult;
      if (openAfter) {
        bridgeResult = await copyFileToClipboard(generated.filePath);
        await shell.openPath(generated.filePath);
      } else {
        bridgeResult = await copyFileAndPaste(generated.filePath, {
          autoPaste: Boolean(autoPaste && settings.autoPaste)
        });
      }

      const feedback = this.buildFeedbackMessage(generated, bridgeResult, openAfter);
      if (feedback.notifyTitle) {
        this.notify(feedback.notifyTitle, feedback.notifyBody);
      }
      this.onToast(feedback.level, feedback.message);
      await this.onStateChange();

      return { ok: true, file: record, bridge: bridgeResult, message: feedback.message };
    } catch (err) {
      const message = `转换失败：${err.message}`;
      this.notify('转换出错', message);
      this.onToast('error', message);
      return { ok: false, reason: 'ERROR', message };
    } finally {
      this.busy = false;
    }
  }

  buildFeedbackMessage(generated, bridge, openAfter) {
    const sizeText = formatBytes(generated.sizeBytes);
    const pasteKey = isMac ? 'Command + V' : 'Ctrl + V';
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
}

module.exports = {
  ConversionService,
  formatBytes
};
