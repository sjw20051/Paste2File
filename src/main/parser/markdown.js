const { escapeHtml } = require('./filename');

// 遵循 CommonMark §4.5：反引号代码围栏的信息串不能再包含反引号，避免把行首行内代码误判为代码块
const FENCE_OPEN_RE = /^`{3,}([^\s`]*)[^`]*$/;
const FENCE_CLOSE_RE = /^`{3,}\s*$/;
const HR_RE = /^(?:---+|\*\*\*+|___+)$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const UNORDERED_ITEM_RE = /^[-*•]\s+/;
const ORDERED_ITEM_RE = /^\d+[.)、]\s+/;

function renderInlineMarkdown(escapedText) {
  const codePlaceholders = [];
  let result = escapedText.replace(/`([^`]+)`/g, (_, code) => {
    const placeholder = `\u0000CODE${codePlaceholders.length}\u0000`;
    codePlaceholders.push(`<code>${code}</code>`);
    return placeholder;
  });

  result = result.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  result = result.replace(
    /(^|[\s(（])\*([^\s*][^*]*?[^\s*]|[^\s*])\*(?=$|[\s.,!?;:)）\u3002\uff0c])/g,
    '$1<em>$2</em>'
  );
  return result.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codePlaceholders[Number(idx)]);
}

function formatInline(rawText) {
  return renderInlineMarkdown(escapeHtml(rawText));
}

function splitPipeRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|')) text = text.slice(0, -1);
  return text.split('|').map((cell) => cell.trim());
}

function isPipeSeparator(line) {
  const cells = splitPipeRow(line);
  return cells.length >= 2 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function parseAlignments(separatorLine) {
  return splitPipeRow(separatorLine).map((cell) => {
    if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
    if (cell.endsWith(':')) return 'right';
    return 'left';
  });
}

function isTsvRow(line) {
  return line.includes('\t') && line.split('\t').length >= 2;
}

function startsPipeTable(lines, idx) {
  return lines[idx].trim().includes('|') && idx + 1 < lines.length && isPipeSeparator(lines[idx + 1]);
}

function startsTsvTable(lines, idx) {
  return isTsvRow(lines[idx]) && idx + 1 < lines.length && isTsvRow(lines[idx + 1]);
}

function renderTableHtml(headers, rows, alignments = []) {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length));
  const alignAt = (col) => alignments[col] || 'left';

  const headCells = Array.from({ length: colCount }, (_, col) => {
    return `<th style="text-align:${alignAt(col)}">${formatInline(headers[col] || '')}</th>`;
  }).join('');

  const bodyRows = rows
    .map((row) => {
      const cells = Array.from({ length: colCount }, (_, col) => {
        return `<td style="text-align:${alignAt(col)}">${formatInline(row[col] || '')}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  return `<div class="table-wrap"><table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
}

function isBlockStart(lines, idx) {
  const trimmed = lines[idx].trim();
  return (
    !trimmed ||
    FENCE_OPEN_RE.test(trimmed) ||
    HR_RE.test(trimmed) ||
    HEADING_RE.test(trimmed) ||
    trimmed.startsWith('>') ||
    UNORDERED_ITEM_RE.test(trimmed) ||
    ORDERED_ITEM_RE.test(trimmed) ||
    startsPipeTable(lines, idx) ||
    startsTsvTable(lines, idx)
  );
}

function readCodeFence(lines, start, lang) {
  const codeLines = [];
  let next = start + 1;
  while (next < lines.length && !FENCE_CLOSE_RE.test(lines[next].trim())) {
    codeLines.push(lines[next]);
    next += 1;
  }
  if (next < lines.length) next += 1;

  const langBar = lang ? `<div class="code-lang">${escapeHtml(lang)}</div>` : '';
  return {
    html: `<div class="code-wrap">${langBar}<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`,
    next
  };
}

function readPipeTable(lines, start) {
  const headers = splitPipeRow(lines[start]);
  const alignments = parseAlignments(lines[start + 1]);
  const rows = [];
  let next = start + 2;
  while (next < lines.length && lines[next].trim() && lines[next].trim().includes('|')) {
    rows.push(splitPipeRow(lines[next]));
    next += 1;
  }
  return { html: renderTableHtml(headers, rows, alignments), next };
}

function readTsvTable(lines, start) {
  const matrix = [];
  let next = start;
  while (next < lines.length && isTsvRow(lines[next])) {
    matrix.push(lines[next].split('\t').map((cell) => cell.trim()));
    next += 1;
  }
  return { html: renderTableHtml(matrix[0], matrix.slice(1)), next };
}

function readQuoteBlock(lines, start) {
  const quotes = [];
  let next = start;
  while (next < lines.length && lines[next].trim().startsWith('>')) {
    quotes.push(formatInline(lines[next].trim().replace(/^>\s?/, '')));
    next += 1;
  }
  return { html: `<blockquote>${quotes.join('<br />')}</blockquote>`, next };
}

function readListBlock(lines, start, markerRe, tag) {
  const items = [];
  let next = start;
  while (next < lines.length && markerRe.test(lines[next].trim())) {
    const text = lines[next].trim().replace(markerRe, '');
    items.push(`<li>${formatInline(text)}</li>`);
    next += 1;
  }
  return { html: `<${tag}>${items.join('')}</${tag}>`, next };
}

function readParagraph(lines, start) {
  const paragraph = [];
  let next = start;
  while (next < lines.length && !isBlockStart(lines, next)) {
    paragraph.push(formatInline(lines[next]));
    next += 1;
  }
  if (paragraph.length === 0) {
    paragraph.push(formatInline(lines[next]));
    next += 1;
  }
  return { html: `<p>${paragraph.join('<br />')}</p>`, next };
}

function parseNextBlock(lines, idx) {
  const trimmed = lines[idx].trim();

  const fenceMatch = trimmed.match(FENCE_OPEN_RE);
  if (fenceMatch) return readCodeFence(lines, idx, fenceMatch[1]);
  if (startsPipeTable(lines, idx)) return readPipeTable(lines, idx);
  if (startsTsvTable(lines, idx)) return readTsvTable(lines, idx);
  if (HR_RE.test(trimmed)) return { html: '<hr class="divider" />', next: idx + 1 };

  const headingMatch = trimmed.match(HEADING_RE);
  if (headingMatch) {
    const depth = headingMatch[1].length;
    const tagLevel = Math.min(depth + 1, 5);
    return {
      html: `<h${tagLevel} class="md-h${depth}">${formatInline(headingMatch[2])}</h${tagLevel}>`,
      next: idx + 1
    };
  }

  if (trimmed.startsWith('>')) return readQuoteBlock(lines, idx);
  if (UNORDERED_ITEM_RE.test(trimmed)) return readListBlock(lines, idx, UNORDERED_ITEM_RE, 'ul');
  if (ORDERED_ITEM_RE.test(trimmed)) return readListBlock(lines, idx, ORDERED_ITEM_RE, 'ol');
  return readParagraph(lines, idx);
}

function renderMarkdownBlocks(rawText) {
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  const parts = [];
  let idx = 0;

  while (idx < lines.length) {
    if (!lines[idx].trim()) {
      idx += 1;
      continue;
    }
    const block = parseNextBlock(lines, idx);
    parts.push(block.html);
    idx = block.next;
  }

  return parts.join('\n');
}

module.exports = { renderMarkdownBlocks };
