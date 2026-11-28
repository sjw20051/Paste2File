const { escapeHtml } = require('./filename');

function renderInlineMarkdown(escapedText) {
  const codePlaceholders = [];
  let result = escapedText.replace(/`([^`]+)`/g, (_, code) => {
    const token = `\u0000CODE${codePlaceholders.length}\u0000`;
    codePlaceholders.push(`<code>${code}</code>`);
    return token;
  });

  result = result.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  result = result.replace(
    /(^|[\s(（])\*([^\s*][^*]*?[^\s*]|[^\s*])\*(?=$|[\s.,!?;:)）\u3002\uff0c])/g,
    '$1<em>$2</em>'
  );
  return result.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codePlaceholders[Number(idx)]);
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

function renderTableHtml(headers, rows, alignments = []) {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length));
  const alignAt = (col) => alignments[col] || 'left';

  const headCells = Array.from({ length: colCount }, (_, col) => {
    const content = renderInlineMarkdown(escapeHtml(headers[col] || ''));
    return `<th style="text-align:${alignAt(col)}">${content}</th>`;
  }).join('');

  const bodyRows = rows
    .map((row) => {
      const cells = Array.from({ length: colCount }, (_, col) => {
        const content = renderInlineMarkdown(escapeHtml(row[col] || ''));
        return `<td style="text-align:${alignAt(col)}">${content}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  return `<div class="table-wrap"><table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
}

function isBlockStart(lines, idx) {
  const line = lines[idx];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^```/.test(trimmed)) return true;
  if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) return true;
  if (/^#{1,4}\s+/.test(trimmed)) return true;
  if (trimmed.startsWith('>')) return true;
  if (/^[-*•]\s+/.test(trimmed)) return true;
  if (/^\d+[.)、]\s+/.test(trimmed)) return true;
  if (trimmed.includes('|') && idx + 1 < lines.length && isPipeSeparator(lines[idx + 1])) return true;
  if (isTsvRow(line) && idx + 1 < lines.length && isTsvRow(lines[idx + 1])) return true;
  return false;
}

function renderMarkdownBlocks(rawText) {
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  const parts = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+-]*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] ? escapeHtml(fenceMatch[1]) : '';
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const langBar = lang ? `<div class="code-lang">${lang}</div>` : '';
      parts.push(`<div class="code-wrap">${langBar}<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`);
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isPipeSeparator(lines[i + 1])) {
      const headers = splitPipeRow(trimmed);
      const alignments = parseAlignments(lines[i + 1]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].trim().includes('|')) {
        rows.push(splitPipeRow(lines[i]));
        i += 1;
      }
      parts.push(renderTableHtml(headers, rows, alignments));
      continue;
    }

    if (isTsvRow(line) && i + 1 < lines.length && isTsvRow(lines[i + 1])) {
      const matrix = [];
      while (i < lines.length && isTsvRow(lines[i])) {
        matrix.push(lines[i].split('\t').map((cell) => cell.trim()));
        i += 1;
      }
      parts.push(renderTableHtml(matrix[0], matrix.slice(1)));
      continue;
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      parts.push('<hr class="divider" />');
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const depth = headingMatch[1].length;
      const tagLevel = Math.min(depth + 1, 5);
      parts.push(`<h${tagLevel} class="md-h${depth}">${renderInlineMarkdown(escapeHtml(headingMatch[2]))}</h${tagLevel}>`);
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quotes = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quotes.push(renderInlineMarkdown(escapeHtml(lines[i].trim().replace(/^>\s?/, ''))));
        i += 1;
      }
      parts.push(`<blockquote>${quotes.join('<br />')}</blockquote>`);
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const text = lines[i].trim().replace(/^[-*•]\s+/, '');
        items.push(`<li>${renderInlineMarkdown(escapeHtml(text))}</li>`);
        i += 1;
      }
      parts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (/^\d+[.)、]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+[.)、]\s+/.test(lines[i].trim())) {
        const text = lines[i].trim().replace(/^\d+[.)、]\s+/, '');
        items.push(`<li>${renderInlineMarkdown(escapeHtml(text))}</li>`);
        i += 1;
      }
      parts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    const paragraph = [];
    while (i < lines.length && !isBlockStart(lines, i)) {
      paragraph.push(renderInlineMarkdown(escapeHtml(lines[i])));
      i += 1;
    }
    if (paragraph.length === 0) {
      paragraph.push(renderInlineMarkdown(escapeHtml(lines[i])));
      i += 1;
    }
    parts.push(`<p>${paragraph.join('<br />')}</p>`);
  }

  return parts.join('\n');
}

module.exports = { renderMarkdownBlocks };
