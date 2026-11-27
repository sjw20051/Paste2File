const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

const USER_SPEAKER_RE = /^(?:我|用户|提问者?|问|user|you|me|human|q)$/i;
const KNOWN_AI_SPEAKER_RE = /^(?:ai|assistant|chatgpt|gpt|claude|gemini|deepseek|kimi|qwen|通义千问|豆包|文心一言|元宝|bot|助手|回答|答|a)$/i;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateTime(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  return {
    full: `${yyyy}-${mm}-${dd} ${hh}:${mi}`,
    stamp: `${mm}${dd}_${hh}${mi}`
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeTitleForFilename(raw) {
  if (!raw) return '';
  let s = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^[#>*\-•·\s]+/, '')
    .replace(/^\d+[.)、]\s*/, '')
    .replace(/^`+|`+$/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip speaker prefix if meaningful text follows
  const speakerPrefix = s.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
  if (speakerPrefix && speakerPrefix[2].trim().length >= 3) {
    s = speakerPrefix[2].trim();
  }

  // Remove trailing punctuation / dots (Windows dislikes trailing dots/spaces)
  s = s.replace(/[。，,、；;！!？?.…\s]+$/g, '').replace(/^\.+/, '').trim();

  if (s.length > 22) {
    s = s.slice(0, 22).trim().replace(/[。，,、；;！!？?.…\s]+$/g, '');
  }

  if (!s || WINDOWS_RESERVED_NAMES.has(s.toUpperCase())) {
    return '';
  }
  return s;
}

function extractTitle(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-_=*`~]{3,}$/.test(trimmed)) continue;
    // Skip pure IM timestamp header line like "张三 2026-11-27 14:20" if next lines exist
    if (/^.{1,20}\s+(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+)?\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) {
      continue;
    }
    const cleaned = sanitizeTitleForFilename(trimmed);
    if (cleaned.length >= 2) {
      return cleaned;
    }
  }
  return '长文对话';
}

function buildSmartFilename(text, ext, now = new Date()) {
  const cleanExt = String(ext || 'pdf').replace(/^\./, '').toLowerCase();
  const title = extractTitle(text);
  const { stamp } = formatDateTime(now);
  return {
    title,
    fileName: `${title}_${stamp}.${cleanExt}`
  };
}

function formatTxtContent(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n');
  const crlf = normalized.replace(/\n/g, '\r\n');
  // UTF-8 BOM guarantees Chinese previews never mis-detect GBK in WeChat/Windows
  return `\uFEFF${crlf}`;
}

function matchImHeaderLine(line) {
  // Examples:
  // "张三 2026-11-27 14:20" / "张三 14:20:05" / "[14:20] 张三"
  const m1 = line.match(
    /^([^\s：:]{1,20}(?:\s[^\s：:]{1,12})?)\s+((?:\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?\s+)?\d{1,2}:\d{2}(?::\d{2})?)$/
  );
  if (m1) {
    const speaker = m1[1].trim();
    if (speaker.length <= 20 && !/^[-*#>\d.]+$/.test(speaker)) {
      return { speaker, time: m1[2].trim(), content: '' };
    }
  }
  const m2 = line.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^：:]{1,20})[：:]?\s*(.*)$/);
  if (m2) {
    return { speaker: m2[2].trim(), time: m2[1].trim(), content: m2[3] || '' };
  }
  return null;
}

function matchQaPrefixLine(line) {
  // Examples: "User: ...", "Assistant: ...", "我：...", "Claude：...", "问：...", "答：..."
  const m = line.match(
    /^(我|用户|提问者?|问|回答|答|对方|助手|AI|Assistant|User|You|Human|ChatGPT|GPT|Claude|Gemini|DeepSeek|Kimi|Qwen|通义千问|豆包|文心一言|元宝|Q|A)\s*[：:]\s*(.*)$/i
  );
  if (!m) return null;
  return { speaker: m[1].trim(), time: '', content: m[2] || '' };
}

function detectDialogueTurns(normalizedText) {
  const lines = normalizedText.split('\n');
  const turns = [];
  let current = null;
  let inCodeFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      if (current) current.lines.push(line);
      continue;
    }

    if (!inCodeFence) {
      const imMatch = matchImHeaderLine(trimmed);
      const qaMatch = imMatch ? null : matchQaPrefixLine(trimmed);
      const match = imMatch || qaMatch;
      if (match) {
        if (current) {
          turns.push(current);
        }
        current = {
          speaker: match.speaker,
          time: match.time,
          lines: match.content ? [match.content] : []
        };
        continue;
      }
    }

    if (current) {
      current.lines.push(line);
    } else if (trimmed) {
      // Non-dialogue leading content before first speaker: attach to a preamble block
      current = {
        speaker: '',
        time: '',
        lines: [line]
      };
    }
  }

  if (current) {
    turns.push(current);
  }

  const namedTurns = turns.filter((t) => t.speaker);
  if (namedTurns.length < 2) {
    return null;
  }

  return turns.map((t) => ({
    speaker: t.speaker,
    time: t.time,
    body: t.lines.join('\n').trim()
  })).filter((t) => t.speaker || t.body);
}

function renderInlineMarkdown(escapedLine) {
  // Preserve inline code spans first so ** inside `code` isn't touched
  const codeSpans = [];
  let s = escapedLine.replace(/`([^`]+)`/g, (_, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`;
    codeSpans.push(`<code>${code}</code>`);
    return token;
  });

  // Bold **text**
  s = s.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  // Italic *text* (only when not surrounded by spaces)
  s = s.replace(/(^|[\s(（])\*([^\s*][^*]*?[^\s*]|[^\s*])\*(?=$|[\s.,!?;:)）\u3002\uff0c])/g, '$1<em>$2</em>');

  // Restore inline code
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)]);
  return s;
}

function renderMarkdownBlocks(rawText) {
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  const htmlParts = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+-]*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] ? escapeHtml(fenceMatch[1]) : '';
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      const langTag = lang ? `<div class="code-lang">${lang}</div>` : '';
      htmlParts.push(
        `<div class="code-wrap">${langTag}<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
      );
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      htmlParts.push('<hr class="divider" />');
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(headingMatch[1].length + 1, 5); // h2..h5 inside body
      htmlParts.push(`<h${level} class="md-h${headingMatch[1].length}">${renderInlineMarkdown(escapeHtml(headingMatch[2]))}</h${level}>`);
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const quoteHtml = quoteLines.map((ql) => renderInlineMarkdown(escapeHtml(ql))).join('<br />');
      htmlParts.push(`<blockquote>${quoteHtml}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const content = lines[i].trim().replace(/^[-*•]\s+/, '');
        items.push(`<li>${renderInlineMarkdown(escapeHtml(content))}</li>`);
        i += 1;
      }
      htmlParts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+[.)、]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+[.)、]\s+/.test(lines[i].trim())) {
        const content = lines[i].trim().replace(/^\d+[.)、]\s+/, '');
        items.push(`<li>${renderInlineMarkdown(escapeHtml(content))}</li>`);
        i += 1;
      }
      htmlParts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Normal paragraph (group consecutive non-special lines)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^```/.test(curTrim) ||
        /^(?:---+|\*\*\*+|___+)$/.test(curTrim) ||
        /^#{1,4}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^[-*•]\s+/.test(curTrim) ||
        /^\d+[.)、]\s+/.test(curTrim)
      ) {
        break;
      }
      paraLines.push(renderInlineMarkdown(escapeHtml(cur)));
      i += 1;
    }
    htmlParts.push(`<p>${paraLines.join('<br />')}</p>`);
  }

  return htmlParts.join('\n');
}

function classifySpeakerStyle(speaker, speakerPaletteMap) {
  if (!speaker) return 'role-note';
  if (USER_SPEAKER_RE.test(speaker)) return 'role-user';
  if (KNOWN_AI_SPEAKER_RE.test(speaker)) return 'role-ai';

  if (!speakerPaletteMap.has(speaker)) {
    const idx = speakerPaletteMap.size % 3;
    speakerPaletteMap.set(speaker, idx === 0 ? 'role-user' : idx === 1 ? 'role-ai' : 'role-third');
  }
  return speakerPaletteMap.get(speaker);
}

function renderPdfHtml(rawText, options = {}) {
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

  let bodyHtml = '';
  if (isDialogue) {
    const paletteMap = new Map();
    bodyHtml = `<div class="dialogue-list">${turns.map((turn) => {
      const roleClass = classifySpeakerStyle(turn.speaker, paletteMap);
      const headerHtml = turn.speaker
        ? `<div class="turn-header">
            <span class="speaker-badge">${escapeHtml(turn.speaker)}</span>
            ${turn.time ? `<span class="turn-time">${escapeHtml(turn.time)}</span>` : ''}
          </div>`
        : '';
      const contentHtml = renderMarkdownBlocks(turn.body || '');
      return `<section class="turn-card ${roleClass}">${headerHtml}<div class="turn-body">${contentHtml}</div></section>`;
    }).join('\n')}</div>`;
  } else {
    bodyHtml = `<article class="doc-body">${renderMarkdownBlocks(normalized)}</article>`;
  }

  const isMobile = pdfStyle === 'mobile';
  const baseFontSize = isMobile ? '13.5px' : '12.5px';
  const titleFontSize = isMobile ? '18px' : '20px';
  const lineHeight = isMobile ? '1.78' : '1.72';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #1f2937;
      font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: ${baseFontSize};
      line-height: ${lineHeight};
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .page-shell {
      width: 100%;
    }
    .doc-header {
      background: linear-gradient(135deg, #f3fbf7 0%, #f8fafc 100%);
      border: 1px solid #d9efe3;
      border-radius: 12px;
      padding: ${isMobile ? '14px 16px' : '18px 22px'};
      margin-bottom: 18px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .doc-badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .doc-badge {
      display: inline-block;
      font-size: 10.5px;
      font-weight: 600;
      color: #067a3c;
      background: #dcfce7;
      padding: 2px 8px;
      border-radius: 999px;
      letter-spacing: 0.2px;
    }
    .doc-title {
      margin: 0 0 8px 0;
      font-size: ${titleFontSize};
      line-height: 1.38;
      font-weight: 700;
      color: #111827;
    }
    .doc-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 11px;
      color: #64748b;
    }
    .doc-body p, .turn-body p {
      margin: 0 0 10px 0;
    }
    .doc-body p:last-child, .turn-body p:last-child {
      margin-bottom: 0;
    }
    .md-h1 {
      font-size: ${isMobile ? '16px' : '17px'};
      font-weight: 700;
      color: #0f172a;
      margin: 16px 0 8px 0;
      padding-bottom: 4px;
      border-bottom: 1px solid #e5e7eb;
      page-break-after: avoid;
      break-after: avoid;
    }
    .md-h2 {
      font-size: ${isMobile ? '15px' : '15.5px'};
      font-weight: 700;
      color: #1e293b;
      margin: 14px 0 6px 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    .md-h3, .md-h4 {
      font-size: ${baseFontSize};
      font-weight: 700;
      color: #334155;
      margin: 12px 0 5px 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    ul, ol {
      margin: 6px 0 12px 0;
      padding-left: 20px;
    }
    li {
      margin-bottom: 4px;
    }
    blockquote {
      margin: 10px 0;
      padding: 8px 12px;
      background: #f8fafc;
      border-left: 3px solid #07c160;
      color: #475569;
      border-radius: 0 8px 8px 0;
    }
    code {
      font-family: "SF Mono", "Menlo", "Consolas", "Courier New", monospace;
      font-size: 0.9em;
      background: #f1f5f9;
      color: #0f172a;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .code-wrap {
      margin: 10px 0 12px 0;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      overflow: hidden;
      background: #f8fafc;
    }
    .code-lang {
      font-size: 10px;
      font-weight: 600;
      color: #64748b;
      background: #eef2f6;
      padding: 3px 10px;
      border-bottom: 1px solid #e2e8f0;
      text-transform: uppercase;
    }
    pre {
      margin: 0;
      padding: 10px 12px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: ${isMobile ? '11.5px' : '11px'};
      line-height: 1.55;
    }
    pre code {
      background: transparent;
      padding: 0;
      border-radius: 0;
    }
    .divider {
      border: none;
      border-top: 1px solid #e5e7eb;
      margin: 14px 0;
    }
    .dialogue-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .turn-card {
      border-radius: 10px;
      padding: ${isMobile ? '11px 13px' : '12px 16px'};
      border: 1px solid #e5e7eb;
      background: #ffffff;
    }
    .turn-card.role-user {
      background: #f4fcf7;
      border-color: #c8edd8;
      border-left: 3.5px solid #07c160;
    }
    .turn-card.role-ai {
      background: #f8fafc;
      border-color: #e2e8f0;
      border-left: 3.5px solid #3b82f6;
    }
    .turn-card.role-third {
      background: #fffbf5;
      border-color: #f3e2c7;
      border-left: 3.5px solid #f59e0b;
    }
    .turn-card.role-note {
      background: #fafafa;
      border-color: #e5e7eb;
    }
    .turn-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
      page-break-after: avoid;
      break-after: avoid;
    }
    .speaker-badge {
      font-size: 11.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .role-user .speaker-badge {
      color: #067a3c;
    }
    .role-ai .speaker-badge {
      color: #1d4ed8;
    }
    .role-third .speaker-badge {
      color: #b45309;
    }
    .turn-time {
      font-size: 10.5px;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="page-shell">
    <header class="doc-header">
      <div class="doc-badge-row">
        <span class="doc-badge">${isDialogue ? '对话记录' : '长文阅读'}</span>
      </div>
      <h1 class="doc-title">${escapeHtml(title)}</h1>
      <div class="doc-meta">
        <span>生成时间：${escapeHtml(formattedTime)}</span>
        <span>约 ${charCount.toLocaleString('zh-CN')} 字</span>
        <span>预计阅读 ${readMinutes} 分钟</span>
      </div>
    </header>
    ${bodyHtml}
  </div>
</body>
</html>`;
}

module.exports = {
  buildSmartFilename,
  extractTitle,
  sanitizeTitleForFilename,
  formatTxtContent,
  detectDialogueTurns,
  renderMarkdownBlocks,
  renderPdfHtml,
  escapeHtml
};
