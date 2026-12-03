const { buildConfiguredFilename, formatTxtContent, extractDisplayTitle } = require('../core/filename');
const { redactPayload } = require('../core/redactor');
const { buildMarkdownDocument } = require('../core/htmlToMarkdown');
const { buildDocxBuffer } = require('../core/docxBuilder');
const { extractDocxToMarkdown } = require('../core/docxReader');
const { decodeUtf8 } = require('../core/bytes');
const { renderToPngFile, renderToPdfFile } = require('./canvasExporter');

function ensureExportDir() {
  const fs = wx.getFileSystemManager();
  const dir = `${wx.env.USER_DATA_PATH}/miaotie_exports`;
  try {
    fs.accessSync(dir);
  } catch {
    fs.mkdirSync(dir, true);
  }
  return dir;
}

function uint8ToArrayBuffer(u8) {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

function fileToDataUri(filePath) {
  const fs = wx.getFileSystemManager();
  const lower = String(filePath || '').toLowerCase();
  const mime = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.gif')
      ? 'image/gif'
      : lower.endsWith('.bmp')
        ? 'image/bmp'
        : 'image/jpeg';
  const b64 = fs.readFileSync(filePath, 'base64');
  return `data:${mime};base64,${b64}`;
}

async function exportDocument({ text = '', images = [], customFileName = '' }, settings, canvas) {
  const cleanText = String(text || '').trim();
  const imgList = Array.isArray(images) ? images.filter(Boolean) : [];
  if (!cleanText && imgList.length === 0) {
    throw new Error('请先粘贴或输入内容');
  }

  const format = settings.format || 'pdf';
  if (format === 'txt' && !cleanText && imgList.length > 0) {
    throw new Error('TXT 纯文本不支持纯图片，请切换为 PDF、Word 或长图');
  }

  const redacted = redactPayload({ text: cleanText, html: '', images: imgList }, settings);
  const safeText = redacted.payload.text;
  const now = new Date();
  const { title, fileName } = buildConfiguredFilename(
    safeText,
    format,
    { ...settings, customFileName },
    now,
    imgList.length ? '图片文档' : '长文文档'
  );
  const displayTitle = extractDisplayTitle(safeText, title);
  const dir = ensureExportDir();
  const uniquePrefix = `${Date.now().toString(36)}_`;
  const destPath = `${dir}/${uniquePrefix}${fileName}`;
  const fs = wx.getFileSystemManager();

  let sizeBytes = 0;
  let pageCount = 1;
  let clipped = false;

  if (format === 'txt') {
    const content = formatTxtContent(safeText);
    fs.writeFileSync(destPath, content, 'utf8');
    sizeBytes = fs.statSync(destPath).size || content.length;
  } else if (format === 'md') {
    const mdDoc = buildMarkdownDocument(
      { text: safeText, html: '', images: imgList },
      { ...settings, title: displayTitle, createdAt: now }
    );
    fs.writeFileSync(destPath, mdDoc.content, 'utf8');
    sizeBytes = fs.statSync(destPath).size || mdDoc.content.length;
  } else if (format === 'docx') {
    const docxImages = imgList.map((item) => {
      const src = typeof item === 'string' ? item : item.src;
      const caption = typeof item === 'object' ? (item.caption || '') : '';
      return {
        src: /^data:image\//i.test(src) ? src : fileToDataUri(src),
        caption
      };
    });
    const built = buildDocxBuffer(
      { text: safeText, html: '', images: docxImages },
      { ...settings, title: displayTitle, createdAt: now }
    );
    fs.writeFileSync(destPath, uint8ToArrayBuffer(built.bytes));
    sizeBytes = built.bytes.length;
  } else if (format === 'png') {
    if (!canvas) throw new Error('画布尚未初始化，请稍后重试');
    const res = await renderToPngFile(canvas, { text: safeText, images: imgList, title: displayTitle }, settings, destPath);
    sizeBytes = res.sizeBytes;
    clipped = Boolean(res.clipped);
  } else {
    if (!canvas) throw new Error('画布尚未初始化，请稍后重试');
    const res = await renderToPdfFile(canvas, { text: safeText, images: imgList, title: displayTitle }, settings, destPath);
    sizeBytes = res.sizeBytes;
    pageCount = res.pageCount;
  }

  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: displayTitle,
    fileName,
    filePath: destPath,
    format,
    theme: settings.theme,
    charCount: safeText.replace(/\s/g, '').length,
    sizeBytes,
    pageCount,
    clipped,
    redactHitCount: redacted.hitCount || 0,
    createdAt: now.toISOString(),
    previewText: safeText.replace(/\s+/g, ' ').slice(0, 80) || '[图片文档]',
    sourceText: String(text || '').slice(0, 30000),
    customFileName: String(customFileName || '').slice(0, 64)
  };
}

function previewExportedFile(record) {
  return new Promise((resolve, reject) => {
    if (!record || !record.filePath) {
      reject(new Error('文件不存在'));
      return;
    }
    if (record.format === 'png') {
      wx.previewImage({
        urls: [record.filePath],
        current: record.filePath,
        success: resolve,
        fail: (err) => reject(new Error(err?.errMsg || '图片预览失败'))
      });
      return;
    }
    wx.openDocument({
      filePath: record.filePath,
      fileType: record.format === 'md' ? 'txt' : record.format,
      showMenu: true,
      success: resolve,
      fail: (err) => reject(new Error(err?.errMsg || '文档预览失败'))
    });
  });
}

function shareExportedFile(record) {
  return new Promise((resolve, reject) => {
    if (!record || !record.filePath) {
      reject(new Error('文件不存在'));
      return;
    }
    if (record.format === 'png') {
      if (typeof wx.showShareImageMenu === 'function') {
        wx.showShareImageMenu({
          path: record.filePath,
          success: resolve,
          fail: (err) => {
            if (err && /cancel/i.test(err.errMsg || '')) {
              resolve({ canceled: true });
              return;
            }
            previewExportedFile(record).then(resolve, reject);
          }
        });
      } else {
        previewExportedFile(record).then(resolve, reject);
      }
      return;
    }

    if (typeof wx.shareFileMessage === 'function') {
      wx.shareFileMessage({
        filePath: record.filePath,
        fileName: record.fileName,
        success: resolve,
        fail: (err) => {
          if (err && /cancel/i.test(err.errMsg || '')) {
            resolve({ canceled: true });
            return;
          }
          // 低版本微信或开发者工具不支持直接转发文件时，降级到带右上角转发菜单的文档预览
          previewExportedFile(record).then(resolve, reject);
        }
      });
    } else {
      previewExportedFile(record).then(resolve, reject);
    }
  });
}

function importLocalChatFile(file) {
  const fs = wx.getFileSystemManager();
  const name = String(file.name || '');
  const lower = name.toLowerCase();
  if (lower.endsWith('.docx')) {
    const ab = fs.readFileSync(file.path);
    const md = extractDocxToMarkdown(new Uint8Array(ab));
    return { text: md, sourceName: name };
  }
  const raw = fs.readFileSync(file.path);
  const text = typeof raw === 'string' ? raw : decodeUtf8(new Uint8Array(raw));
  return { text: text.replace(/^\uFEFF/, ''), sourceName: name };
}

module.exports = {
  exportDocument,
  previewExportedFile,
  shareExportedFile,
  importLocalChatFile
};
