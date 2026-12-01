/**
 * 模块名称：核心剪贴板捕获、单次转换与批量/合订本转档调度服务
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：协调剪贴板多模态读取、输入校验、五大格式导出引擎、合订本合并导出、
 *           历史记录入库、过期文件清理及原生剪贴板回写/自动粘贴。
 */

const fs = require('fs');
const path = require('path');
const { clipboard, Notification, shell } = require('electron');
const { getPasteKeyLabel } = require('./config');
const {
  exportContent,
  exportBatchFiles,
  exportMergedBatch,
  cleanupOldFiles
} = require('./export/fileExporter');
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
      images.push({ src: img.toDataURL(), caption: '剪贴板截图' });
    }
  } catch (err) {
    console.warn('[clipboard] 跳过无法解析的剪贴板图片:', err.message);
  }
  return { text, html, images };
}

function normalizePayload(payload) {
  const text = String(payload?.text || '');
  const html = String(payload?.html || '');
  const editedHtml = String(payload?.editedHtml || '').trim();
  const images = Array.isArray(payload?.images) ? payload.images.filter(Boolean) : [];
  const customFileName = String(payload?.customFileName || '').trim().slice(0, 64);
  const docOverrides = payload?.docOverrides && typeof payload.docOverrides === 'object' ? payload.docOverrides : {};
  const overwriteTarget = payload?.overwriteTarget && typeof payload.overwriteTarget === 'object'
    ? payload.overwriteTarget
    : null;
  const plainText = (editedHtml ? stripHtmlTags(editedHtml).trim() : '') || text.trim() || stripHtmlTags(html).trim();
  const hasImages = images.length > 0 || /<img[\s>]/i.test(html) || /<img[\s>]/i.test(editedHtml);
  return {
    text,
    html,
    editedHtml,
    images,
    customFileName,
    docOverrides,
    overwriteTarget,
    plainText,
    hasText: Boolean(plainText),
    hasImages
  };
}

function validateInput(input, settings, source) {
  if (!input.hasText && !input.hasImages) {
    const message = source === 'hotkey'
      ? '剪贴板里没有检测到文字、表格或图片，请先复制内容再按快捷键。'
      : '内容为空，请先输入、粘贴或拖入文字、表格或图片。';
    return { reason: 'EMPTY_CONTENT', title: '没有可转换的内容', message };
  }

  if (settings.format === 'txt' && !input.hasText && input.hasImages) {
    return {
      reason: 'IMAGE_NOT_SUPPORTED_IN_TXT',
      title: 'TXT 格式不支持纯图片',
      message: '当前内容为纯图片，TXT 纯文本不支持图片，请切换到 PDF、Word 或 HTML 格式后重试。'
    };
  }
  return null;
}

function buildFeedbackMessage(generated, bridge, openAfter) {
  const sizeText = formatBytes(generated.sizeBytes);
  const pasteKey = getPasteKeyLabel();
  const notes = [];
  if (generated.mode === 'edited') notes.push('已应用右侧成稿精修');
  else if (generated.mode === 'rich-html') notes.push('已保留原表格/图文排版');
  else if (generated.mode === 'dialogue') notes.push('已自动识别多轮对话');
  else if (generated.mode === 'image') notes.push('图片已打包转档');
  if (generated.overwritten) notes.push('已覆盖更新原文件');
  if (generated.partCount > 1) notes.push(`超长内容已分段导出 ${generated.partCount} 张长图`);
  if (generated.redactHitCount > 0) notes.push(`已脱敏 ${generated.redactHitCount} 处`);
  const modeNote = notes.length ? `（${notes.join(' · ')}）` : '';

  const verb = generated.overwritten ? '已覆盖更新' : '已生成';
  if (openAfter) {
    return {
      level: 'success',
      message: `${verb} ${generated.fileName}（${sizeText}）${modeNote}，已打开预览并放入剪贴板。`
    };
  }
  if (bridge.pasted) {
    return {
      level: 'success',
      notifyTitle: '秒贴已转为文件并粘贴',
      notifyBody: `${generated.fileName}（${sizeText}）`,
      message: `${verb} ${generated.fileName}（${sizeText}）${modeNote}并自动粘贴到当前窗口。`
    };
  }
  if (bridge.copied && bridge.reason === 'NO_ACCESSIBILITY') {
    return {
      level: 'success',
      notifyTitle: '文件已放入剪贴板',
      notifyBody: `请按一次 ${pasteKey} 粘贴 ${generated.fileName}`,
      message: `${verb} ${generated.fileName}（${sizeText}）${modeNote}并放入剪贴板，请按一次 ${pasteKey} 粘贴。`
    };
  }
  if (bridge.copied) {
    return {
      level: 'success',
      notifyTitle: generated.overwritten ? '原文件已覆盖更新' : '文件已放入剪贴板',
      notifyBody: `${generated.fileName}（${sizeText}），按 ${pasteKey} 粘贴发送`,
      message: `${verb} ${generated.fileName}（${sizeText}）${modeNote}并放入剪贴板，按 ${pasteKey} 即可发送。`
    };
  }
  return {
    level: 'error',
    notifyTitle: '文件已生成，但复制失败',
    notifyBody: generated.fileName,
    message: `文件已生成：${generated.fileName}，但写入剪贴板失败（${bridge.reason || '未知原因'}）。`
  };
}

function buildSourceSnapshot(input) {
  const MAX_SNAPSHOT_CHARS = 65536;
  const text = String(input.text || '').slice(0, MAX_SNAPSHOT_CHARS);
  const rawHtml = String(input.html || '');
  const rawEdited = String(input.editedHtml || '');
  // 跳过包含巨型内联图片的数据，避免 history.json 体积膨胀
  const html = rawHtml.length <= MAX_SNAPSHOT_CHARS && !/data:image\/[^"']{4096,}/i.test(rawHtml)
    ? rawHtml
    : '';
  const editedHtml = rawEdited.length <= MAX_SNAPSHOT_CHARS && !/data:image\/[^"']{4096,}/i.test(rawEdited)
    ? rawEdited
    : '';
  if (!text && !html && !editedHtml) return null;
  return {
    text,
    html,
    editedHtml,
    customFileName: input.customFileName || '',
    docOverrides: input.docOverrides && typeof input.docOverrides === 'object' ? input.docOverrides : {},
    imageCount: Array.isArray(input.images) ? input.images.length : 0,
    truncated: String(input.text || '').length > MAX_SNAPSHOT_CHARS
  };
}

function buildHistoryRecord(generated, input, durationMs = 0) {
  const plainText = input.plainText || '';
  const hasImages = Boolean(input.hasImages);
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: generated.title,
    fileName: generated.fileName,
    filePath: generated.filePath,
    format: generated.format,
    pdfStyle: generated.pdfStyle || null,
    theme: generated.theme || null,
    mode: generated.mode || null,
    charCount: plainText.replace(/\s/g, '').length,
    sizeBytes: generated.sizeBytes,
    durationMs,
    redactHitCount: generated.redactHitCount || 0,
    partCount: generated.partCount || 1,
    createdAt: new Date().toISOString(),
    previewText: plainText.replace(/\s+/g, ' ').slice(0, 100) || (hasImages ? '[图片文档]' : ''),
    sourceSnapshot: buildSourceSnapshot(input)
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

function createConversionService({ store, onToast, onStateChange, onBeforeClipboardWrite = null }) {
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
      return { ok: false, reason: 'BUSY', message: '正在执行转档任务，请稍候。' };
    }

    busy = true;
    const startedAt = Date.now();
    try {
      const exportPayload = { ...input };
      if (input.overwriteTarget && input.overwriteTarget.filePath) {
        const fs = require('fs');
        const path = require('path');
        try {
          const realRoot = fs.realpathSync(store.outputDir);
          const candidate = path.resolve(input.overwriteTarget.filePath);
          const candidateDir = fs.existsSync(path.dirname(candidate)) ? fs.realpathSync(path.dirname(candidate)) : '';
          if (candidateDir === realRoot) {
            exportPayload.overwriteFilePath = path.join(realRoot, path.basename(candidate));
          }
        } catch {
          // 路径越界或不可用时自动退回新建唯一文件
        }
      }

      const generated = await exportContent(exportPayload, store.outputDir, settings, new Date());
      const record = buildHistoryRecord(generated, input, Date.now() - startedAt);
      if (generated.overwritten && input.overwriteTarget?.id) {
        const updated = store.updateHistoryItem(input.overwriteTarget.id, {
          title: record.title,
          fileName: record.fileName,
          filePath: record.filePath,
          format: record.format,
          pdfStyle: record.pdfStyle,
          theme: record.theme,
          mode: record.mode,
          charCount: record.charCount,
          sizeBytes: record.sizeBytes,
          durationMs: record.durationMs,
          redactHitCount: record.redactHitCount,
          previewText: record.previewText,
          sourceSnapshot: record.sourceSnapshot
        });
        if (!updated) store.addHistory(record);
      } else {
        store.addHistory(record);
      }
      if (!settings.customOutputDir) {
        cleanupOldFiles(store.defaultOutputDir, settings.cleanupDays);
      }

      if (typeof onBeforeClipboardWrite === 'function') onBeforeClipboardWrite();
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

  async function convertBatch(filePaths, options = {}, onProgress = null) {
    if (busy) {
      return { ok: false, message: '当前有正在执行的转档任务，请稍后再试。', results: [] };
    }
    if (!Array.isArray(filePaths) || filePaths.length === 0) {
      return { ok: false, message: '请先添加至少一个待转换的本地文件。', results: [] };
    }

    busy = true;
    try {
      const settings = store.getSettings();
      const isMerge = Boolean(options && options.mergeMode);
      const summary = isMerge
        ? await exportMergedBatch(filePaths, store.outputDir, settings, options, onProgress)
        : await exportBatchFiles(filePaths, store.outputDir, settings, onProgress);

      for (const item of summary.results) {
        if (!item.ok) continue;
        store.addHistory({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title: item.sourceName,
          fileName: item.fileName,
          filePath: item.filePath,
          format: item.format,
          pdfStyle: settings.pdfStyle,
          theme: settings.theme,
          mode: item.mode,
          charCount: item.charCount || 0,
          sizeBytes: item.sizeBytes || 0,
          durationMs: item.durationMs || 0,
          createdAt: new Date().toISOString(),
          previewText: isMerge
            ? `[合订本合并] 共整合 ${summary.succeeded} 份文档`
            : `[批量转档] 源文件：${item.sourceName}`
        });
      }

      if (!settings.customOutputDir) {
        cleanupOldFiles(store.defaultOutputDir, settings.cleanupDays);
      }
      await onStateChange();

      const msg = isMerge
        ? `合订本生成完成：已合并 ${summary.succeeded} 个文件${summary.failed ? `（跳过 ${summary.failed} 个）` : ''}。`
        : `批量转档完成：成功 ${summary.succeeded} 个，失败 ${summary.failed} 个（耗时 ${(summary.durationMs / 1000).toFixed(1)} 秒）。`;
      notify(isMerge ? '合订本已生成' : '批量转档已完成', msg);
      onToast(summary.failed > 0 ? 'warn' : 'success', msg);
      return { ok: true, message: msg, ...summary };
    } catch (err) {
      const msg = `批量转档异常：${err.message}`;
      onToast('error', msg);
      return { ok: false, message: msg, results: [] };
    } finally {
      busy = false;
    }
  }

  async function convertPayloadToPath(payload, targetFilePath, { openAfter = false } = {}) {
    const settings = store.getSettings();
    const input = normalizePayload(payload);
    const invalid = validateInput(input, settings, 'manual');
    if (invalid) {
      onToast('warn', invalid.message);
      return { ok: false, reason: invalid.reason, message: invalid.message };
    }
    if (busy) {
      return { ok: false, reason: 'BUSY', message: '正在执行转档任务，请稍候。' };
    }

    busy = true;
    const startedAt = Date.now();
    const tmpStageDir = path.join(store.defaultOutputDir, `.saveas_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    try {
      fs.mkdirSync(tmpStageDir, { recursive: true });
      const targetParsed = path.parse(targetFilePath);
      const generated = await exportContent(
        { ...input, customFileName: targetParsed.name },
        tmpStageDir,
        settings,
        new Date()
      );

      fs.mkdirSync(targetParsed.dir, { recursive: true });
      await fs.promises.copyFile(generated.filePath, targetFilePath);
      const finalStat = await fs.promises.stat(targetFilePath);

      // 若超长 PNG 生成多张分段图，一并复制到目标目录
      const extraSaved = [];
      if (Array.isArray(generated.extraFiles) && generated.extraFiles.length > 0) {
        for (let idx = 0; idx < generated.extraFiles.length; idx += 1) {
          const extraDest = path.join(targetParsed.dir, `${targetParsed.name}_P${idx + 2}${targetParsed.ext}`);
          await fs.promises.copyFile(generated.extraFiles[idx], extraDest);
          extraSaved.push(extraDest);
        }
      }

      const finalGenerated = {
        ...generated,
        filePath: targetFilePath,
        fileName: path.basename(targetFilePath),
        sizeBytes: finalStat.size,
        extraFiles: extraSaved
      };
      const record = buildHistoryRecord(finalGenerated, input, Date.now() - startedAt);
      store.addHistory(record);

      if (typeof onBeforeClipboardWrite === 'function') onBeforeClipboardWrite();
      const bridgeResult = await copyFileToClipboard(targetFilePath);
      if (openAfter) await shell.openPath(targetFilePath);

      const partTip = extraSaved.length ? `（共 ${extraSaved.length + 1} 张长图）` : '';
      const msg = `已另存为 ${finalGenerated.fileName}（${formatBytes(finalStat.size)}）${partTip}并同步放入剪贴板。`;
      onToast('success', msg);
      await onStateChange();
      return { ok: true, file: record, bridge: bridgeResult, message: msg };
    } catch (err) {
      const msg = `另存为失败：${err.message}`;
      onToast('error', msg);
      return { ok: false, reason: 'ERROR', message: msg };
    } finally {
      fs.rmSync(tmpStageDir, { recursive: true, force: true });
      busy = false;
    }
  }

  return {
    notify,
    readClipboardContent,
    convertClipboard,
    convertPayload,
    convertPayloadToPath,
    convertBatch
  };
}

module.exports = {
  createConversionService,
  readClipboardContent,
  formatBytes
};
