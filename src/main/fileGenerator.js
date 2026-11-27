const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  buildSmartFilename,
  formatTxtContent,
  renderPdfHtml
} = require('./textParser');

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
  const { BrowserWindow } = require('electron');
  fs.mkdirSync(outputDir, { recursive: true });
  const tmpDir = path.join(outputDir, '.tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const detectDialogue = options.detectDialogue !== false;
  const { title, fileName } = buildSmartFilename(text, 'pdf', now);
  const filePath = ensureUniquePath(outputDir, fileName);

  const html = renderPdfHtml(text, {
    title,
    pdfStyle,
    detectDialogue,
    createdAt: now
  });

  const tempHtmlPath = path.join(tmpDir, `render_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.html`);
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
    const stat = await fs.promises.stat(filePath);
    return {
      title,
      fileName: path.basename(filePath),
      filePath,
      format: 'pdf',
      pdfStyle,
      sizeBytes: stat.size
    };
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

async function generateFileFromText(text, outputDir, settings, now = new Date()) {
  const format = settings.format === 'txt' ? 'txt' : 'pdf';
  if (format === 'txt') {
    return generateTxtFile(text, outputDir, now);
  }
  return generatePdfFile(
    text,
    outputDir,
    {
      pdfStyle: settings.pdfStyle,
      detectDialogue: settings.detectDialogue
    },
    now
  );
}

module.exports = {
  generateTxtFile,
  generatePdfFile,
  generateFileFromText,
  cleanupOldFiles
};
