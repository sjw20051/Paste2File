/**
 * 模块名称：富文本 HTML 白名单安全净化与结构保留器
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：识别剪贴板或网页文档中的表格、合并单元格及图文结构，清除脚本、事件回调与冗余样式，
 *           保留安全的语义标签与单元格对齐属性。
 */

const { escapeHtml } = require('./filename');
const { detectDialogueTurns } = require('./dialogue');

const ALLOWED_TAGS = new Set([
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'img', 'figure', 'figcaption', 'nav',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'div', 'section', 'article', 'span', 'br', 'hr',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'sup', 'sub', 'small',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'blockquote', 'pre', 'code', 'a'
]);

/**
 * 成稿可视化精修模式允许保留的受控内部排版类名白名单
 */
const SAFE_EDITOR_CLASSES = new Set([
  'doc-body', 'rich-body', 'dialogue-list', 'turn-card', 'role-user', 'role-ai', 'role-third', 'role-note',
  'turn-header', 'speaker-badge', 'turn-time', 'turn-body',
  'doc-toc', 'doc-toc-title', 'doc-toc-list', 'toc-lv-1', 'toc-lv-2', 'toc-lv-3', 'toc-lv-4',
  'table-wrap', 'code-wrap', 'code-lang', 'divider',
  'md-h1', 'md-h2', 'md-h3', 'md-h4',
  'task-list', 'task-item', 'task-done', 'task-box', 'checked', 'task-text',
  'math-block', 'math-inline', 'math-frac', 'math-num', 'math-den', 'math-sqrt', 'math-radicand', 'math-text',
  'math-arrow', 'math-arrow-cond', 'math-arrow-shaft',
  'fn-ref', 'footnotes', 'footnotes-title', 'img-missing'
]);

const VOID_TAGS = new Set(['br', 'hr', 'img', 'col']);
const SAFE_IMG_SRC_RE = /^(?:data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml);base64,|https?:\/\/|file:\/\/)/i;
const ATTR_RE = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function stripHtmlTags(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head|noscript|iframe|object|embed)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function shouldUseRichHtml(html, plainText) {
  const source = String(html || '').trim();
  if (!source) return false;

  if (/<table[\s>]/i.test(source) || /<img[\s>]/i.test(source)) {
    return true;
  }

  const normalizedPlain = String(plainText || '').replace(/\r\n?/g, '\n').trim();
  if (normalizedPlain && detectDialogueTurns(normalizedPlain)) {
    return false;
  }

  // 纯文本已自带 Markdown 语法时优先走本地 Markdown 排版，避免带入网页外层杂乱 span
  if (/(?:^|\n)#{1,4}\s+|```|\n\|.+\|\n\|[\s:|-]+\|/.test(normalizedPlain)) {
    return false;
  }

  const hasBlockStructure = /<(?:h[1-6]|ul|ol|blockquote|pre)[\s>]/i.test(source);
  const hasStyledBlocks = /<(?:strong|b|em|mark|code)[\s>]/i.test(source) && /<(?:p|div|li)[\s>]/i.test(source);
  return hasBlockStructure || hasStyledBlocks;
}

function extractTextAlign(name, value) {
  if (name === 'align' && /^(?:left|center|right)$/i.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  if (name === 'style') {
    const match = value.match(/text-align\s*:\s*(left|center|right)/i);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

function filterAttributes(tagName, rawAttrs, preserveEditorClasses = false) {
  if (!rawAttrs || !rawAttrs.trim()) return '';
  const kept = [];
  let textAlign = null;
  let safeClasses = [];

  for (const match of rawAttrs.matchAll(ATTR_RE)) {
    const name = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    if (name.startsWith('on') || name === 'contenteditable' || name === 'spellcheck') continue;

    if (preserveEditorClasses && name === 'class') {
      safeClasses = val
        .split(/\s+/)
        .map((c) => c.trim())
        .filter((c) => SAFE_EDITOR_CLASSES.has(c));
      continue;
    }

    if (preserveEditorClasses && name === 'id' && /^(?:sec|fn|fnref)-[a-zA-Z0-9_-]{1,24}$/.test(val.trim())) {
      kept.push(`id="${escapeHtml(val.trim())}"`);
      continue;
    }

    if ((tagName === 'td' || tagName === 'th') && (name === 'colspan' || name === 'rowspan')) {
      const span = parseInt(val, 10);
      if (Number.isFinite(span) && span >= 1 && span <= 50) {
        kept.push(`${name}="${span}"`);
      }
      continue;
    }

    if (tagName === 'img' && name === 'src') {
      const src = val.trim();
      if (SAFE_IMG_SRC_RE.test(src)) kept.push(`src="${escapeHtml(src)}"`);
      continue;
    }

    if (tagName === 'img' && name === 'alt') {
      kept.push(`alt="${escapeHtml(val.slice(0, 120))}"`);
      continue;
    }

    if (tagName === 'a' && name === 'href') {
      const href = val.trim();
      if (/^https?:\/\//i.test(href) || (preserveEditorClasses && /^#(?:sec|fn|fnref)-[a-zA-Z0-9_-]{1,24}$/.test(href))) {
        kept.push(`href="${escapeHtml(href)}"`);
      }
      continue;
    }

    const align = extractTextAlign(name, val);
    if (align) textAlign = align;
  }

  if (safeClasses.length) kept.unshift(`class="${safeClasses.join(' ')}"`);
  if (textAlign) kept.push(`style="text-align:${textAlign}"`);
  return kept.length ? ` ${kept.join(' ')}` : '';
}

function sanitizeRichHtml(rawHtml) {
  let html = String(rawHtml || '');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) html = bodyMatch[1];

  html = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|form|input|button|select|textarea|noscript|head|title|meta|link|svg)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(meta|link|base|input|source|track)[^>]*\/?>/gi, '');

  html = html.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return `</${tag}>`;

    const attrs = filterAttributes(tag, rawAttrs, false);
    if (tag === 'img' && !attrs.includes('src=')) return '';
    return VOID_TAGS.has(tag) ? `<${tag}${attrs} />` : `<${tag}${attrs}>`;
  });

  return html
    .replace(/<table([^>]*)>/gi, '<div class="table-wrap"><table$1>')
    .replace(/<\/table>/gi, '</table></div>')
    .trim();
}

/**
 * 对用户在右侧可视化成稿区直接修改后的 HTML 执行严格白名单净化，
 * 保留安全排版类名（对话卡片、表格、公式、任务清单、脚注、高亮），清除所有脚本与编辑态属性。
 */
function sanitizeEditedDocumentHtml(rawHtml) {
  let html = String(rawHtml || '');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) html = bodyMatch[1];

  // 将浏览器 contenteditable 产生的高亮 span 统一规范为 <mark>
  html = html
    .replace(/<span[^>]*style="[^"]*background-color\s*:\s*(?:rgb\(\s*254,\s*240,\s*138\s*\)|#fef08a|yellow)[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '<mark>$1</mark>')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|form|input|button|select|textarea|noscript|head|title|meta|link|svg)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(meta|link|base|input|source|track)[^>]*\/?>/gi, '');

  html = html.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return `</${tag}>`;

    const attrs = filterAttributes(tag, rawAttrs, true);
    if (tag === 'img' && !attrs.includes('src=')) return '';
    return VOID_TAGS.has(tag) ? `<${tag}${attrs} />` : `<${tag}${attrs}>`;
  });

  return html.trim();
}

module.exports = {
  stripHtmlTags,
  shouldUseRichHtml,
  sanitizeRichHtml,
  sanitizeEditedDocumentHtml
};
