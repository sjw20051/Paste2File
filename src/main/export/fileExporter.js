/**
 * 模块名称：六大格式文件导出、高清长图 PNG、精细 PDF 控制与批量合订本调度引擎
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：负责将多模态内容（含隐私脱敏预处理）导出为 PDF、原生 Word (.docx)、
 *           高清长图 PNG (.png)、独立离线 HTML、标准 Markdown (.md) 或防乱码 TXT 文件，
 *           并支持多文件逐个批量转档与“合并为单份带总目录合订本”两种调度模式。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  APP_SHORT_NAME,
  PDF_PAGE_PROFILES,
  SUPPORTED_IMPORT_EXTENSIONS,
  SUPPORTED_IMAGE_EXTENSIONS,
  resolvePdfMargins
} = require('../config');
const {
  buildConfiguredFilename,
  escapeHtml,
  formatTxtContent
} = require('../parser/filename');
const {
  stripHtmlTags,
  shouldUseRichHtml,
  sanitizeRichHtml,
  sanitizeEditedDocumentHtml
} = require('../parser/htmlSanitizer');
const { htmlToMarkdown, buildMarkdownDocument } = require('../parser/htmlToMarkdown');
const { extractDocxToMarkdown } = require('../parser/docxReader');
const { redactPayload, redactHtml } = require('../parser/redactor');
const {
  buildTextDocumentHtml,
  buildRichDocumentHtml,
  buildImageDocumentHtml,
  buildEditedDocumentHtml
} = require('./htmlBuilder');
const { buildDocxBuffer } = require('./docxBuilder');
const { inlineExternalImages } = require('./imageInliner');

const MAX_BATCH_FILE_BYTES = 15 * 1024 * 1024;
const MAX_LOCAL_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_SINGLE_PNG_HEIGHT = 12000;

const IMAGE_EXT_TO_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp'
};

function allocateUniquePath(dir, fileName) {
  const parsed = path.parse(fileName);
  let target = path.join(dir, fileName);
  let seq = 2;
  while (fs.existsSync(target)) {
    target = path.join(dir, `${parsed.name}_${seq}${parsed.ext}`);
    seq += 1;
  }
  return target;
}

/**
 * 若指定了位于受管输出目录内且扩展名一致的覆盖目标路径，则原地覆写，否则分配唯一新文件名
 */
function resolveOutputFilePath(outputDir, defaultFileName, options = {}) {
  const overwrite = String(options.overwriteFilePath || '').trim();
  if (overwrite) {
    const resolvedDir = path.resolve(outputDir);
    const resolvedTarget = path.resolve(overwrite);
    const targetExt = path.extname(resolvedTarget).toLowerCase();
    const expectedExt = path.extname(defaultFileName).toLowerCase();
    if (path.dirname(resolvedTarget) === resolvedDir && targetExt === expectedExt) {
      return { filePath: resolvedTarget, overwritten: true };
    }
  }
  return { filePath: allocateUniquePath(outputDir, defaultFileName), overwritten: false };
}

function cleanupOldFiles(outputDir, retentionDays) {
  if (!retentionDays || retentionDays <= 0 || !fs.existsSync(outputDir)) return 0;

  const expireBefore = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const name of fs.readdirSync(outputDir)) {
    if (name.startsWith('.')) continue;
    const fullPath = path.join(outputDir, name);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && stat.mtimeMs < expireBefore) {
        fs.unlinkSync(fullPath);
        removed += 1;
      }
    } catch {
      continue;
    }
  }
  return removed;
}

/**
 * 离屏渲染矢量 PDF（支持竖向/横向页面、三档边距与页码居中/居右/隐藏控制）
 */
async function printHtmlToPdf(html, filePath, options = {}) {
  const { BrowserWindow } = require('electron');
  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const landscape = options.pdfOrientation === 'landscape';
  const profile = PDF_PAGE_PROFILES[pdfStyle];
  const margins = resolvePdfMargins(pdfStyle, options.pdfMargin);
  const pageNumberMode = options.pdfPageNumber || 'center';

  const tmpDir = path.join(path.dirname(filePath), '.tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  const tmpHtml = path.join(tmpDir, `render_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.html`);
  await fs.promises.writeFile(tmpHtml, html, 'utf8');

  const offscreenWin = new BrowserWindow({
    show: false,
    width: landscape ? profile.landscapeWidth : profile.windowWidth,
    height: 900,
    webPreferences: {
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const safeHeader = escapeHtml(String(options.headerText || '').trim().slice(0, 40));
  const headerTemplate = safeHeader
    ? `<div style="width:100%;text-align:center;font-size:8.5px;color:#94a3b8;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">${safeHeader}</div>`
    : '<div></div>';

  const showFooter = options.docOverrides?.showFooter !== false;
  const footerAlign = pageNumberMode === 'right' ? 'right' : 'center';
  const footerPad = pageNumberMode === 'right' ? 'padding-right:22px;' : '';
  const brandSuffix = showFooter ? ` · ${APP_SHORT_NAME}` : '';
  const footerTemplate = pageNumberMode === 'none'
    ? (showFooter
      ? `<div style="width:100%;text-align:center;font-size:9px;color:#94a3b8;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">${APP_SHORT_NAME}</div>`
      : '<div></div>')
    : `<div style="width:100%;text-align:${footerAlign};${footerPad}font-size:9px;color:#94a3b8;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">第 <span class="pageNumber"></span> / <span class="totalPages"></span> 页${brandSuffix}</div>`;

  const displayHeaderFooter = Boolean(safeHeader) || pageNumberMode !== 'none' || showFooter;

  try {
    await offscreenWin.loadFile(tmpHtml);
    const pdfBuffer = await offscreenWin.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: false,
      pageSize: profile.pageSize,
      landscape,
      margins,
      displayHeaderFooter,
      headerTemplate,
      footerTemplate
    });
    await fs.promises.writeFile(filePath, pdfBuffer);
    return fs.promises.stat(filePath);
  } finally {
    if (!offscreenWin.isDestroyed()) offscreenWin.destroy();
    fs.rmSync(tmpHtml, { force: true });
  }
}

/**
 * 离屏渲染高清无损长图 PNG（自动测高，超长文档按安全像素上限优雅分段输出）
 */
async function renderHtmlToPng(html, filePath, options = {}) {
  const { BrowserWindow } = require('electron');
  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const landscape = options.pdfOrientation === 'landscape';
  const profile = PDF_PAGE_PROFILES[pdfStyle];
  const viewportWidth = landscape ? profile.landscapeWidth : profile.windowWidth;

  const tmpDir = path.join(path.dirname(filePath), '.tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const tmpHtml = path.join(tmpDir, `png_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.html`);
  await fs.promises.writeFile(tmpHtml, html, 'utf8');

  const offscreenWin = new BrowserWindow({
    show: false,
    width: viewportWidth,
    height: 900,
    useContentSize: true,
    frame: false,
    transparent: false,
    backgroundColor: '#ffffff',
    enableLargerThanScreen: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: false
    }
  });

  const waitFrame = () => new Promise((resolve) => setTimeout(resolve, 120));

  try {
    await offscreenWin.loadFile(tmpHtml);
    await waitFrame();
    const measuredHeight = await offscreenWin.webContents.executeJavaScript(
      'Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0, 320)',
      true
    );
    const totalHeight = Math.max(320, Math.ceil(Number(measuredHeight) || 900));

    if (totalHeight <= MAX_SINGLE_PNG_HEIGHT) {
      offscreenWin.setContentSize(viewportWidth, totalHeight);
      await waitFrame();
      const shot = await offscreenWin.webContents.capturePage();
      const pngBuffer = shot.toPNG();
      await fs.promises.writeFile(filePath, pngBuffer);
      const stat = await fs.promises.stat(filePath);
      return { stat, filePath, partCount: 1, extraFiles: [] };
    }

    // 超长文档按安全高度分段导出，避免 GPU 纹理超限
    const sliceHeight = MAX_SINGLE_PNG_HEIGHT;
    const partCount = Math.ceil(totalHeight / sliceHeight);
    const parsed = path.parse(filePath);
    const createdFiles = [];

    for (let idx = 0; idx < partCount; idx += 1) {
      const yOffset = idx * sliceHeight;
      const chunkH = Math.min(sliceHeight, totalHeight - yOffset);
      offscreenWin.setContentSize(viewportWidth, chunkH);
      await offscreenWin.webContents.executeJavaScript(`window.scrollTo(0, ${yOffset}); true;`, true);
      await waitFrame();
      const shot = await offscreenWin.webContents.capturePage();
      const targetName = `${parsed.name}_P${idx + 1}${parsed.ext}`;
      const partPath = idx === 0
        ? allocateUniquePath(parsed.dir, targetName)
        : allocateUniquePath(parsed.dir, targetName);
      await fs.promises.writeFile(partPath, shot.toPNG());
      createdFiles.push(partPath);
    }

    const firstStat = await fs.promises.stat(createdFiles[0]);
    return {
      stat: firstStat,
      filePath: createdFiles[0],
      partCount: createdFiles.length,
      extraFiles: createdFiles.slice(1)
    };
  } finally {
    if (!offscreenWin.isDestroyed()) offscreenWin.destroy();
    fs.rmSync(tmpHtml, { force: true });
  }
}

async function prepareDocumentMarkup(payload, ext, options = {}, now = new Date()) {
  const text = String(payload.text || '');
  const rawHtml = String(payload.html || '');
  const editedHtml = String(payload.editedHtml || '').trim();
  const images = Array.isArray(payload.images) ? payload.images.filter(Boolean) : [];
  const preserveRichFormat = options.preserveRichFormat !== false;
  const customTitle = String(options.docOverrides?.customTitle || '').trim();
  const overrideTitle = customTitle || options.overrideTitle || '';
  const renderOptions = {
    ...options,
    pdfStyle: options.pdfStyle === 'a4' ? 'a4' : 'mobile',
    detectDialogue: options.detectDialogue !== false,
    createdAt: now,
    standaloneHtml: ext === 'html',
    isPngExport: ext === 'png'
  };

  // 若用户在右侧成稿区进行了可视化精修，优先直接采用安全净化后的精修终稿
  if (editedHtml) {
    const cleanedEdited = sanitizeEditedDocumentHtml(editedHtml);
    if (cleanedEdited) {
      const inlined = await inlineExternalImages(cleanedEdited);
      const plainSource = stripHtmlTags(inlined).trim() || text.trim();
      const { title, fileName } = buildConfiguredFilename(
        overrideTitle || plainSource,
        ext,
        options,
        now,
        '精修文档'
      );
      const html = buildEditedDocumentHtml(inlined, {
        ...renderOptions,
        title: overrideTitle || title,
        plainText: plainSource
      });
      return { html, title: overrideTitle || title, fileName, mode: 'edited' };
    }
  }

  if (!text.trim() && !rawHtml.trim() && images.length > 0) {
    const { title, fileName } = buildConfiguredFilename('', ext, options, now, overrideTitle || '图片文档');
    const html = buildImageDocumentHtml(images, { ...renderOptions, title: overrideTitle || title });
    return { html, title: overrideTitle || title, fileName, mode: 'image' };
  }

  if (preserveRichFormat && shouldUseRichHtml(rawHtml, text)) {
    const cleaned = sanitizeRichHtml(rawHtml);
    if (cleaned) {
      const inlined = await inlineExternalImages(cleaned);
      const plainSource = text.trim() || stripHtmlTags(inlined);
      const { title, fileName } = buildConfiguredFilename(
        overrideTitle || plainSource,
        ext,
        options,
        now,
        '图文表格文档'
      );
      const html = buildRichDocumentHtml(inlined, {
        ...renderOptions,
        title: overrideTitle || title,
        plainText: plainSource,
        extraImages: images
      });
      return { html, title: overrideTitle || title, fileName, mode: 'rich-html' };
    }
  }

  const effectiveText = text.trim() ? text : stripHtmlTags(rawHtml);
  const { title, fileName } = buildConfiguredFilename(overrideTitle || effectiveText, ext, options, now);
  const html = buildTextDocumentHtml(effectiveText, {
    ...renderOptions,
    title: overrideTitle || title,
    extraImages: images
  });
  const mode = html.includes('class="dialogue-list"') ? 'dialogue' : 'markdown';
  return { html, title: overrideTitle || title, fileName, mode };
}

async function exportTxtFile(text, outputDir, now = new Date(), options = {}) {
  fs.mkdirSync(outputDir, { recursive: true });
  const overrideTitle = String(options.docOverrides?.customTitle || options.overrideTitle || '').trim();
  const { title, fileName } = buildConfiguredFilename(overrideTitle || text, 'txt', options, now);
  const { filePath, overwritten } = resolveOutputFilePath(outputDir, fileName, options);
  await fs.promises.writeFile(filePath, formatTxtContent(text), 'utf8');
  const stat = await fs.promises.stat(filePath);
  return {
    title: overrideTitle || title,
    fileName: path.basename(filePath),
    filePath,
    overwritten,
    format: 'txt',
    mode: 'text',
    sizeBytes: stat.size
  };
}

async function exportMarkdownFile(payload, outputDir, options = {}, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const overrideTitle = String(options.docOverrides?.customTitle || options.overrideTitle || '').trim();
  const mdDoc = buildMarkdownDocument(payload, { ...options, title: overrideTitle, createdAt: now });
  const { fileName } = buildConfiguredFilename(mdDoc.title, 'md', options, now);
  const { filePath, overwritten } = resolveOutputFilePath(outputDir, fileName, options);
  await fs.promises.writeFile(filePath, mdDoc.content, 'utf8');
  const stat = await fs.promises.stat(filePath);
  return {
    title: mdDoc.title,
    fileName: path.basename(filePath),
    filePath,
    overwritten,
    format: 'md',
    mode: mdDoc.mode,
    sizeBytes: stat.size
  };
}

async function exportDocxFile(payload, outputDir, options = {}, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const overrideTitle = String(options.docOverrides?.customTitle || options.overrideTitle || '').trim();
  const built = buildDocxBuffer(payload, { ...options, title: overrideTitle, createdAt: now });
  const { fileName } = buildConfiguredFilename(built.title, 'docx', options, now);
  const { filePath, overwritten } = resolveOutputFilePath(outputDir, fileName, options);
  await fs.promises.writeFile(filePath, built.buffer);
  const stat = await fs.promises.stat(filePath);
  return {
    title: built.title,
    fileName: path.basename(filePath),
    filePath,
    overwritten,
    format: 'docx',
    pdfStyle: 'a4',
    theme: options.theme || 'fresh',
    mode: built.mode,
    sizeBytes: stat.size
  };
}

async function exportHtmlFile(payload, outputDir, options = {}, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const prepared = await prepareDocumentMarkup(payload, 'html', options, now);
  const { filePath, overwritten } = resolveOutputFilePath(outputDir, prepared.fileName, options);
  await fs.promises.writeFile(filePath, prepared.html, 'utf8');
  const stat = await fs.promises.stat(filePath);
  return {
    title: prepared.title,
    fileName: path.basename(filePath),
    filePath,
    overwritten,
    format: 'html',
    pdfStyle: options.pdfStyle === 'a4' ? 'a4' : 'mobile',
    theme: options.theme || 'fresh',
    mode: prepared.mode,
    sizeBytes: stat.size
  };
}

async function exportPngFile(payload, outputDir, options = {}, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const prepared = await prepareDocumentMarkup(payload, 'png', options, now);
  const { filePath: initialPath, overwritten } = resolveOutputFilePath(outputDir, prepared.fileName, options);
  const rendered = await renderHtmlToPng(prepared.html, initialPath, options);
  return {
    title: prepared.title,
    fileName: path.basename(rendered.filePath),
    filePath: rendered.filePath,
    overwritten: overwritten && rendered.partCount === 1,
    format: 'png',
    pdfStyle: options.pdfStyle === 'a4' ? 'a4' : 'mobile',
    theme: options.theme || 'fresh',
    mode: prepared.mode,
    sizeBytes: rendered.stat.size,
    partCount: rendered.partCount,
    extraFiles: rendered.extraFiles
  };
}

async function exportPdfFile(payload, outputDir, options = {}, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const prepared = await prepareDocumentMarkup(payload, 'pdf', options, now);
  const { filePath, overwritten } = resolveOutputFilePath(outputDir, prepared.fileName, options);
  const pdfOpts = {
    ...options,
    headerText: String(options.docOverrides?.customHeader || options.headerText || '').trim()
  };
  const stat = await printHtmlToPdf(prepared.html, filePath, pdfOpts);
  return {
    title: prepared.title,
    fileName: path.basename(filePath),
    filePath,
    overwritten,
    format: 'pdf',
    pdfStyle: options.pdfStyle === 'a4' ? 'a4' : 'mobile',
    theme: options.theme || 'fresh',
    mode: prepared.mode,
    sizeBytes: stat.size
  };
}

/**
 * 统一单次内容导出调度入口（自动执行隐私脱敏预处理后分发至六大格式引擎，兼容精修终稿与原地覆盖）
 */
async function exportContent(rawPayload, outputDir, settings, now = new Date()) {
  const baseInput = typeof rawPayload === 'string' ? { text: rawPayload } : (rawPayload || {});
  const redacted = redactPayload(baseInput, settings);
  let editedHtml = String(baseInput.editedHtml || '').trim();
  let extraRedactHits = 0;
  if (editedHtml && settings.redactEnabled) {
    const redEdited = redactHtml(editedHtml, settings.redactRules, settings.customRedactTerms);
    editedHtml = redEdited.html;
    extraRedactHits = redEdited.hitCount;
  }

  const input = {
    ...redacted.payload,
    editedHtml
  };
  const docOverrides = baseInput.docOverrides && typeof baseInput.docOverrides === 'object' ? baseInput.docOverrides : {};
  const effectiveSettings = {
    ...settings,
    docOverrides,
    overwriteFilePath: baseInput.overwriteFilePath || settings.overwriteFilePath || '',
    customFileName: baseInput.customFileName || settings.customFileName || '',
    _redactHitCount: redacted.applied ? Math.max(redacted.hitCount, extraRedactHits) : 0
  };

  let res;
  if (settings.format === 'txt') {
    const plain = editedHtml
      ? stripHtmlTags(editedHtml).trim()
      : (String(input.text || '').trim() || stripHtmlTags(input.html || '').trim());
    res = await exportTxtFile(plain, outputDir, now, effectiveSettings);
  } else if (settings.format === 'md') {
    const mdPayload = editedHtml ? { ...input, html: editedHtml, text: '' } : input;
    res = await exportMarkdownFile(mdPayload, outputDir, effectiveSettings, now);
  } else if (settings.format === 'docx') {
    const docxPayload = editedHtml
      ? { ...input, text: htmlToMarkdown(editedHtml) || stripHtmlTags(editedHtml), html: '' }
      : input;
    res = await exportDocxFile(docxPayload, outputDir, effectiveSettings, now);
  } else if (settings.format === 'png') {
    res = await exportPngFile(input, outputDir, effectiveSettings, now);
  } else if (settings.format === 'html') {
    res = await exportHtmlFile(input, outputDir, effectiveSettings, now);
  } else {
    res = await exportPdfFile(input, outputDir, effectiveSettings, now);
  }

  return {
    ...res,
    redactHitCount: effectiveSettings._redactHitCount
  };
}

async function readLocalDocumentFile(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (!SUPPORTED_IMPORT_EXTENSIONS.includes(ext)) {
    throw new Error(`不支持的文件类型：${ext || '无扩展名'}`);
  }
  const stat = await fs.promises.stat(filePath);
  if (!stat.isFile()) throw new Error('目标路径不是常规文件');
  if (stat.size === 0) throw new Error('文件内容为空');
  if (stat.size > MAX_BATCH_FILE_BYTES) throw new Error('单文件体积超过 15 MB 上限');

  if (ext === '.docx') {
    const buf = await fs.promises.readFile(filePath);
    const md = extractDocxToMarkdown(buf);
    if (!md) throw new Error('Word 文档中未提取到可编辑文本内容');
    return {
      sourcePath: filePath,
      sourceName: path.basename(filePath),
      ext,
      sizeBytes: stat.size,
      text: md,
      html: '',
      images: []
    };
  }

  const raw = await fs.promises.readFile(filePath, 'utf8');
  const isHtml = ext === '.html' || ext === '.htm';
  return {
    sourcePath: filePath,
    sourceName: path.basename(filePath),
    ext,
    sizeBytes: stat.size,
    text: isHtml ? stripHtmlTags(raw).trim() : raw,
    html: isHtml ? raw : '',
    images: []
  };
}

/**
 * 读取本地图片文件为带图注的 Data URI 对象（供拖拽入窗使用）
 */
async function readLocalImageFile(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (!SUPPORTED_IMAGE_EXTENSIONS.includes(ext)) {
    throw new Error(`不支持的图片格式：${ext || '无扩展名'}`);
  }
  const stat = await fs.promises.stat(filePath);
  if (!stat.isFile() || stat.size === 0) throw new Error('图片文件无效');
  if (stat.size > MAX_LOCAL_IMAGE_BYTES) throw new Error('单张图片体积超过 10 MB 上限');

  const buf = await fs.promises.readFile(filePath);
  const mime = IMAGE_EXT_TO_MIME[ext] || 'image/png';
  return {
    src: `data:${mime};base64,${buf.toString('base64')}`,
    caption: path.parse(filePath).name
  };
}

/**
 * 批量转档模式一：多文件逐个独立输出
 */
async function exportBatchFiles(filePaths, outputDir, settings, onProgress = null) {
  const list = Array.isArray(filePaths) ? filePaths.filter(Boolean) : [];
  const results = [];
  let succeeded = 0;
  let failed = 0;
  const startedAt = Date.now();

  for (let index = 0; index < list.length; index += 1) {
    const sourcePath = list[index];
    const sourceName = path.basename(sourcePath);
    const itemStart = Date.now();
    if (typeof onProgress === 'function') {
      onProgress({ current: index + 1, total: list.length, sourceName, status: 'processing' });
    }

    try {
      const payload = await readLocalDocumentFile(sourcePath);
      const generated = await exportContent(payload, outputDir, settings, new Date());
      succeeded += 1;
      const entry = {
        ok: true,
        sourcePath,
        sourceName,
        fileName: generated.fileName,
        filePath: generated.filePath,
        format: generated.format,
        mode: generated.mode,
        sizeBytes: generated.sizeBytes,
        charCount: String(payload.text || '').replace(/\s/g, '').length,
        durationMs: Date.now() - itemStart
      };
      results.push(entry);
      if (typeof onProgress === 'function') {
        onProgress({ current: index + 1, total: list.length, sourceName, status: 'done', entry });
      }
    } catch (err) {
      failed += 1;
      const entry = {
        ok: false,
        sourcePath,
        sourceName,
        error: err.message || '转换失败',
        durationMs: Date.now() - itemStart
      };
      results.push(entry);
      if (typeof onProgress === 'function') {
        onProgress({ current: index + 1, total: list.length, sourceName, status: 'error', entry });
      }
    }
  }

  return {
    mergeMode: false,
    total: list.length,
    succeeded,
    failed,
    durationMs: Date.now() - startedAt,
    results
  };
}

/**
 * 批量转档模式二：合订本合并导出（按序整合多份本地文档为一份带章节标题与总目录的完整文件）
 */
async function exportMergedBatch(filePaths, outputDir, settings, options = {}, onProgress = null) {
  const list = Array.isArray(filePaths) ? filePaths.filter(Boolean) : [];
  const startedAt = Date.now();
  const chapters = [];
  const failedItems = [];
  let totalChars = 0;

  for (let index = 0; index < list.length; index += 1) {
    const sourcePath = list[index];
    const sourceName = path.basename(sourcePath);
    if (typeof onProgress === 'function') {
      onProgress({ current: index + 1, total: list.length, sourceName, status: 'processing' });
    }

    try {
      const doc = await readLocalDocumentFile(sourcePath);
      const chapterTitle = path.parse(sourceName).name;
      const chapterBody = doc.html ? htmlToMarkdown(doc.html) : String(doc.text || '').trim();
      totalChars += chapterBody.replace(/\s/g, '').length;
      chapters.push(`## 第 ${chapters.length + 1} 章 · ${chapterTitle}\n\n${chapterBody}`);
      if (typeof onProgress === 'function') {
        onProgress({ current: index + 1, total: list.length, sourceName, status: 'done' });
      }
    } catch (err) {
      failedItems.push({
        ok: false,
        sourcePath,
        sourceName,
        error: err.message || '读取失败',
        durationMs: 0
      });
      if (typeof onProgress === 'function') {
        onProgress({ current: index + 1, total: list.length, sourceName, status: 'error' });
      }
    }
  }

  if (chapters.length === 0) {
    return {
      mergeMode: true,
      total: list.length,
      succeeded: 0,
      failed: failedItems.length,
      durationMs: Date.now() - startedAt,
      results: failedItems
    };
  }

  const mergeTitle = String(options.mergeTitle || '').trim() || `文档合订本（共${chapters.length}篇）`;
  const mergedMarkdown = chapters.join('\n\n---\n\n');
  const generated = await exportContent(
    { text: mergedMarkdown, html: '', images: [] },
    outputDir,
    {
      ...settings,
      includeToc: true,
      detectDialogue: false,
      overrideTitle: mergeTitle
    },
    new Date()
  );

  const mergedEntry = {
    ok: true,
    sourcePath: list.join(' ; '),
    sourceName: `合订本（合并 ${chapters.length} 个文件）`,
    fileName: generated.fileName,
    filePath: generated.filePath,
    format: generated.format,
    mode: generated.mode,
    sizeBytes: generated.sizeBytes,
    charCount: totalChars,
    durationMs: Date.now() - startedAt
  };

  return {
    mergeMode: true,
    total: list.length,
    succeeded: chapters.length,
    failed: failedItems.length,
    durationMs: Date.now() - startedAt,
    mergedFile: mergedEntry,
    results: [mergedEntry, ...failedItems]
  };
}

module.exports = {
  allocateUniquePath,
  resolveOutputFilePath,
  exportTxtFile,
  exportMarkdownFile,
  exportDocxFile,
  exportPngFile,
  exportHtmlFile,
  exportPdfFile,
  exportContent,
  readLocalDocumentFile,
  readLocalImageFile,
  exportBatchFiles,
  exportMergedBatch,
  cleanupOldFiles
};
