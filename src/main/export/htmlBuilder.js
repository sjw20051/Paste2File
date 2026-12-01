/**
 * 模块名称：多主题离线文档 HTML 构建与排版引擎
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：将解析后的长文本、对话轮次、净化富文本及带图注图片组装为自包含样式的离线 HTML 文档，
 *           支持 4 套视觉主题、字号/行距调节、长文自动目录、平铺斜向水印、隐私脱敏同步预览
 *           及五大导出格式（PDF/DOCX/HTML/MD/TXT）所见即所得预览输出。
 */

const fs = require('fs');
const path = require('path');
const {
  APP_SHORT_NAME,
  FONT_SCALE_OPTIONS,
  LINE_HEIGHT_OPTIONS,
  resolveThemePreset
} = require('../config');
const { formatDateTime, escapeHtml, extractDisplayTitle, stripLeadingMatchingHeading } = require('../parser/filename');
const { detectDialogueTurns, resolveSpeakerRole } = require('../parser/dialogue');
const { renderMarkdownBlocks } = require('../parser/markdown');
const {
  stripHtmlTags,
  shouldUseRichHtml,
  sanitizeRichHtml,
  sanitizeEditedDocumentHtml
} = require('../parser/htmlSanitizer');
const { redactPayload } = require('../parser/redactor');
const { buildMarkdownDocument } = require('../parser/htmlToMarkdown');

const PRINT_CSS = fs.readFileSync(path.join(__dirname, 'print.css'), 'utf8');

const BASE_SIZES = {
  mobile: {
    body: 13.5,
    title: 18,
    h1: 16,
    h2: 15,
    code: 11.5,
    headerPad: '14px 16px',
    cardPad: '11px 13px',
    cellPad: '6px 7px',
    imgMaxH: '520px'
  },
  a4: {
    body: 12.5,
    title: 20,
    h1: 17,
    h2: 15.5,
    code: 11,
    headerPad: '18px 22px',
    cardPad: '12px 16px',
    cellPad: '7px 10px',
    imgMaxH: '700px'
  }
};

function serializeTokenVars(options = {}) {
  const styleKey = options.pdfStyle === 'a4' ? 'a4' : 'mobile';
  const base = BASE_SIZES[styleKey];
  const theme = resolveThemePreset(options.theme);
  const scaleObj = FONT_SCALE_OPTIONS.find((item) => item.value === options.fontScale) || FONT_SCALE_OPTIONS[1];
  const leadingObj = LINE_HEIGHT_OPTIONS.find((item) => item.value === options.lineHeight) || LINE_HEIGHT_OPTIONS[1];
  const px = (val) => `${(val * scaleObj.factor).toFixed(2).replace(/\.00$/, '')}px`;

  const headingFont = theme.headingFont || 'inherit';

  const tokens = {
    '--body-size': px(base.body),
    '--body-leading': styleKey === 'a4' ? leadingObj.a4 : leadingObj.mobile,
    '--title-size': px(base.title),
    '--h1-size': px(base.h1),
    '--h2-size': px(base.h2),
    '--code-size': px(base.code),
    '--header-pad': base.headerPad,
    '--card-pad': base.cardPad,
    '--cell-pad': base.cellPad,
    '--img-max-h': base.imgMaxH,
    '--paper-bg': theme.paperBg || '#FFFFFF',
    '--doc-ink': theme.ink || '#18181B',
    '--doc-muted': theme.mutedInk || '#6B7280',
    '--surface-bg': theme.surfaceBg || '#F8F9FA',
    '--rule-color': theme.ruleColor || '#E5E7EB',
    '--accent': theme.accent,
    '--accent-dark': theme.accentDark,
    '--accent-soft': theme.accentSoft,
    '--header-bg': theme.headerBg || theme.paperBg || '#FFFFFF',
    '--header-border': theme.headerBorder || theme.ruleColor || '#E5E7EB',
    '--table-head-bg': theme.tableHeadBg,
    '--table-head-text': theme.tableHeadText,
    '--font-heading': headingFont
  };

  return Object.entries(tokens)
    .map(([key, val]) => `${key}: ${val};`)
    .join(' ');
}

function buildWatermarkLayer(watermarkText) {
  const text = String(watermarkText || '').trim().slice(0, 32);
  if (!text) return '';

  const safeSvgText = escapeHtml(text);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160"><text x="120" y="88" text-anchor="middle" fill="#64748b" font-size="14" font-family="PingFang SC, Microsoft YaHei, sans-serif" transform="rotate(-24 120 80)">${safeSvgText}</text></svg>`;
  const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  return `<div class="watermark-layer" style="background-image:url('${dataUri}')" aria-hidden="true"></div>`;
}

function injectDocumentToc(bodyHtml, enabled) {
  if (!enabled) return { tocHtml: '', bodyHtml };

  const entries = [];
  let seq = 0;
  const annotatedHtml = bodyHtml.replace(
    /<h([1-5])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (full, level, attrs, inner) => {
      const plain = stripHtmlTags(inner).replace(/\s+/g, ' ').trim();
      if (!plain || /class="[^"]*doc-title/.test(attrs)) return full;
      seq += 1;
      const anchorId = `sec-${seq}`;
      const depth = Math.max(1, Math.min(4, Number(level) - 1));
      entries.push({ id: anchorId, depth, text: plain.slice(0, 48) });
      return `<h${level}${attrs} id="${anchorId}">${inner}</h${level}>`;
    }
  );

  if (entries.length < 2) {
    return { tocHtml: '', bodyHtml };
  }

  const items = entries
    .map((entry) => `<li class="toc-lv-${entry.depth}"><a href="#${entry.id}">${escapeHtml(entry.text)}</a></li>`)
    .join('');

  const tocHtml = `<nav class="doc-toc" aria-label="文档目录"><div class="doc-toc-title">内容目录（共 ${entries.length} 节）</div><ol class="doc-toc-list">${items}</ol></nav>`;
  return { tocHtml, bodyHtml: annotatedHtml };
}

/**
 * 渲染附带图片列表（兼容纯 Data URI 字符串与 { src, caption } 带图注对象）
 */
function renderImageFigures(imageItems = [], altPrefix = '附带图片') {
  return imageItems
    .map((item) => {
      if (typeof item === 'string') return { src: item.trim(), caption: '' };
      if (item && typeof item === 'object') {
        return { src: String(item.src || '').trim(), caption: String(item.caption || '').trim() };
      }
      return { src: '', caption: '' };
    })
    .filter((entry) => /^data:image\//i.test(entry.src))
    .map((entry, idx) => {
      const alt = entry.caption || `${altPrefix} ${idx + 1}`;
      const capHtml = entry.caption ? `<figcaption>图 ${idx + 1}：${escapeHtml(entry.caption)}</figcaption>` : '';
      return `<figure><img src="${escapeHtml(entry.src)}" alt="${escapeHtml(alt)}" />${capHtml}</figure>`;
    })
    .join('\n');
}

function resolveEffectiveDocOverrides(options = {}) {
  const ov = options.docOverrides && typeof options.docOverrides === 'object' ? options.docOverrides : {};
  const customTitle = String(ov.customTitle || '').trim().slice(0, 80);
  const subtitle = String(ov.subtitle || '').trim().slice(0, 120);
  const showMeta = typeof ov.showMeta === 'boolean' ? ov.showMeta : Boolean(options.showDocMeta);
  const showFooter = ov.showFooter !== false;
  const customHeader = String(ov.customHeader || '').trim().slice(0, 40);
  const customWatermark = String(ov.customWatermark || '').trim().slice(0, 32);
  return { customTitle, subtitle, showMeta, showFooter, customHeader, customWatermark };
}

function wrapPrintDocument({
  title,
  badge,
  formattedTime,
  metaItems,
  bodyHtml,
  options = {},
  isPreview = false,
  standaloneHtml = false
}) {
  const rootVars = serializeTokenVars(options);
  const theme = resolveThemePreset(options.theme);
  const overrides = resolveEffectiveDocOverrides(options);
  const finalTitle = overrides.customTitle || title;
  const metaMarkup = metaItems.map((item) => `<span>${escapeHtml(item)}</span>`).join('');
  const headerText = overrides.customHeader || String(options.headerText || '').trim();
  // PDF 导出由打印引擎 headerTemplate 原生渲染页眉，不再在首页正文重复输出
  const customHeaderHtml = headerText && !options.isPdfExport
    ? `<div class="doc-custom-header"><span>${escapeHtml(headerText)}</span><span>${escapeHtml(formattedTime)}</span></div>`
    : '';
  const effectiveWatermark = overrides.customWatermark === 'NONE'
    ? ''
    : (overrides.customWatermark || options.watermarkText);
  const watermarkHtml = buildWatermarkLayer(effectiveWatermark);
  const orientLabel = options.pdfOrientation === 'landscape' ? ' · 横向' : '';
  const formatHint = options.format === 'docx'
    ? 'Word (.docx) 预览'
    : options.format === 'png'
      ? `高清长图 PNG（${options.pdfStyle === 'a4' ? 'A4 宽幅' : '移动宽幅'}）`
      : `${options.pdfStyle === 'a4' ? 'A4 版式' : '移动阅读版'}${orientLabel}`;
  const redactBadge = options._redactHitCount > 0
    ? `<span class="redact-pill">已脱敏 ${options._redactHitCount} 处</span>`
    : '';
  const isPngExport = Boolean(options.isPngExport);
  const badgeRowHtml = overrides.showMeta
    ? `<div class="doc-badge-row">
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="doc-badge">${escapeHtml(badge)}</span>
          ${redactBadge}
        </div>
        <span class="doc-theme-label">${escapeHtml(theme.name)} · ${escapeHtml(formatHint)}</span>
      </div>`
    : '';
  const subtitleHtml = overrides.subtitle
    ? `<div class="doc-subtitle" data-editable-subtitle="true">${escapeHtml(overrides.subtitle)}</div>`
    : '';
  const metaRowHtml = overrides.showMeta
    ? `<div class="doc-meta"><span>生成时间：${escapeHtml(formattedTime)}</span>${metaMarkup}</div>`
    : '';
  const footerRight = overrides.showMeta ? `<span>主题：${escapeHtml(theme.name)}</span>` : '';
  const footerStamp = overrides.showFooter && (standaloneHtml || isPreview || isPngExport)
    ? `<footer class="doc-footer-stamp"><span>${escapeHtml(APP_SHORT_NAME)}</span>${footerRight}</footer>`
    : '';
  const bodyClasses = [];
  if (isPreview) bodyClasses.push('is-preview');
  if (isPngExport) {
    bodyClasses.push('is-png-export');
    const marginKey = ['narrow', 'normal', 'wide'].includes(options.pdfMargin) ? options.pdfMargin : 'normal';
    bodyClasses.push(`png-margin-${marginKey}`);
  }
  const bodyClass = bodyClasses.length ? ` class="${bodyClasses.join(' ')}"` : '';
  const cspMeta = isPngExport
    ? '\n  <meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:;" />'
    : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />${cspMeta}
  <title>${escapeHtml(finalTitle)}</title>
  <style>:root { ${rootVars} }\n${PRINT_CSS}</style>
</head>
<body${bodyClass} data-doc-theme="${escapeHtml(theme.id)}">
  ${watermarkHtml}
  <div class="page-shell">
    ${customHeaderHtml}
    <header class="doc-header">
      ${badgeRowHtml}
      <h1 class="doc-title" data-editable-title="true">${escapeHtml(finalTitle)}</h1>
      ${subtitleHtml}
      ${metaRowHtml}
    </header>
    <div class="doc-content-root" data-editable-root="true">${bodyHtml}</div>
    ${footerStamp}
  </div>
</body>
</html>`;
}

function buildTextDocumentHtml(rawText, options = {}) {
  const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
  const detectDialogue = options.detectDialogue !== false;
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const title = options.title || extractDisplayTitle(normalized);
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
    const bodySource = stripLeadingMatchingHeading(normalized, title);
    const renderedBody = `<article class="doc-body">${renderMarkdownBlocks(bodySource)}</article>`;
    const { tocHtml, bodyHtml: withAnchors } = injectDocumentToc(renderedBody, Boolean(options.includeToc));
    bodyHtml = tocHtml ? `${tocHtml}\n${withAnchors}` : withAnchors;
  }

  const extraFigures = renderImageFigures(options.extraImages || []);
  if (extraFigures) {
    bodyHtml += `\n<div class="rich-body">${extraFigures}</div>`;
  }

  const metaItems = [`约 ${charCount.toLocaleString('zh-CN')} 字`, `预计阅读 ${readMinutes} 分钟`];
  if (isDialogue) metaItems.push(`共 ${turns.length} 轮发言`);

  return wrapPrintDocument({
    title,
    badge: isDialogue ? '对话记录' : '长文阅读',
    formattedTime,
    metaItems,
    bodyHtml,
    options,
    isPreview: Boolean(options.isPreview),
    standaloneHtml: Boolean(options.standaloneHtml)
  });
}

function buildRichDocumentHtml(sanitizedHtml, options = {}) {
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const plainFallback = options.plainText || stripHtmlTags(sanitizedHtml);
  const title = options.title || extractDisplayTitle(plainFallback, '图文表格文档');
  const { full: formattedTime } = formatDateTime(createdAt);

  const extraFigures = !/<img[\s>]/i.test(sanitizedHtml)
    ? renderImageFigures(options.extraImages || [])
    : '';
  let mergedHtml = extraFigures ? `${sanitizedHtml}\n${extraFigures}` : sanitizedHtml;
  const leadingH1 = mergedHtml.match(/^\s*<h1[^>]*>([\s\S]*?)<\/h1>\s*/i);
  if (leadingH1) {
    const h1Plain = stripHtmlTags(leadingH1[1]).replace(/\s+/g, ' ').trim();
    if (h1Plain && (h1Plain === title || h1Plain.startsWith(title) || title.startsWith(h1Plain))) {
      mergedHtml = mergedHtml.slice(leadingH1[0].length);
    }
  }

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

  const rawBody = `<article class="rich-body">${mergedHtml}</article>`;
  const { tocHtml, bodyHtml } = injectDocumentToc(rawBody, Boolean(options.includeToc));

  return wrapPrintDocument({
    title,
    badge,
    formattedTime,
    metaItems,
    bodyHtml: tocHtml ? `${tocHtml}\n${bodyHtml}` : bodyHtml,
    options,
    isPreview: Boolean(options.isPreview),
    standaloneHtml: Boolean(options.standaloneHtml)
  });
}

function buildImageDocumentHtml(imageItems, options = {}) {
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const title = options.title || '图片文档';
  const { full: formattedTime } = formatDateTime(createdAt);
  const figures = renderImageFigures(imageItems || [], '图片');

  return wrapPrintDocument({
    title,
    badge: '图片转档',
    formattedTime,
    metaItems: [`共 ${(imageItems || []).length} 张图片`],
    bodyHtml: `<article class="rich-body">${figures}</article>`,
    options,
    isPreview: Boolean(options.isPreview),
    standaloneHtml: Boolean(options.standaloneHtml)
  });
}

/**
 * 将用户在右侧成稿区可视化精修后的安全 HTML 组装为完整离线文档
 */
function buildEditedDocumentHtml(sanitizedBodyHtml, options = {}) {
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const plainFallback = options.plainText || stripHtmlTags(sanitizedBodyHtml);
  const title = options.title || extractDisplayTitle(plainFallback, '精修文档');
  const { full: formattedTime } = formatDateTime(createdAt);
  const charCount = String(plainFallback || '').replace(/\s/g, '').length;
  const readMinutes = Math.max(1, Math.round(charCount / 400));

  return wrapPrintDocument({
    title,
    badge: '精修成稿',
    formattedTime,
    metaItems: [`约 ${charCount.toLocaleString('zh-CN')} 字`, `预计阅读 ${readMinutes} 分钟`],
    bodyHtml: sanitizedBodyHtml,
    options,
    isPreview: Boolean(options.isPreview),
    standaloneHtml: Boolean(options.standaloneHtml)
  });
}

/**
 * 生成工作台右侧实时预览 HTML（自动同步隐私脱敏、精修终稿、单篇定制、六大格式与八套主题）
 */
function buildPreviewHtml(rawPayload = {}, settings = {}) {
  const redacted = redactPayload(rawPayload, settings);
  const payload = redacted.payload;
  const text = String(payload.text || '');
  const rawHtml = String(payload.html || '');
  const editedHtml = String(payload.editedHtml || '').trim();
  const docOverrides = rawPayload.docOverrides && typeof rawPayload.docOverrides === 'object' ? rawPayload.docOverrides : {};
  const images = Array.isArray(payload.images) ? payload.images.filter(Boolean) : [];
  const previewOpts = {
    ...settings,
    isPreview: true,
    createdAt: new Date(),
    docOverrides,
    title: String(docOverrides.customTitle || rawPayload.customFileName || '').trim() || undefined,
    _redactHitCount: redacted.applied ? redacted.hitCount : 0
  };

  if (editedHtml && settings.format !== 'txt' && settings.format !== 'md') {
    const cleanedEdited = sanitizeEditedDocumentHtml(editedHtml);
    if (cleanedEdited) {
      return buildEditedDocumentHtml(cleanedEdited, previewOpts);
    }
  }

  if (!text.trim() && !rawHtml.trim() && images.length === 0) {
    const rootVars = serializeTokenVars(previewOpts);
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8" /><style>:root { ${rootVars} }\n${PRINT_CSS}</style></head><body class="is-preview"><div class="preview-empty"><div class="preview-empty-title">实时排版预览区</div><div class="preview-empty-desc">在左侧输入、粘贴长文/表格，或直接把文档与图片拖入窗口，此处将即时呈现最终成稿效果。</div></div></body></html>`;
  }

  if (settings.format === 'txt') {
    const plain = text.trim() || stripHtmlTags(rawHtml).trim() || '[当前仅包含图片，TXT 格式不支持图片，请切换 PDF / Word / HTML]';
    const rootVars = serializeTokenVars(previewOpts);
    const redactTip = previewOpts._redactHitCount > 0 ? ` · 已脱敏 ${previewOpts._redactHitCount} 处` : '';
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8" /><style>:root { ${rootVars} }\n${PRINT_CSS}</style></head><body class="is-preview"><div class="page-shell"><div class="doc-custom-header"><span>TXT 纯文本输出预览（UTF-8 with BOM${redactTip}）</span><span>约 ${plain.replace(/\s/g, '').length} 字</span></div><pre style="white-space:pre-wrap;font-size:12.5px;line-height:1.7;">${escapeHtml(plain)}</pre></div></body></html>`;
  }

  if (settings.format === 'md') {
    const mdDoc = buildMarkdownDocument(payload, previewOpts);
    const rootVars = serializeTokenVars(previewOpts);
    const redactTip = previewOpts._redactHitCount > 0 ? ` · 已脱敏 ${previewOpts._redactHitCount} 处` : '';
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8" /><style>:root { ${rootVars} }\n${PRINT_CSS}</style></head><body class="is-preview"><div class="page-shell"><div class="doc-custom-header"><span>Markdown (.md) 反向清洗预览${redactTip}</span><span>${escapeHtml(mdDoc.title)}</span></div><pre style="white-space:pre-wrap;font-size:12px;line-height:1.68;">${escapeHtml(mdDoc.content)}</pre></div></body></html>`;
  }

  if (!text.trim() && !rawHtml.trim() && images.length > 0) {
    return buildImageDocumentHtml(images, previewOpts);
  }

  if (settings.preserveRichFormat !== false && shouldUseRichHtml(rawHtml, text)) {
    const cleaned = sanitizeRichHtml(rawHtml);
    if (cleaned) {
      return buildRichDocumentHtml(cleaned, {
        ...previewOpts,
        plainText: text.trim() || stripHtmlTags(cleaned),
        extraImages: images
      });
    }
  }

  return buildTextDocumentHtml(text || stripHtmlTags(rawHtml), {
    ...previewOpts,
    extraImages: images
  });
}

module.exports = {
  buildTextDocumentHtml,
  buildRichDocumentHtml,
  buildImageDocumentHtml,
  buildEditedDocumentHtml,
  buildPreviewHtml,
  buildWatermarkLayer,
  injectDocumentToc
};
