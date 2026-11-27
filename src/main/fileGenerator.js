const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fileURLToPath } = require('url');
const {
  buildSmartFilename,
  stripHtmlTags,
  formatTxtContent,
  shouldUseRichHtml,
  sanitizeRichHtml,
  renderPdfHtml,
  renderRichPdfHtml,
  renderImagesPdfHtml
} = require('./textParser');

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml'
};

function ensureUniquePath(dir, fileName) {
  const parsed = path.parse(fileName);
  let candidate = path.join(dir, fileName);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${parsed.name}_${counter}${parsed.ext}`);
    counter += 1;
  }
  return candidate;
}

function cleanupOldFiles(outputDir, cleanupDays) {
  if (!cleanupDays || cleanupDays <= 0) return 0;
  if (!fs.existsSync(outputDir)) return 0;

  const cutoff = Date.now() - cleanupDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const name of fs.readdirSync(outputDir)) {
    if (name.startsWith('.')) continue;
    const fullPath = path.join(outputDir, name);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && stat.mtimeMs < cutoff) {
        fs.unlinkSync(fullPath);
        removed += 1;
      }
    } catch (_) {
      // Ignore single-file cleanup errors
    }
  }
  return removed;
}

async function resolveImageToDataUrl(src) {
  const trimmed = String(src || '').trim();
  if (!trimmed) return null;
  if (/^data:image\//i.test(trimmed)) return trimmed;

  // Local file:// image (e.g. copied from Word / Pages / Notes / local HTML)
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const localPath = fileURLToPath(trimmed);
      if (!fs.existsSync(localPath)) return null;
      const stat = fs.statSync(localPath);
      if (!stat.isFile() || stat.size > 10 * 1024 * 1024) return null;
      const ext = path.extname(localPath).toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'image/png';
      const data = await fs.promises.readFile(localPath);
      return `data:${mime};base64,${data.toString('base64')}`;
    } catch (_) {
      return null;
    }
  }

  // Remote http(s) image: fetch with strict timeout & size limit
  if (/^https?:\/\//i.test(trimmed) && typeof fetch === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(trimmed, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
        }
      });
      if (!res.ok) return null;
      const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0 || buf.length > 6 * 1024 * 1024) return null;
      return `data:${contentType};base64,${buf.toString('base64')}`;
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

async function inlineExternalImages(sanitizedHtml) {
  const imgTagRe = /<img\b[^>]*\bsrc="([^"]+)"[^>]*\/?>/gi;
  const matches = [...sanitizedHtml.matchAll(imgTagRe)];
  if (matches.length === 0) return sanitizedHtml;

  const uniqueSrcs = [...new Set(matches.map((m) => m[1]))].slice(0, 20);
  const resolvedMap = new Map();

  await Promise.all(
    uniqueSrcs.map(async (rawSrc) => {
      const decoded = rawSrc.replace(/&amp;/g, '&');
      const dataUrl = await resolveImageToDataUrl(decoded);
      resolvedMap.set(rawSrc, dataUrl);
    })
  );

  return sanitizedHtml.replace(imgTagRe, (fullTag, rawSrc) => {
    const dataUrl = resolvedMap.get(rawSrc);
    if (dataUrl) {
      return fullTag.replace(`src="${rawSrc}"`, `src="${dataUrl}"`);
    }
    return '<span class="img-missing">[外链图片受防盗链限制未能加载]</span>';
  });
}

async function renderHtmlToPdfFile(html, filePath, pdfStyle) {
  const { BrowserWindow } = require('electron');
  const outputDir = path.dirname(filePath);
  const tmpDir = path.join(outputDir, '.tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  const tempHtmlPath = path.join(
    tmpDir,
    `render_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.html`
  );
  await fs.promises.writeFile(tempHtmlPath, html, 'utf8');

  const win = new BrowserWindow({
    show: false,
    width: pdfStyle === 'mobile' ? 520 : 820,
    height: 900,
    webPreferences: {
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  try {
    await win.loadFile(tempHtmlPath);
    const pdfBuffer = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: false,
      pageSize: pdfStyle === 'mobile' ? { width: 5.2, height: 8.4 } : 'A4',
      margins: pdfStyle === 'mobile'
        ? { top: 0.32, bottom: 0.44, left: 0.3, right: 0.3 }
        : { top: 0.55, bottom: 0.62, left: 0.55, right: 0.55 },
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate:
        '<div style="width:100%;text-align:center;font-size:9px;color:#94a3b8;font-family:-apple-system,BlinkMacSystemFont,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;">第 <span class="pageNumber"></span> / <span class="totalPages"></span> 页 · Paste2File</div>'
    });
    await fs.promises.writeFile(filePath, pdfBuffer);
    return fs.promises.stat(filePath);
  } finally {
    if (!win.isDestroyed()) {
      win.destroy();
    }
    try {
      if (fs.existsSync(tempHtmlPath)) fs.unlinkSync(tempHtmlPath);
    } catch (_) {
      // Ignore temp cleanup errors
    }
  }
}

async function generateTxtFile(text, outputDir, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const { title, fileName } = buildSmartFilename(text, 'txt', now);
  const filePath = ensureUniquePath(outputDir, fileName);
  const content = formatTxtContent(text);
  await fs.promises.writeFile(filePath, content, 'utf8');
  const stat = await fs.promises.stat(filePath);
  return {
    title,
    fileName: path.basename(filePath),
    filePath,
    format: 'txt',
    sizeBytes: stat.size
  };
}

async function generatePdfFile(text, outputDir, options = {}, now = new Date()) {
  fs.mkdirSync(outputDir, { recursive: true });
  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const detectDialogue = options.detectDialogue !== false;
  const preserveRichFormat = options.preserveRichFormat !== false;
  const rawHtml = options.html || '';
  const imageDataUrls = Array.isArray(options.images) ? options.images.filter(Boolean) : [];

  // Case 1: Pure image(s) without text/HTML
  if (!String(text || '').trim() && !String(rawHtml || '').trim() && imageDataUrls.length > 0) {
    const { title, fileName } = buildSmartFilename('', 'pdf', now, '图片文档');
    const filePath = ensureUniquePath(outputDir, fileName);
    const html = renderImagesPdfHtml(imageDataUrls, { title, pdfStyle, createdAt: now });
    const stat = await renderHtmlToPdfFile(html, filePath, pdfStyle);
    return {
      title,
      fileName: path.basename(filePath),
      filePath,
      format: 'pdf',
      pdfStyle,
      mode: 'image',
      sizeBytes: stat.size
    };
  }

  // Case 2: Rich HTML with tables/images/structured formatting
  if (preserveRichFormat && shouldUseRichHtml(rawHtml, text)) {
    let cleanHtml = sanitizeRichHtml(rawHtml);
    if (cleanHtml) {
      cleanHtml = await inlineExternalImages(cleanHtml);
      if (imageDataUrls.length > 0 && !/<img[\s>]/i.test(cleanHtml)) {
        cleanHtml += imageDataUrls.map((src) => `<figure><img src="${src}" alt="附带图片" /></figure>`).join('');
      }
      const plainForTitle = String(text || '').trim() || stripHtmlTags(cleanHtml);
      const { title, fileName } = buildSmartFilename(plainForTitle, 'pdf', now, '图文表格文档');
      const filePath = ensureUniquePath(outputDir, fileName);
      const html = renderRichPdfHtml(cleanHtml, {
        title,
        plainText: plainForTitle,
        pdfStyle,
        createdAt: now
      });
      const stat = await renderHtmlToPdfFile(html, filePath, pdfStyle);
      return {
        title,
        fileName: path.basename(filePath),
        filePath,
        format: 'pdf',
        pdfStyle,
        mode: 'rich-html',
        sizeBytes: stat.size
      };
    }
  }

  // Case 3: Plain text / Markdown (including Markdown tables & TSV tables) + optional attached images
  const { title, fileName } = buildSmartFilename(text, 'pdf', now);
  const filePath = ensureUniquePath(outputDir, fileName);
  let html = renderPdfHtml(text, {
    title,
    pdfStyle,
    detectDialogue,
    createdAt: now
  });
  if (imageDataUrls.length > 0) {
    const extraImgs = imageDataUrls.map((src) => `<figure><img src="${src}" alt="附带图片" /></figure>`).join('\n');
    html = html.replace('</div>\n</body>', `${extraImgs}\n</div>\n</body>`);
  }
  const stat = await renderHtmlToPdfFile(html, filePath, pdfStyle);
  return {
    title,
    fileName: path.basename(filePath),
    filePath,
    format: 'pdf',
    pdfStyle,
    mode: 'markdown',
    sizeBytes: stat.size
  };
}

async function generateFileFromContent(payload, outputDir, settings, now = new Date()) {
  const input = typeof payload === 'string' ? { text: payload } : (payload || {});
  const text = String(input.text || '');
  const html = String(input.html || '');
  const images = Array.isArray(input.images) ? input.images : [];
  const format = settings.format === 'txt' ? 'txt' : 'pdf';

  if (format === 'txt') {
    const txtSource = text.trim() || stripHtmlTags(html).trim();
    return generateTxtFile(txtSource, outputDir, now);
  }
  return generatePdfFile(
    text,
    outputDir,
    {
      html,
      images,
      pdfStyle: settings.pdfStyle,
      detectDialogue: settings.detectDialogue,
      preserveRichFormat: settings.preserveRichFormat
    },
    now
  );
}

// Backwards-compatible alias
async function generateFileFromText(text, outputDir, settings, now = new Date()) {
  return generateFileFromContent({ text }, outputDir, settings, now);
}

module.exports = {
  generateTxtFile,
  generatePdfFile,
  generateFileFromContent,
  generateFileFromText,
  inlineExternalImages,
  cleanupOldFiles
};
