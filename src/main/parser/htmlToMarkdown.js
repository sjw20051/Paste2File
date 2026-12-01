/**
 * 模块名称：富文本 HTML 转标准 Markdown 反向清洗引擎
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：将剪贴板或网页复制的富文本 HTML（含表格、标题、列表、引用、代码块与图片）
 *           纯本地无损清洗为标准 GFM Markdown 文档，便于笔记软件收录与二次加工。
 */

const { APP_SHORT_NAME } = require('../config');
const { stripHtmlTags, sanitizeRichHtml, shouldUseRichHtml } = require('./htmlSanitizer');
const { extractTitle, formatDateTime } = require('./filename');

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function cleanInlineHtml(html) {
  let out = String(html || '');
  out = out.replace(/<br\s*\/?>/gi, '  \n');
  out = out.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => `\`${decodeEntities(stripHtmlTags(inner)).trim()}\``);
  out = out.replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_, inner) => `**${cleanInlineHtml(inner).trim()}**`);
  out = out.replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_, inner) => `*${cleanInlineHtml(inner).trim()}*`);
  out = out.replace(/<(?:del|s)[^>]*>([\s\S]*?)<\/(?:del|s)>/gi, (_, inner) => `~~${cleanInlineHtml(inner).trim()}~~`);
  out = out.replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, (_, inner) => `==${cleanInlineHtml(inner).trim()}==`);
  out = out.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner) => `^${cleanInlineHtml(inner).trim()}^`);
  out = out.replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner) => `~${cleanInlineHtml(inner).trim()}~`);
  out = out.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
    const label = cleanInlineHtml(inner).trim() || href;
    return `[${label}](${href})`;
  });
  out = out.replace(/<img[^>]*>/gi, (tag) => {
    const altMatch = tag.match(/alt="([^"]*)"/i);
    const srcMatch = tag.match(/src="([^"]*)"/i);
    const alt = altMatch ? decodeEntities(altMatch[1]) : '图片';
    const src = srcMatch ? srcMatch[1] : '';
    if (!src) return '';
    return src.startsWith('data:image/') ? `![${alt}](内嵌图片)` : `![${alt}](${src})`;
  });
  out = out.replace(/<[^>]+>/g, '');
  return decodeEntities(out).replace(/[ \t]+\n/g, '\n').trim();
}

function convertHtmlTableToMarkdown(tableHtml) {
  const rows = [];
  const trMatches = tableHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trMatches) {
    const cells = [];
    const cellRe = /<(th|td)([^>]*)>([\s\S]*?)<\/\1>/gi;
    let m = cellRe.exec(tr);
    while (m) {
      const attrs = m[2] || '';
      const spanMatch = attrs.match(/colspan="(\d+)"/i);
      const span = spanMatch ? Math.min(12, Math.max(1, parseInt(spanMatch[1], 10))) : 1;
      const cellText = cleanInlineHtml(m[3]).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
      cells.push(cellText);
      for (let k = 1; k < span; k += 1) cells.push('');
      m = cellRe.exec(tr);
    }
    if (cells.length > 0) rows.push(cells);
  }
  if (rows.length === 0) return '';

  const colCount = Math.max(...rows.map((r) => r.length));
  const padRow = (row) => Array.from({ length: colCount }, (_, i) => row[i] || '');
  const header = padRow(rows[0]);
  const sep = Array.from({ length: colCount }, () => '---');
  const body = rows.slice(1).map(padRow);

  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`)
  ];
  return `\n\n${lines.join('\n')}\n\n`;
}

/**
 * 将任意富文本 HTML 清洗为标准 GFM Markdown
 */
function htmlToMarkdown(rawHtml) {
  const sanitized = sanitizeRichHtml(rawHtml);
  if (!sanitized) return '';

  let md = sanitized;

  // 1. 优先替换预格式化代码块与表格
  md = md.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
    const code = decodeEntities(stripHtmlTags(inner)).replace(/^\n+|\n+$/g, '');
    return `\n\n\`\`\`\n${code}\n\`\`\`\n\n`;
  });

  md = md.replace(/<div class="table-wrap"><table[\s\S]*?<\/table><\/div>|<table[\s\S]*?<\/table>/gi, (tbl) => {
    return convertHtmlTableToMarkdown(tbl);
  });

  // 2. 标题 H1-H6
  md = md.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lv, inner) => {
    const text = cleanInlineHtml(inner).replace(/\n+/g, ' ').trim();
    return text ? `\n\n${'#'.repeat(Number(lv))} ${text}\n\n` : '';
  });

  // 3. 引用块
  md = md.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    const lines = cleanInlineHtml(inner).split('\n').map((l) => `> ${l.trim()}`);
    return `\n\n${lines.join('\n')}\n\n`;
  });

  // 4. 有序 / 无序列表
  md = md.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, inner) => {
    const items = [];
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let m = liRe.exec(inner);
    while (m) {
      items.push(`- ${cleanInlineHtml(m[1]).replace(/\n+/g, ' ')}`);
      m = liRe.exec(inner);
    }
    return items.length ? `\n\n${items.join('\n')}\n\n` : '';
  });

  md = md.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner) => {
    const items = [];
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let idx = 1;
    let m = liRe.exec(inner);
    while (m) {
      items.push(`${idx}. ${cleanInlineHtml(m[1]).replace(/\n+/g, ' ')}`);
      idx += 1;
      m = liRe.exec(inner);
    }
    return items.length ? `\n\n${items.join('\n')}\n\n` : '';
  });

  md = md.replace(/<hr[^>]*\/?>/gi, '\n\n---\n\n');
  md = md.replace(/<\/(p|div|section|article|figure)>/gi, '\n\n');

  md = cleanInlineHtml(md);
  return md.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 构建完整可导出的 Markdown 文档文本（含元信息头、清洗正文与图片图注清单）
 */
function buildMarkdownDocument(payload = {}, options = {}) {
  const text = String(payload.text || '').replace(/\r\n?/g, '\n').trim();
  const html = String(payload.html || '');
  const images = Array.isArray(payload.images) ? payload.images : [];
  const now = options.createdAt instanceof Date ? options.createdAt : new Date();
  const { full: formattedTime } = formatDateTime(now);

  let body = text;
  let mode = 'markdown';
  if (options.preserveRichFormat !== false && shouldUseRichHtml(html, text)) {
    const converted = htmlToMarkdown(html);
    if (converted) {
      body = converted;
      mode = 'rich-html';
    }
  } else if (!body && html) {
    body = htmlToMarkdown(html);
  }

  const ov = options.docOverrides && typeof options.docOverrides === 'object' ? options.docOverrides : {};
  const showMeta = typeof ov.showMeta === 'boolean' ? ov.showMeta : Boolean(options.showDocMeta);
  const title = options.title || extractTitle(body || text, images.length ? '图片文档' : '长文文档');
  const sections = [];
  if (!/^#\s+/.test(body)) {
    sections.push(`# ${title}`);
    if (showMeta) {
      sections.push(`> 生成时间：${formattedTime} · 导出工具：${APP_SHORT_NAME}`);
    }
  }
  if (body) sections.push(body);

  if (images.length > 0) {
    const imgLines = images.map((item, idx) => {
      const caption = typeof item === 'object' && item?.caption
        ? item.caption.trim()
        : `附带图片 ${idx + 1}`;
      return `> [图片 ${idx + 1}] ${caption}`;
    });
    sections.push(`## 附带图片说明\n\n${imgLines.join('\n')}`);
  }

  return {
    title,
    mode,
    content: `${sections.join('\n\n')}\n`
  };
}

module.exports = {
  htmlToMarkdown,
  buildMarkdownDocument
};
