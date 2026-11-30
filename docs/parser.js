(function (globalScope) {
  const WINDOWS_RESERVED_NAMES = new Set([
    'CON', 'PRN', 'AUX', 'NUL',
    'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
    'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
  ]);

  const USER_SPEAKER_RE = /^(?:我|用户|提问者?|问|user|you|me|human|q)$/i;
  const KNOWN_AI_SPEAKER_RE = /^(?:ai|assistant|chatgpt|gpt|claude|gemini|deepseek|kimi|qwen|通义千问|豆包|文心一言|元宝|bot|助手|回答|答|a)$/i;
  const FENCE_OPEN_RE = /^`{3,}([^\s`]*)[^`]*$/;
  const FENCE_CLOSE_RE = /^`{3,}\s*$/;

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatDateTime(date) {
    const d = date instanceof Date ? date : new Date();
    const yyyy = d.getFullYear();
    const mm = pad2(d.getMonth() + 1);
    const dd = pad2(d.getDate());
    const hh = pad2(d.getHours());
    const mi = pad2(d.getMinutes());
    return {
      full: `${yyyy}-${mm}-${dd} ${hh}:${mi}`,
      stamp: `${mm}${dd}_${hh}${mi}`
    };
  }

  function sanitizeTitleForFilename(raw) {
    if (!raw) return '';
    let s = String(raw)
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/^[#>*\-•·|\s]+/, '')
      .replace(/^\d+[.)、]\s*/, '')
      .replace(/^`+|`+$/g, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/__(.*?)__/g, '$1')
      .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const speakerPrefix = s.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
    if (speakerPrefix && speakerPrefix[2].trim().length >= 3) {
      s = speakerPrefix[2].trim();
    }

    s = s.replace(/[。，,、；;！!？?.…\s]+$/g, '').replace(/^\.+/, '').trim();
    if (s.length > 22) {
      s = s.slice(0, 22).trim().replace(/[。，,、；;！!？?.…\s]+$/g, '');
    }
    if (!s || WINDOWS_RESERVED_NAMES.has(s.toUpperCase())) return '';
    return s;
  }

  function extractTitle(text, fallback) {
    const fb = fallback || '长文对话';
    const normalized = String(text || '').replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^[-_=*`~|:\s]{3,}$/.test(trimmed)) continue;
      if (/^.{1,20}\s+(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+)?\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) {
        continue;
      }
      const cleaned = sanitizeTitleForFilename(trimmed);
      if (cleaned.length >= 2) return cleaned;
    }
    return fb;
  }

  function buildSmartFilename(text, ext, now, fallback) {
    const cleanExt = String(ext || 'pdf').replace(/^\./, '').toLowerCase();
    const title = extractTitle(text, fallback);
    const { stamp } = formatDateTime(now || new Date());
    return { title, fileName: `${title}_${stamp}.${cleanExt}` };
  }

  function formatTxtContent(text) {
    const normalized = String(text || '').replace(/\r\n?/g, '\n');
    return '\uFEFF' + normalized.replace(/\n/g, '\r\n');
  }

  function matchImHeaderLine(line) {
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
      const isFenceEdge = inCodeFence ? FENCE_CLOSE_RE.test(trimmed) : FENCE_OPEN_RE.test(trimmed);
      if (isFenceEdge) {
        inCodeFence = !inCodeFence;
        if (current) current.lines.push(line);
        continue;
      }

      if (!inCodeFence) {
        const imMatch = matchImHeaderLine(trimmed);
        const qaMatch = imMatch ? null : matchQaPrefixLine(trimmed);
        const match = imMatch || qaMatch;
        if (match) {
          if (current) turns.push(current);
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
        current = { speaker: '', time: '', lines: [line] };
      }
    }

    if (current) turns.push(current);

    const namedTurns = turns.filter((t) => t.speaker);
    if (namedTurns.length < 2) return null;

    const palette = new Map();
    return turns
      .map((t) => {
        let role = 'note';
        if (t.speaker) {
          if (USER_SPEAKER_RE.test(t.speaker)) role = 'user';
          else if (KNOWN_AI_SPEAKER_RE.test(t.speaker)) role = 'ai';
          else {
            if (!palette.has(t.speaker)) {
              const idx = palette.size % 3;
              palette.set(t.speaker, idx === 0 ? 'user' : idx === 1 ? 'ai' : 'third');
            }
            role = palette.get(t.speaker);
          }
        }
        return {
          speaker: t.speaker,
          time: t.time,
          role,
          body: t.lines.join('\n').trim()
        };
      })
      .filter((t) => t.speaker || t.body);
  }

  function stripInlineMarkdown(str) {
    return String(str || '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+?)\*\*/g, '$1')
      .replace(/__([^_]+?)__/g, '$1');
  }

  function splitPipeRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map((c) => stripInlineMarkdown(c.trim()));
  }

  function isPipeSeparator(line) {
    const cells = splitPipeRow(line);
    if (cells.length < 2) return false;
    return cells.every((c) => /^:?-{2,}:?$/.test(c));
  }

  function isTsvLine(line) {
    return line.includes('\t') && line.split('\t').length >= 2;
  }

  function parseMarkdownToBlocks(rawText) {
    const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        i += 1;
        continue;
      }

      const fenceMatch = trimmed.match(FENCE_OPEN_RE);
      if (fenceMatch) {
        const lang = fenceMatch[1] || '';
        const codeLines = [];
        i += 1;
        while (i < lines.length && !FENCE_CLOSE_RE.test(lines[i].trim())) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        blocks.push({ type: 'code', lang, text: codeLines.join('\n') });
        continue;
      }

      // Markdown pipe table
      if (trimmed.includes('|') && i + 1 < lines.length && isPipeSeparator(lines[i + 1])) {
        const headers = splitPipeRow(trimmed);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].trim().includes('|')) {
          rows.push(splitPipeRow(lines[i]));
          i += 1;
        }
        blocks.push({ type: 'table', headers, rows });
        continue;
      }

      // Excel / TSV table
      if (isTsvLine(line) && i + 1 < lines.length && isTsvLine(lines[i + 1])) {
        const allRows = [];
        while (i < lines.length && isTsvLine(lines[i])) {
          allRows.push(lines[i].split('\t').map((c) => stripInlineMarkdown(c.trim())));
          i += 1;
        }
        blocks.push({ type: 'table', headers: allRows[0], rows: allRows.slice(1) });
        continue;
      }

      if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
        blocks.push({ type: 'hr' });
        i += 1;
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        blocks.push({
          type: 'heading',
          level: hMatch[1].length,
          text: stripInlineMarkdown(hMatch[2])
        });
        i += 1;
        continue;
      }

      if (trimmed.startsWith('>')) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          qLines.push(stripInlineMarkdown(lines[i].trim().replace(/^>\s?/, '')));
          i += 1;
        }
        blocks.push({ type: 'quote', lines: qLines });
        continue;
      }

      if (/^[-*•]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(stripInlineMarkdown(lines[i].trim().replace(/^[-*•]\s+/, '')));
          i += 1;
        }
        blocks.push({ type: 'ul', items });
        continue;
      }

      if (/^\d+[.)、]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+[.)、]\s+/.test(lines[i].trim())) {
          const m = lines[i].trim().match(/^(\d+)[.)、]\s+(.+)$/);
          if (m) items.push({ num: m[1], text: stripInlineMarkdown(m[2]) });
          i += 1;
        }
        blocks.push({ type: 'ol', items });
        continue;
      }

      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (
          !curTrim ||
          FENCE_OPEN_RE.test(curTrim) ||
          /^(?:---+|\*\*\*+|___+)$/.test(curTrim) ||
          /^#{1,4}\s+/.test(curTrim) ||
          curTrim.startsWith('>') ||
          /^[-*•]\s+/.test(curTrim) ||
          /^\d+[.)、]\s+/.test(curTrim) ||
          (curTrim.includes('|') && i + 1 < lines.length && isPipeSeparator(lines[i + 1])) ||
          (isTsvLine(cur) && i + 1 < lines.length && isTsvLine(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(stripInlineMarkdown(cur));
        i += 1;
      }
      if (paraLines.length === 0) {
        paraLines.push(stripInlineMarkdown(lines[i]));
        i += 1;
      }
      blocks.push({ type: 'paragraph', lines: paraLines });
    }

    return blocks;
  }

  // Safe DOM-based parser for pasted rich HTML (tables, images, headings, lists)
  function parseRichHtmlToBlocks(html) {
    if (typeof DOMParser === 'undefined' || !html) return [];
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    const blocks = [];

    function cleanText(node) {
      return String(node.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function walk(el) {
      if (!el) return;
      if (el.nodeType === 3) {
        const t = String(el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) blocks.push({ type: 'paragraph', lines: [t] });
        return;
      }
      if (el.nodeType !== 1) return;
      const tag = el.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'iframe', 'svg', 'head', 'meta', 'link'].includes(tag)) {
        return;
      }

      if (tag === 'table') {
        const trNodes = Array.from(el.querySelectorAll('tr'));
        if (trNodes.length > 0) {
          const matrix = trNodes
            .map((tr) =>
              Array.from(tr.children)
                .filter((c) => c.tagName.toLowerCase() === 'td' || c.tagName.toLowerCase() === 'th')
                .map((cell) => cleanText(cell))
            )
            .filter((row) => row.length > 0);
          if (matrix.length > 0) {
            blocks.push({
              type: 'table',
              headers: matrix[0],
              rows: matrix.slice(1)
            });
          }
        }
        return;
      }

      if (tag === 'img') {
        const src = (el.getAttribute('src') || '').trim();
        if (/^data:image\//i.test(src)) {
          blocks.push({ type: 'image', src, alt: el.getAttribute('alt') || '' });
        }
        return;
      }

      if (/^h[1-4]$/.test(tag)) {
        const t = cleanText(el);
        if (t) blocks.push({ type: 'heading', level: Number(tag[1]), text: t });
        return;
      }

      if (tag === 'pre') {
        const t = String(el.textContent || '').replace(/\r\n?/g, '\n').trim();
        if (t) blocks.push({ type: 'code', lang: '', text: t });
        return;
      }

      if (tag === 'blockquote') {
        const t = cleanText(el);
        if (t) blocks.push({ type: 'quote', lines: [t] });
        return;
      }

      if (tag === 'ul') {
        const items = Array.from(el.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li) => cleanText(li))
          .filter(Boolean);
        if (items.length) blocks.push({ type: 'ul', items });
        return;
      }

      if (tag === 'ol') {
        const items = Array.from(el.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li, idx) => ({ num: String(idx + 1), text: cleanText(li) }))
          .filter((it) => it.text);
        if (items.length) blocks.push({ type: 'ol', items });
        return;
      }

      if (tag === 'hr') {
        blocks.push({ type: 'hr' });
        return;
      }

      // If container has no nested structural children, emit as a single paragraph
      const hasNestedBlocks = Boolean(
        el.querySelector('table, img, h1, h2, h3, h4, ul, ol, pre, blockquote, hr, p, div')
      );
      if ((tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'figure') && !hasNestedBlocks) {
        const t = cleanText(el);
        if (t) blocks.push({ type: 'paragraph', lines: [t] });
        return;
      }

      Array.from(el.childNodes).forEach(walk);
    }

    if (doc.body) {
      Array.from(doc.body.childNodes).forEach(walk);
    }
    return blocks;
  }

  const api = {
    formatDateTime,
    sanitizeTitleForFilename,
    extractTitle,
    buildSmartFilename,
    formatTxtContent,
    detectDialogueTurns,
    parseMarkdownToBlocks,
    parseRichHtmlToBlocks
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    globalScope.Paste2FileParser = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
