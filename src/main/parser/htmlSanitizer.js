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

  const plain = String(plainText || '').replace(/\r\n?/g, '\n').trim();
  if (plain && detectDialogueTurns(plain)) return false;

  // Prefer the local Markdown parser when plain text already carries raw Markdown syntax,
  // avoiding noisy wrapper spans copied from web editors.
  if (/(?:^|\n)#{1,4}\s+|```|\n\|.+\|\n\|[\s:|-]+\|/.test(plain)) {
    return false;
  }

  const hasBlocks = /<(?:h[1-6]|ul|ol|blockquote|pre)[\s>]/i.test(source);
  const hasStyledBlocks = /<(?:strong|b|em|mark|code)[\s>]/i.test(source) && /<(?:p|div|li)[\s>]/i.test(source);
  return hasBlocks || hasStyledBlocks;
}

function parseAlignAttr(name, value) {
  if (name === 'align' && /^(?:left|center|right)$/i.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  if (name === 'style') {
    const m = value.match(/text-align\s*:\s*(left|center|right)/i);
    if (m) return m[1].toLowerCase();
  }
  return null;
}

function filterAttributes(tag, rawAttrs, keepEditorClasses) {
  if (!rawAttrs || !rawAttrs.trim()) return '';
  const kept = [];
  let textAlign = null;
  let classes = [];

  for (const match of rawAttrs.matchAll(ATTR_RE)) {
    const name = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    if (name.startsWith('on') || name === 'contenteditable' || name === 'spellcheck') continue;

    if (keepEditorClasses && name === 'class') {
      classes = val
        .split(/\s+/)
        .map((c) => c.trim())
        .filter((c) => SAFE_EDITOR_CLASSES.has(c));
      continue;
    }

    if (keepEditorClasses && name === 'id' && /^(?:sec|fn|fnref)-[a-zA-Z0-9_-]{1,24}$/.test(val.trim())) {
      kept.push(`id="${escapeHtml(val.trim())}"`);
      continue;
    }

    if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan')) {
      const span = parseInt(val, 10);
      if (Number.isFinite(span) && span >= 1 && span <= 50) {
        kept.push(`${name}="${span}"`);
      }
      continue;
    }

    if (tag === 'img' && name === 'src') {
      const src = val.trim();
      if (SAFE_IMG_SRC_RE.test(src)) kept.push(`src="${escapeHtml(src)}"`);
      continue;
    }

    if (tag === 'img' && name === 'alt') {
      kept.push(`alt="${escapeHtml(val.slice(0, 120))}"`);
      continue;
    }

    if (tag === 'a' && name === 'href') {
      const href = val.trim();
      if (/^https?:\/\//i.test(href) || (keepEditorClasses && /^#(?:sec|fn|fnref)-[a-zA-Z0-9_-]{1,24}$/.test(href))) {
        kept.push(`href="${escapeHtml(href)}"`);
      }
      continue;
    }

    const align = parseAlignAttr(name, val);
    if (align) textAlign = align;
  }

  if (classes.length) kept.unshift(`class="${classes.join(' ')}"`);
  if (textAlign) kept.push(`style="text-align:${textAlign}"`);
  return kept.length ? ` ${kept.join(' ')}` : '';
}

function cleanMarkup(rawHtml, keepEditorClasses) {
  let html = String(rawHtml || '');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) html = bodyMatch[1];

  if (keepEditorClasses) {
    // Normalize contenteditable `hiliteColor` spans into semantic <mark>
    html = html.replace(
      /<span[^>]*style="[^"]*background-color\s*:\s*(?:rgb\(\s*254,\s*240,\s*138\s*\)|#fef08a|yellow)[^"]*"[^>]*>([\s\S]*?)<\/span>/gi,
      '<mark>$1</mark>'
    );
  }

  html = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|form|input|button|select|textarea|noscript|head|title|meta|link|svg)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(meta|link|base|input|source|track)[^>]*\/?>/gi, '');

  return html.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return `</${tag}>`;

    const attrs = filterAttributes(tag, rawAttrs, keepEditorClasses);
    if (tag === 'img' && !attrs.includes('src=')) return '';
    return VOID_TAGS.has(tag) ? `<${tag}${attrs} />` : `<${tag}${attrs}>`;
  });
}

function sanitizeRichHtml(rawHtml) {
  return cleanMarkup(rawHtml, false)
    .replace(/<table([^>]*)>/gi, '<div class="table-wrap"><table$1>')
    .replace(/<\/table>/gi, '</table></div>')
    .trim();
}

function sanitizeEditedDocumentHtml(rawHtml) {
  return cleanMarkup(rawHtml, true).trim();
}

module.exports = {
  stripHtmlTags,
  shouldUseRichHtml,
  sanitizeRichHtml,
  sanitizeEditedDocumentHtml
};
