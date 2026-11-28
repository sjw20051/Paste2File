const fs = require('fs');
const path = require('path');
const { formatDateTime, escapeHtml, extractTitle } = require('../parser/filename');
const { detectDialogueTurns, resolveSpeakerRole } = require('../parser/dialogue');
const { renderMarkdownBlocks } = require('../parser/markdown');
const { stripHtmlTags } = require('../parser/htmlSanitizer');

const PRINT_CSS = fs.readFileSync(path.join(__dirname, 'print.css'), 'utf8');

const STYLE_TOKENS = {
  mobile: {
    '--body-size': '13.5px',
    '--body-leading': '1.76',
    '--title-size': '18px',
    '--h1-size': '16px',
    '--h2-size': '15px',
    '--code-size': '11.5px',
    '--header-pad': '14px 16px',
    '--card-pad': '11px 13px',
    '--cell-pad': '6px 7px',
    '--img-max-h': '520px'
  },
  a4: {
    '--body-size': '12.5px',
    '--body-leading': '1.7',
    '--title-size': '20px',
    '--h1-size': '17px',
    '--h2-size': '15.5px',
    '--code-size': '11px',
    '--header-pad': '18px 22px',
    '--card-pad': '12px 16px',
    '--cell-pad': '7px 10px',
    '--img-max-h': '700px'
  }
};

function serializeTokenVars(pdfStyle) {
  const vars = STYLE_TOKENS[pdfStyle === 'a4' ? 'a4' : 'mobile'];
  return Object.entries(vars)
    .map(([key, val]) => `${key}: ${val};`)
    .join(' ');
}

function renderImageFigures(imageDataUrls = [], altPrefix = '附带图片') {
  return imageDataUrls
    .filter((src) => typeof src === 'string' && /^data:image\//i.test(src.trim()))
    .map((src, idx) => `<figure><img src="${escapeHtml(src.trim())}" alt="${escapeHtml(altPrefix)} ${idx + 1}" /></figure>`)
    .join('\n');
}

function wrapPrintDocument({ title, badge, formattedTime, metaItems, bodyHtml, pdfStyle }) {
  const rootVars = serializeTokenVars(pdfStyle);
  const metaMarkup = metaItems.map((item) => `<span>${escapeHtml(item)}</span>`).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>:root { ${rootVars} }\n${PRINT_CSS}</style>
</head>
<body>
  <div class="page-shell">
    <header class="doc-header">
      <div class="doc-badge-row">
        <span class="doc-badge">${escapeHtml(badge)}</span>
      </div>
      <h1 class="doc-title">${escapeHtml(title)}</h1>
      <div class="doc-meta">
        <span>生成时间：${escapeHtml(formattedTime)}</span>
        ${metaMarkup}
      </div>
    </header>
    ${bodyHtml}
  </div>
</body>
</html>`;
}

function buildTextDocumentHtml(rawText, options = {}) {
  const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const detectDialogue = options.detectDialogue !== false;
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const title = options.title || extractTitle(normalized);
  const { full: formattedTime } = formatDateTime(createdAt);

  const charCount = normalized.replace(/\s/g, '').length;
  const readMinutes = Math.max(1, Math.round(charCount / 400));
  const turns = detectDialogue ? detectDialogueTurns(normalized) : null;
  const isDialogue = Boolean(turns && turns.length >= 2);

  let bodyHtml;
  if (isDialogue) {
    const paletteMap = new Map();
    const cards = turns.map((turn) => {
      const roleClass = resolveSpeakerRole(turn.speaker, paletteMap);
      const header = turn.speaker
        ? `<div class="turn-header">
            <span class="speaker-badge">${escapeHtml(turn.speaker)}</span>
            ${turn.time ? `<span class="turn-time">${escapeHtml(turn.time)}</span>` : ''}
          </div>`
        : '';
      return `<section class="turn-card ${roleClass}">${header}<div class="turn-body">${renderMarkdownBlocks(turn.body)}</div></section>`;
    });
    bodyHtml = `<div class="dialogue-list">${cards.join('\n')}</div>`;
  } else {
    bodyHtml = `<article class="doc-body">${renderMarkdownBlocks(normalized)}</article>`;
  }

  const extraFigures = renderImageFigures(options.extraImages || []);
  if (extraFigures) {
    bodyHtml += `\n<div class="rich-body">${extraFigures}</div>`;
  }

  return wrapPrintDocument({
    title,
    badge: isDialogue ? '对话记录' : '长文阅读',
    formattedTime,
    metaItems: [`约 ${charCount.toLocaleString('zh-CN')} 字`, `预计阅读 ${readMinutes} 分钟`],
    bodyHtml,
    pdfStyle
  });
}

function buildRichDocumentHtml(sanitizedHtml, options = {}) {
  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const plainFallback = options.plainText || stripHtmlTags(sanitizedHtml);
  const title = options.title || extractTitle(plainFallback, '图文表格文档');
  const { full: formattedTime } = formatDateTime(createdAt);

  const extraFigures = !/<img[\s>]/i.test(sanitizedHtml)
    ? renderImageFigures(options.extraImages || [])
    : '';
  const mergedHtml = extraFigures ? `${sanitizedHtml}\n${extraFigures}` : sanitizedHtml;

  const hasTable = /<table[\s>]/i.test(mergedHtml);
  const hasImg = /<img[\s>]/i.test(mergedHtml);
  const badge = hasTable && hasImg
    ? '图文表格'
    : hasTable
      ? '表格文档'
      : hasImg
        ? '图文内容'
        : '富文本阅读';

  const charCount = String(plainFallback || '').replace(/\s/g, '').length;
  const metaItems = [];
  if (charCount > 0) metaItems.push(`约 ${charCount.toLocaleString('zh-CN')} 字`);
  if (hasTable) metaItems.push('已保留原表格结构');
  if (hasImg) metaItems.push('含内嵌图片');

  return wrapPrintDocument({
    title,
    badge,
    formattedTime,
    metaItems,
    bodyHtml: `<article class="rich-body">${mergedHtml}</article>`,
    pdfStyle
  });
}

function buildImageDocumentHtml(imageDataUrls, options = {}) {
  const pdfStyle = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const title = options.title || '图片文档';
  const { full: formattedTime } = formatDateTime(createdAt);
  const figures = renderImageFigures(imageDataUrls || [], '图片');

  return wrapPrintDocument({
    title,
    badge: '图片转档',
    formattedTime,
    metaItems: [`共 ${(imageDataUrls || []).length} 张图片`],
    bodyHtml: `<article class="rich-body">${figures}</article>`,
    pdfStyle
  });
}

module.exports = {
  buildTextDocumentHtml,
  buildRichDocumentHtml,
  buildImageDocumentHtml
};
