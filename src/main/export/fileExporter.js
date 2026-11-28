const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { APP_NAME, PDF_PAGE_PROFILES } = require('../config');
const { buildSmartFilename, formatTxtContent } = require('../parser/filename');
const { stripHtmlTags, shouldUseRichHtml, sanitizeRichHtml } = require('../parser/htmlSanitizer');
const {
  buildTextDocumentHtml,
  buildRichDocumentHtml,
  buildImageDocumentHtml
} = require('./htmlBuilder');
const { inlineExternalImages } = require('./imageInliner');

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

async function printHtmlToPdf(html, filePath, pdfStyle) {
  const { BrowserWindow } = require('electron');
  const profile = PDF_PAGE_PROFILES[pdfStyle === 'a4' ? 'a4' : 'mobile'];
  const tmpDir = path.join(path.dirname(filePath), '.tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  // 通过本地临时 HTML 加载而非 data URL，避免超长文档触碰 Chromium URL 长度上限
  const tmpHtml = path.join(tmpDir, `render_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.html`);
  await fs.promises.writeFile(tmpHtml, html, 'utf8');

  const offscreenWin = new BrowserWindow({
    show: false,
    width: profile.windowWidth,
    height: 900,
    webPreferences: {
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  try {
    await offscreenWin.loadFile(tmpHtml);
    const pdfBuffer = await offscreenWin.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: false,
      pageSize: profile.pageSize,
      margins: profile.margins,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate:
        `<div style="width:100%;text-align:center;font-size:9px;color:#94a3b8;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">第 <span class="pageNumber"></span> / <span class="totalPages"></span> 页 · ${APP_NAME}</div>`
    });
    await fs.promises.writeFile(filePath, pdfBuffer);
    return fs.promises.stat(filePath);
  } finally {
    if (!offscreenWin.isDestroyed()) offscreenWin.destroy();
    if (fs.existsSync(tmpHtml)) {
      fs.unlink(tmpHtml, () => {});
    }
  }
}

async function exportTxtFile(text, outputDir, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const { title, fileName } = buildSmartFilename(text, 'txt', now);
  const filePath = allocateUniquePath(outputDir, fileName);
  await fs.promises.writeFile(filePath, formatTxtContent(text), 'utf8');
  const stat = await fs.promises.stat(filePath);
  return {
    title,
    fileName: path.basename(filePath),
    filePath,
    format: 'txt',
    mode: 'text',
    sizeBytes: stat.size
  };
}

async function exportPdfFile(payload, outputDir, options = {}, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });

  const text = String(payload.text || '');
  const rawHtml = String(payload.html || '');
  const images = Array.isArray(payload.images) ? payload.images.filter(Boolean) : [];
  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const detectDialogue = options.detectDialogue !== false;
  const preserveRichFormat = options.preserveRichFormat !== false;

  if (!text.trim() && !rawHtml.trim() && images.length > 0) {
    const { title, fileName } = buildSmartFilename('', 'pdf', now, '图片文档');
    const filePath = allocateUniquePath(outputDir, fileName);
    const html = buildImageDocumentHtml(images, { title, pdfStyle, createdAt: now });
    const stat = await printHtmlToPdf(html, filePath, pdfStyle);
    return { title, fileName: path.basename(filePath), filePath, format: 'pdf', pdfStyle, mode: 'image', sizeBytes: stat.size };
  }

  if (preserveRichFormat && shouldUseRichHtml(rawHtml, text)) {
    let cleaned = sanitizeRichHtml(rawHtml);
    if (cleaned) {
      cleaned = await inlineExternalImages(cleaned);
      if (images.length > 0 && !/<img[\s>]/i.test(cleaned)) {
        cleaned += images.map((src) => `<figure><img src="${src}" alt="附带图片" /></figure>`).join('');
      }
      const plainSource = text.trim() || stripHtmlTags(cleaned);
      const { title, fileName } = buildSmartFilename(plainSource, 'pdf', now, '图文表格文档');
      const filePath = allocateUniquePath(outputDir, fileName);
      const html = buildRichDocumentHtml(cleaned, { title, plainText: plainSource, pdfStyle, createdAt: now });
      const stat = await printHtmlToPdf(html, filePath, pdfStyle);
      return { title, fileName: path.basename(filePath), filePath, format: 'pdf', pdfStyle, mode: 'rich-html', sizeBytes: stat.size };
    }
  }

  const { title, fileName } = buildSmartFilename(text, 'pdf', now);
  const filePath = allocateUniquePath(outputDir, fileName);
  let html = buildTextDocumentHtml(text, { title, pdfStyle, detectDialogue, createdAt: now });
  if (images.length > 0) {
    const imageMarkup = images.map((src) => `<figure><img src="${src}" alt="附带图片" /></figure>`).join('\n');
    html = html.replace('</div>\n</body>', `${imageMarkup}\n</div>\n</body>`);
  }
  const stat = await printHtmlToPdf(html, filePath, pdfStyle);
  return { title, fileName: path.basename(filePath), filePath, format: 'pdf', pdfStyle, mode: 'markdown', sizeBytes: stat.size };
}

async function exportContent(payload, outputDir, settings, now = new Date()) {
  const input = typeof payload === 'string' ? { text: payload } : (payload || {});
  if (settings.format === 'txt') {
    const plain = String(input.text || '').trim() || stripHtmlTags(input.html || '').trim();
    return exportTxtFile(plain, outputDir, now);
  }
  return exportPdfFile(input, outputDir, settings, now);
}

module.exports = {
  exportTxtFile,
  exportPdfFile,
  exportContent,
  cleanupOldFiles
};
