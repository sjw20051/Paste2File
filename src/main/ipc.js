/**
 * 模块名称：主进程与渲染进程 IPC 通信桥接模块
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：注册所有受控跨进程接口，包括实时排版预览、剪贴板载入、本地文档与图片拖拽解析、
 *           单次/批量/合订本转档、模板管理、历史记录维护与系统环境诊断，严格校验安全边界。
 */

const fs = require('fs');
const path = require('path');
const {
  SUPPORTED_IMPORT_EXTENSIONS,
  SUPPORTED_IMAGE_EXTENSIONS,
  getPasteKeyLabel
} = require('./config');
const { analyzeContent } = require('./parser/analyzer');
const { buildConfiguredFilename } = require('./parser/filename');
const { stripHtmlTags } = require('./parser/htmlSanitizer');
const { buildPreviewHtml } = require('./export/htmlBuilder');
const { readLocalDocumentFile, readLocalImageFile } = require('./export/fileExporter');
const {
  copyFileToClipboard,
  checkMacAccessibility,
  openMacAccessibilitySettings
} = require('./platform/bridge');

const isMac = process.platform === 'darwin';

/**
 * 严格校验目标路径是否位于受管输出目录直接子级（防止路径穿越与符号链接逃逸）
 */
function isAllowedOutputFile(filePath, outputDir) {
  if (typeof filePath !== 'string' || !filePath || !outputDir) return false;
  if (!fs.existsSync(filePath) || !fs.existsSync(outputDir)) return false;
  try {
    const realRoot = fs.realpathSync(outputDir);
    const realFile = fs.realpathSync(filePath);
    return path.dirname(realFile) === realRoot && fs.statSync(realFile).isFile();
  } catch {
    return false;
  }
}

function isAuthorizedHistoryFile(filePath, store) {
  if (isAllowedOutputFile(filePath, store.outputDir)) return true;
  if (store.defaultOutputDir && store.defaultOutputDir !== store.outputDir && isAllowedOutputFile(filePath, store.defaultOutputDir)) {
    return true;
  }
  if (typeof filePath !== 'string' || !filePath) return false;
  const matched = Array.isArray(store.history) && store.history.some((item) => item && item.filePath === filePath);
  if (!matched) return false;
  try {
    const stat = fs.lstatSync(filePath);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

const SAVE_AS_FILTER_MAP = {
  pdf: { name: 'PDF 文档', extensions: ['pdf'] },
  docx: { name: 'Word 文档', extensions: ['docx'] },
  png: { name: '高清长图 PNG', extensions: ['png'] },
  html: { name: '离线网页 HTML', extensions: ['html'] },
  md: { name: 'Markdown 文稿', extensions: ['md'] },
  txt: { name: 'TXT 纯文本', extensions: ['txt'] }
};

function registerConversionHandlers(ipcMain, dialog, store, converter, getMainWindow) {
  ipcMain.handle('render-preview', (_, payload = {}) => {
    const settings = store.getSettings();
    const analysis = analyzeContent(payload, settings);
    const html = buildPreviewHtml(payload, settings);
    return { html, analysis };
  });

  ipcMain.handle('read-clipboard-preview', () => {
    return converter.readClipboardContent();
  });

  ipcMain.handle('convert-clipboard', (_, options = {}) => {
    return converter.convertClipboard({
      fromHotkey: false,
      autoPaste: Boolean(options.autoPaste),
      openAfter: Boolean(options.openAfter)
    });
  });

  ipcMain.handle('convert-custom-text', (_, payload = {}) => {
    return converter.convertPayload(
      {
        text: payload.text || '',
        html: payload.html || '',
        editedHtml: payload.editedHtml || '',
        images: Array.isArray(payload.images) ? payload.images : [],
        customFileName: payload.customFileName || '',
        docOverrides: payload.docOverrides && typeof payload.docOverrides === 'object' ? payload.docOverrides : {},
        overwriteTarget: payload.overwriteTarget && typeof payload.overwriteTarget === 'object' ? payload.overwriteTarget : null
      },
      {
        autoPaste: false,
        openAfter: Boolean(payload.openAfter),
        source: 'playground'
      }
    );
  });

  ipcMain.handle('save-as-custom-text', async (_, payload = {}) => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : undefined;
    const settings = store.getSettings();
    const ext = settings.format || 'pdf';
    const docOverrides = payload.docOverrides && typeof payload.docOverrides === 'object' ? payload.docOverrides : {};
    const textHint = String(docOverrides.customTitle || payload.customFileName || '').trim()
      || (payload.editedHtml ? stripHtmlTags(payload.editedHtml).trim() : '')
      || String(payload.text || '').trim()
      || stripHtmlTags(payload.html || '').trim();
    const { fileName } = buildConfiguredFilename(
      textHint,
      ext,
      { ...settings, customFileName: payload.customFileName || '' },
      new Date()
    );
    const { app } = require('electron');
    const initialDir = settings.customOutputDir ? store.outputDir : app.getPath('desktop');
    const filter = SAVE_AS_FILTER_MAP[ext] || SAVE_AS_FILTER_MAP.pdf;

    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: '另存为转档文件',
      defaultPath: path.join(initialDir, fileName),
      filters: [filter]
    });
    if (canceled || !filePath) {
      return { canceled: true, ok: false };
    }

    const expectedExt = `.${ext}`;
    const finalPath = path.extname(filePath).toLowerCase() === expectedExt ? filePath : `${filePath}${expectedExt}`;
    return converter.convertPayloadToPath(
      {
        text: payload.text || '',
        html: payload.html || '',
        editedHtml: payload.editedHtml || '',
        images: Array.isArray(payload.images) ? payload.images : [],
        customFileName: payload.customFileName || '',
        docOverrides
      },
      finalPath,
      { openAfter: Boolean(payload.openAfter) }
    );
  });

  ipcMain.handle('run-batch-convert', (_, payload = {}) => {
    const filePaths = Array.isArray(payload) ? payload : (payload.filePaths || []);
    const options = Array.isArray(payload) ? {} : {
      mergeMode: Boolean(payload.mergeMode),
      mergeTitle: payload.mergeTitle || ''
    };
    return converter.convertBatch(filePaths, options, (progress) => {
      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send('batch-progress', progress);
      }
    });
  });
}

function registerDialogHandlers(ipcMain, dialog, getMainWindow) {
  const docFilters = [
    { name: '支持的文档文件', extensions: ['txt', 'md', 'markdown', 'html', 'htm', 'docx'] },
    { name: 'Word 文档 (.docx)', extensions: ['docx'] },
    { name: 'Markdown / 文本文件', extensions: ['md', 'markdown', 'txt'] },
    { name: 'HTML 网页文件', extensions: ['html', 'htm'] }
  ];

  const imgFilters = [
    { name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }
  ];

  ipcMain.handle('import-local-file', async () => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '选择要导入工作台的文档文件',
      properties: ['openFile'],
      filters: docFilters
    });
    if (canceled || !filePaths || filePaths.length === 0) {
      return { canceled: true };
    }
    try {
      const doc = await readLocalDocumentFile(filePaths[0]);
      return { canceled: false, ok: true, doc };
    } catch (err) {
      return { canceled: false, ok: false, message: err.message || '读取文件失败' };
    }
  });

  ipcMain.handle('import-local-images', async () => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '选择要附加的图片文件',
      properties: ['openFile', 'multiSelections'],
      filters: imgFilters
    });
    if (canceled || !filePaths || filePaths.length === 0) {
      return { canceled: true, images: [] };
    }
    const images = [];
    for (const fp of filePaths.slice(0, 20)) {
      try {
        images.push(await readLocalImageFile(fp));
      } catch {
        continue;
      }
    }
    return { canceled: false, ok: true, images };
  });

  ipcMain.handle('read-dropped-files', async (_, filePaths = []) => {
    const list = Array.isArray(filePaths) ? filePaths.filter((p) => typeof p === 'string' && p).slice(0, 30) : [];
    const docs = [];
    const images = [];
    const batchCandidates = [];
    const skipped = [];

    for (const fp of list) {
      const ext = path.extname(fp).toLowerCase();
      try {
        if (SUPPORTED_IMPORT_EXTENSIONS.includes(ext)) {
          const stat = fs.statSync(fp);
          if (stat.isFile()) {
            batchCandidates.push({
              filePath: fp,
              fileName: path.basename(fp),
              ext,
              sizeBytes: stat.size
            });
            if (docs.length === 0) {
              docs.push(await readLocalDocumentFile(fp));
            }
          }
        } else if (SUPPORTED_IMAGE_EXTENSIONS.includes(ext)) {
          images.push(await readLocalImageFile(fp));
        } else {
          skipped.push(path.basename(fp));
        }
      } catch {
        skipped.push(path.basename(fp));
      }
    }
    return { docs, images, batchCandidates, skipped };
  });

  ipcMain.handle('select-batch-files', async () => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '选择待批量转档或合并的多个文件',
      properties: ['openFile', 'multiSelections'],
      filters: docFilters
    });
    if (canceled || !filePaths || filePaths.length === 0) {
      return { canceled: true, files: [] };
    }

    const files = [];
    for (const filePath of filePaths) {
      try {
        const stat = fs.statSync(filePath);
        if (stat.isFile()) {
          files.push({
            filePath,
            fileName: path.basename(filePath),
            ext: path.extname(filePath).toLowerCase(),
            sizeBytes: stat.size
          });
        }
      } catch {
        continue;
      }
    }
    return { canceled: false, files };
  });
}

function registerFileHandlers(ipcMain, dialog, shell, store, getAppState, getMainWindow, onStateChange, onBeforeClipboardWrite) {
  ipcMain.handle('copy-history-file', async (_, filePath) => {
    if (!isAuthorizedHistoryFile(filePath, store)) {
      return { ok: false, message: '该文件不在受管目录内，或已被移动删除。' };
    }
    if (typeof onBeforeClipboardWrite === 'function') onBeforeClipboardWrite();
    const res = await copyFileToClipboard(filePath);
    const pasteKey = getPasteKeyLabel();
    return {
      ok: Boolean(res.copied),
      message: res.copied
        ? `已将文件重新放入剪贴板，在目标窗口按 ${pasteKey} 即可发送。`
        : `复制失败：${res.reason || '未知原因'}`
    };
  });

  ipcMain.handle('open-file', async (_, filePath) => {
    if (!isAuthorizedHistoryFile(filePath, store)) return false;
    await shell.openPath(filePath);
    return true;
  });

  ipcMain.handle('reveal-file', (_, filePath) => {
    if (!isAuthorizedHistoryFile(filePath, store)) return false;
    shell.showItemInFolder(filePath);
    return true;
  });

  ipcMain.handle('open-output-folder', async () => {
    await shell.openPath(store.outputDir);
    return true;
  });

  ipcMain.handle('select-output-folder', async () => {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '选择默认导出保存文件夹',
      defaultPath: store.outputDir,
      properties: ['openDirectory', 'createDirectory']
    });
    if (canceled || !filePaths || filePaths.length === 0) {
      return { canceled: true, ok: false };
    }
    store.updateSettings({ customOutputDir: filePaths[0] });
    await onStateChange();
    return { canceled: false, ok: true, outputDir: store.outputDir, state: await getAppState() };
  });

  ipcMain.handle('delete-history-item', async (_, { id, removeFile = false } = {}) => {
    const removed = store.deleteHistoryItem(id);
    if (removed && removeFile && isAllowedOutputFile(removed.filePath, store.outputDir)) {
      try {
        fs.unlinkSync(removed.filePath);
      } catch {
        // 忽略已缺失文件的删除异常
      }
    }
    await onStateChange();
    return getAppState();
  });

  ipcMain.handle('clear-history', async () => {
    store.clearHistory();
    await onStateChange();
    return getAppState();
  });
}

function registerTemplateHandlers(ipcMain, store, getAppState, onSettingsChanged, onStateChange) {
  ipcMain.handle('apply-template', async (_, templateId) => {
    const prev = store.getSettings();
    const next = store.applyTemplate(templateId);
    if (!next) return { ok: false, message: '未找到指定排版模板' };
    onSettingsChanged(prev, next);
    await onStateChange();
    return { ok: true, state: await getAppState() };
  });

  ipcMain.handle('save-custom-template', async (_, payload = {}) => {
    try {
      const created = store.saveCustomTemplate(payload);
      await onStateChange();
      return { ok: true, template: created, state: await getAppState() };
    } catch (err) {
      return { ok: false, message: err.message || '保存模板失败' };
    }
  });

  ipcMain.handle('delete-custom-template', async (_, templateId) => {
    const ok = store.deleteCustomTemplate(templateId);
    await onStateChange();
    return { ok, state: await getAppState() };
  });
}

function registerAccessibilityHandlers(ipcMain, systemPreferences, onStateChange) {
  ipcMain.handle('check-accessibility', async () => {
    const trusted = isMac ? await checkMacAccessibility() : true;
    await onStateChange();
    return trusted;
  });

  ipcMain.handle('request-accessibility', async () => {
    if (!isMac) return true;
    try {
      systemPreferences.isTrustedAccessibilityClient(true);
    } catch (err) {
      console.warn('[accessibility] 触发系统授权提示失败，继续打开设置页:', err.message);
    }
    await openMacAccessibilitySettings();
    const trusted = await checkMacAccessibility();
    await onStateChange();
    return trusted;
  });
}

function registerIpcHandlers({
  store,
  converter,
  getAppState,
  getDiagnostics,
  getMainWindow,
  onSettingsChanged,
  onStateChange,
  onBeforeClipboardWrite
}) {
  const { ipcMain, shell, systemPreferences, dialog } = require('electron');

  ipcMain.handle('get-state', () => getAppState());
  ipcMain.handle('get-diagnostics', () => getDiagnostics());

  ipcMain.handle('update-settings', async (_, patch) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch || {});
    onSettingsChanged(prev, next);
    await onStateChange();
    return getAppState();
  });

  ipcMain.handle('reset-settings', async () => {
    const prev = store.getSettings();
    const next = store.resetSettings();
    onSettingsChanged(prev, next);
    await onStateChange();
    return getAppState();
  });

  registerConversionHandlers(ipcMain, dialog, store, converter, getMainWindow);
  registerDialogHandlers(ipcMain, dialog, getMainWindow);
  registerFileHandlers(ipcMain, dialog, shell, store, getAppState, getMainWindow, onStateChange, onBeforeClipboardWrite);
  registerTemplateHandlers(ipcMain, store, getAppState, onSettingsChanged, onStateChange);
  registerAccessibilityHandlers(ipcMain, systemPreferences, onStateChange);
}

module.exports = {
  registerIpcHandlers,
  isAllowedOutputFile
};
