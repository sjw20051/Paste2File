const { escapeHtml } = require('./filename');
const {
  FENCE_OPEN_RE,
  FENCE_CLOSE_RE,
  HR_RE,
  HEADING_RE,
  TASK_ITEM_RE,
  UNORDERED_ITEM_RE,
  ORDERED_ITEM_RE,
  FOOTNOTE_DEF_RE,
  isFenceBoundary
} = require('./syntax');

const LATEX_SYMBOLS = [
  ['\\rightleftharpoons', '⇌'],
  ['\\leftrightarrow', '↔'],
  ['\\Rightarrow', '⇒'],
  ['\\Leftarrow', '⇐'],
  ['\\rightarrow', '→'],
  ['\\leftarrow', '←'],
  ['\\uparrow', '↑'],
  ['\\downarrow', '↓'],
  ['\\to', '→'],
  ['\\Delta', 'Δ'],
  ['\\Sigma', 'Σ'],
  ['\\Omega', 'Ω'],
  ['\\Lambda', 'Λ'],
  ['\\Gamma', 'Γ'],
  ['\\Theta', 'Θ'],
  ['\\Phi', 'Φ'],
  ['\\Psi', 'Ψ'],
  ['\\alpha', 'α'],
  ['\\beta', 'β'],
  ['\\gamma', 'γ'],
  ['\\delta', 'δ'],
  ['\\varepsilon', 'ε'],
  ['\\epsilon', 'ε'],
  ['\\theta', 'θ'],
  ['\\lambda', 'λ'],
  ['\\mu', 'μ'],
  ['\\pi', 'π'],
  ['\\rho', 'ρ'],
  ['\\sigma', 'σ'],
  ['\\tau', 'τ'],
  ['\\phi', 'φ'],
  ['\\omega', 'ω'],
  ['\\pm', '±'],
  ['\\mp', '∓'],
  ['\\times', '×'],
  ['\\cdot', '·'],
  ['\\div', '÷'],
  ['\\leq', '≤'],
  ['\\geq', '≥'],
  ['\\le', '≤'],
  ['\\ge', '≥'],
  ['\\neq', '≠'],
  ['\\approx', '≈'],
  ['\\equiv', '≡'],
  ['\\propto', '∝'],
  ['\\sim', '∼'],
  ['\\infty', '∞'],
  ['\\partial', '∂'],
  ['\\nabla', '∇'],
  ['\\sum', '∑'],
  ['\\prod', '∏'],
  ['\\int', '∫'],
  ['\\hbar', 'ℏ'],
  ['\\angstrom', 'Å'],
  ['\\AA', 'Å'],
  ['\\cdots', '⋯'],
  ['\\ldots', '…'],
  ['\\degree', '°'],
  ['\\circ', '°'],
  ['\\dagger', '†'],
  ['\\ddagger', '‡']
];

const LATEX_OPERATORS = ['ln', 'log', 'exp', 'sin', 'cos', 'tan', 'lim', 'max', 'min', 'det', 'arg', 'inf', 'sup', 'pH', 'pKa'];
const OPERATOR_RE = new RegExp(`\\\\(${LATEX_OPERATORS.join('|')})(?![A-Za-z])`, 'g');

function readBracedArg(str, startIdx) {
  let idx = startIdx;
  while (idx < str.length && str[idx] === ' ') idx++;
  if (str[idx] !== '{') return null;
  let depth = 0;
  for (let i = idx; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return { content: str.slice(idx + 1, i), end: i + 1 };
    }
  }
  return null;
}

function replaceLatexCommand1(str, cmdName, replacer) {
  const token = `\\${cmdName}`;
  let out = str;
  let from = 0;
  while (from < out.length) {
    const pos = out.indexOf(token, from);
    if (pos === -1) break;
    const nextChar = out[pos + token.length];
    if (nextChar && /[A-Za-z]/.test(nextChar)) {
      from = pos + token.length;
      continue;
    }
    const arg = readBracedArg(out, pos + token.length);
    if (!arg) {
      from = pos + token.length;
      continue;
    }
    const rep = replacer(arg.content);
    out = out.slice(0, pos) + rep + out.slice(arg.end);
    from = pos + rep.length;
  }
  return out;
}

function replaceLatexCommand2(str, cmdName, replacer) {
  const token = `\\${cmdName}`;
  let out = str;
  let from = 0;
  while (from < out.length) {
    const pos = out.indexOf(token, from);
    if (pos === -1) break;
    const nextChar = out[pos + token.length];
    if (nextChar && /[A-Za-z]/.test(nextChar)) {
      from = pos + token.length;
      continue;
    }
    const arg1 = readBracedArg(out, pos + token.length);
    if (!arg1) {
      from = pos + token.length;
      continue;
    }
    const arg2 = readBracedArg(out, arg1.end);
    if (!arg2) {
      from = pos + token.length;
      continue;
    }
    const rep = replacer(arg1.content, arg2.content);
    out = out.slice(0, pos) + rep + out.slice(arg2.end);
    from = pos + rep.length;
  }
  return out;
}

function expandChemExpr(raw) {
  return String(raw || '')
    .trim()
    .replace(/&lt;=&gt;|&lt;-&gt;|<=>|<->/g, ' ⇌ ')
    .replace(/-&gt;|->/g, ' → ')
    .replace(/&lt;-|<-/g, ' ← ')
    .replace(/\^(\d*[+-])/g, '^{$1}')
    .replace(/([A-Za-z)\]}])(\d+)/g, '$1_{$2}')
    .replace(/([A-Za-z0-9)\]}])([+-])(?=\s|$|[),;])/g, '$1^{$2}')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeCommonLatex(rawExpr, { htmlMode = false } = {}) {
  let out = String(rawExpr || '').trim();
  out = out.replace(/\\(?:left|right)(?![A-Za-z])\s*/g, '');
  out = out.replace(/\\(?:quad|qquad)(?![A-Za-z])/g, '  ');
  out = out.replace(/\\[,;: ]/g, ' ').replace(/\\!/g, '').replace(/\\%/g, '%');
  out = out.replace(/\\(?:big|Big|bigg|Bigg)[lr]?(?![A-Za-z])/g, '');

  out = replaceLatexCommand1(out, 'ce', expandChemExpr);
  out = replaceLatexCommand1(out, 'xrightarrow', (cond) => {
    const clean = cond.trim();
    if (!clean) return ' → ';
    return htmlMode
      ? ` <span class="math-arrow"><span class="math-arrow-cond">${renderEscapedFormula(clean)}</span><span class="math-arrow-shaft">→</span></span> `
      : ` —[${normalizeCommonLatex(clean, { htmlMode: false })}]→ `;
  });

  out = out.replace(OPERATOR_RE, (_, op) => (htmlMode ? `<span class="math-text">${op}</span>` : op));

  for (const [cmd, sym] of LATEX_SYMBOLS) {
    const re = new RegExp(`${cmd.replace('\\', '\\\\')}(?![A-Za-z])`, 'g');
    out = out.replace(re, sym);
  }
  return out;
}

function applyHtmlScripts(str) {
  let out = str;
  for (let pass = 0; pass < 3; pass++) {
    out = out.replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>');
    out = out.replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>');
  }
  out = out.replace(/\^([A-Za-z0-9+\-‡†*])/g, '<sup>$1</sup>');
  out = out.replace(/_([A-Za-z0-9+\-])/g, '<sub>$1</sub>');
  return out;
}

function renderEscapedFormula(escaped) {
  let out = normalizeCommonLatex(escaped, { htmlMode: true });
  out = replaceLatexCommand2(out, 'frac', (num, den) => (
    `<span class="math-frac"><span class="math-num">${renderEscapedFormula(num)}</span><span class="math-den">${renderEscapedFormula(den)}</span></span>`
  ));
  out = replaceLatexCommand1(out, 'sqrt', (inner) => (
    `<span class="math-sqrt">√<span class="math-radicand">${renderEscapedFormula(inner)}</span></span>`
  ));
  out = replaceLatexCommand1(out, 'text', (inner) => `<span class="math-text">${inner}</span>`);
  out = replaceLatexCommand1(out, 'mathrm', (inner) => `<span class="math-text">${inner}</span>`);
  out = replaceLatexCommand1(out, 'mathbf', (inner) => `<strong>${renderEscapedFormula(inner)}</strong>`);
  out = replaceLatexCommand1(out, 'mathit', (inner) => `<em>${renderEscapedFormula(inner)}</em>`);
  return applyHtmlScripts(out);
}

function renderOfflineFormula(rawExpr) {
  return renderEscapedFormula(escapeHtml(String(rawExpr || '').trim()));
}

function renderInlineMarkdown(escapedText, footnoteCtx = null) {
  const slots = [];
  const stash = (html) => {
    const token = `\u0000TOK${slots.length}\u0000`;
    slots.push(html);
    return token;
  };

  let out = escapedText.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));

  out = out.replace(/\\\(([^\n]+?)\\\)/g, (_, expr) => (
    stash(`<span class="math-inline">${renderEscapedFormula(expr.trim())}</span>`)
  ));
  // Skip bare currency numbers like $100
  out = out.replace(/\$([^\s$][^$\n]*?[^\s$]|[^\s$0-9])\$/g, (full, expr) => {
    if (/^\d+(?:[.,]\d+)*$/.test(expr.trim())) return full;
    return stash(`<span class="math-inline">${renderEscapedFormula(expr)}</span>`);
  });

  if (footnoteCtx) {
    out = out.replace(/\[\^([^\]]+)\]/g, (full, rawId) => {
      const key = rawId.trim();
      if (!footnoteCtx.defs.has(key)) return full;
      let num = footnoteCtx.orderMap.get(key);
      if (!num) {
        footnoteCtx.ordered.push(key);
        num = footnoteCtx.ordered.length;
        footnoteCtx.orderMap.set(key, num);
      }
      return stash(`<sup class="fn-ref" id="fnref-${num}"><a href="#fn-${num}">[${num}]</a></sup>`);
    });
  }

  out = out.replace(/==([^=\n]+?)==/g, '<mark>$1</mark>');
  out = out.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>');
  out = out.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(
    /(^|[\s(（])\*([^\s*][^*]*?[^\s*]|[^\s*])\*(?=$|[\s.,!?;:)）\u3002\uff0c])/g,
    '$1<em>$2</em>'
  );
  out = out.replace(/\^([^\s^\n]{1,16})\^/g, '<sup>$1</sup>');
  out = out.replace(/(?<!~)~([^\s~\n]{1,16})~(?!~)/g, '<sub>$1</sub>');

  return out.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => slots[Number(idx)]);
}

function formatInline(rawText, footnoteCtx = null) {
  return renderInlineMarkdown(escapeHtml(rawText), footnoteCtx);
}

// Split pipe-delimited table row without breaking on `|` inside inline code or `$|\Delta G|$`
function splitPipeRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);

  const cells = [];
  let cur = '';
  let inCode = false;
  let inMath = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === '$' && !inCode) {
      inMath = !inMath;
      cur += ch;
      continue;
    }
    if (ch === '|' && !inCode && !inMath) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function isPipeSeparator(line) {
  const cells = splitPipeRow(line);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseAlignments(sepLine) {
  return splitPipeRow(sepLine).map((c) => {
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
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

function startsMathBlock(trimmed) {
  return trimmed.startsWith('$$') || trimmed.startsWith('\\[');
}

function renderTableHtml(headers, rows, alignments = [], footnoteCtx = null) {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length));
  const alignAt = (col) => alignments[col] || 'left';

  const headCells = Array.from({ length: colCount }, (_, col) => (
    `<th style="text-align:${alignAt(col)}">${formatInline(headers[col] || '', footnoteCtx)}</th>`
  )).join('');

  const bodyRows = rows
    .map((row) => {
      const cells = Array.from({ length: colCount }, (_, col) => (
        `<td style="text-align:${alignAt(col)}">${formatInline(row[col] || '', footnoteCtx)}</td>`
      )).join('');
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
    startsMathBlock(trimmed) ||
    HR_RE.test(trimmed) ||
    HEADING_RE.test(trimmed) ||
    trimmed.startsWith('>') ||
    TASK_ITEM_RE.test(trimmed) ||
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
    next++;
  }
  if (next < lines.length) next++;

  const langBar = lang ? `<div class="code-lang">${escapeHtml(lang)}</div>` : '';
  return {
    html: `<div class="code-wrap">${langBar}<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`,
    next
  };
}

function readMathBlock(lines, start) {
  const first = lines[start].trim();
  const isBracket = first.startsWith('\\[');
  const openTok = isBracket ? '\\[' : '$$';
  const closeTok = isBracket ? '\\]' : '$$';

  if (first.length > openTok.length + closeTok.length && first.endsWith(closeTok)) {
    const expr = first.slice(openTok.length, -closeTok.length).trim();
    return { html: `<div class="math-block">${renderOfflineFormula(expr)}</div>`, next: start + 1 };
  }

  const exprLines = [];
  const firstTail = first.slice(openTok.length).trim();
  if (firstTail) exprLines.push(firstTail);
  let next = start + 1;
  while (next < lines.length) {
    const trimmed = lines[next].trim();
    if (trimmed === closeTok) {
      next++;
      break;
    }
    if (trimmed.endsWith(closeTok)) {
      const before = trimmed.slice(0, -closeTok.length).trim();
      if (before) exprLines.push(before);
      next++;
      break;
    }
    exprLines.push(lines[next]);
    next++;
  }

  return {
    html: `<div class="math-block">${exprLines.map(renderOfflineFormula).join('<br />')}</div>`,
    next
  };
}

function readPipeTable(lines, start, footnoteCtx) {
  const headers = splitPipeRow(lines[start]);
  const alignments = parseAlignments(lines[start + 1]);
  const rows = [];
  let next = start + 2;
  while (next < lines.length && lines[next].trim() && lines[next].trim().includes('|')) {
    rows.push(splitPipeRow(lines[next]));
    next++;
  }
  return { html: renderTableHtml(headers, rows, alignments, footnoteCtx), next };
}

function readTsvTable(lines, start, footnoteCtx) {
  const matrix = [];
  let next = start;
  while (next < lines.length && isTsvRow(lines[next])) {
    matrix.push(lines[next].split('\t').map((c) => c.trim()));
    next++;
  }
  return { html: renderTableHtml(matrix[0], matrix.slice(1), [], footnoteCtx), next };
}

function readQuoteBlock(lines, start, footnoteCtx) {
  const quotes = [];
  let next = start;
  while (next < lines.length && lines[next].trim().startsWith('>')) {
    quotes.push(formatInline(lines[next].trim().replace(/^>\s?/, ''), footnoteCtx));
    next++;
  }
  return { html: `<blockquote>${quotes.join('<br />')}</blockquote>`, next };
}

function readTaskListBlock(lines, start, footnoteCtx) {
  const items = [];
  let next = start;
  while (next < lines.length) {
    const m = lines[next].trim().match(TASK_ITEM_RE);
    if (!m) break;
    const checked = m[1].toLowerCase() === 'x';
    const box = checked ? '<span class="task-box checked">✓</span>' : '<span class="task-box"></span>';
    items.push(`<li class="task-item ${checked ? 'task-done' : ''}">${box}<span class="task-text">${formatInline(m[2], footnoteCtx)}</span></li>`);
    next++;
  }
  return { html: `<ul class="task-list">${items.join('')}</ul>`, next };
}

function readListBlock(lines, start, markerRe, tag, footnoteCtx) {
  const items = [];
  let next = start;
  while (next < lines.length && markerRe.test(lines[next].trim()) && !TASK_ITEM_RE.test(lines[next].trim())) {
    items.push(`<li>${formatInline(lines[next].trim().replace(markerRe, ''), footnoteCtx)}</li>`);
    next++;
  }
  return { html: `<${tag}>${items.join('')}</${tag}>`, next };
}

function readParagraph(lines, start, footnoteCtx) {
  const paragraph = [];
  let next = start;
  while (next < lines.length && !isBlockStart(lines, next)) {
    paragraph.push(formatInline(lines[next], footnoteCtx));
    next++;
  }
  if (paragraph.length === 0) {
    paragraph.push(formatInline(lines[next++], footnoteCtx));
  }
  return { html: `<p>${paragraph.join('<br />')}</p>`, next };
}

function parseNextBlock(lines, idx, footnoteCtx) {
  const trimmed = lines[idx].trim();

  const fence = trimmed.match(FENCE_OPEN_RE);
  if (fence) return readCodeFence(lines, idx, fence[1]);
  if (startsMathBlock(trimmed)) return readMathBlock(lines, idx);
  if (startsPipeTable(lines, idx)) return readPipeTable(lines, idx, footnoteCtx);
  if (startsTsvTable(lines, idx)) return readTsvTable(lines, idx, footnoteCtx);
  if (HR_RE.test(trimmed)) return { html: '<hr class="divider" />', next: idx + 1 };

  const heading = trimmed.match(HEADING_RE);
  if (heading) {
    const depth = heading[1].length;
    const tagLevel = Math.min(depth + 1, 5);
    return {
      html: `<h${tagLevel} class="md-h${depth}">${formatInline(heading[2], footnoteCtx)}</h${tagLevel}>`,
      next: idx + 1
    };
  }

  if (trimmed.startsWith('>')) return readQuoteBlock(lines, idx, footnoteCtx);
  if (TASK_ITEM_RE.test(trimmed)) return readTaskListBlock(lines, idx, footnoteCtx);
  if (UNORDERED_ITEM_RE.test(trimmed)) return readListBlock(lines, idx, UNORDERED_ITEM_RE, 'ul', footnoteCtx);
  if (ORDERED_ITEM_RE.test(trimmed)) return readListBlock(lines, idx, ORDERED_ITEM_RE, 'ol', footnoteCtx);
  return readParagraph(lines, idx, footnoteCtx);
}

function extractFootnoteDefinitions(lines) {
  const defs = new Map();
  const bodyLines = [];
  let inFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (isFenceBoundary(trimmed, inFence)) {
      inFence = !inFence;
      bodyLines.push(line);
      continue;
    }

    if (!inFence) {
      const m = trimmed.match(FOOTNOTE_DEF_RE);
      if (m) {
        defs.set(m[1].trim(), m[2].trim());
        continue;
      }
    }
    bodyLines.push(line);
  }

  return { defs, bodyLines };
}

function renderMarkdownBlocks(rawText) {
  const rawLines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  const { defs, bodyLines } = extractFootnoteDefinitions(rawLines);
  const footnoteCtx = { defs, orderMap: new Map(), ordered: [] };

  const parts = [];
  let idx = 0;
  while (idx < bodyLines.length) {
    if (!bodyLines[idx].trim()) {
      idx++;
      continue;
    }
    const block = parseNextBlock(bodyLines, idx, footnoteCtx);
    parts.push(block.html);
    idx = block.next;
  }

  if (footnoteCtx.ordered.length > 0) {
    const items = footnoteCtx.ordered
      .map((key, i) => `<li id="fn-${i + 1}">${formatInline(defs.get(key) || '')}</li>`)
      .join('');
    parts.push(`<section class="footnotes"><div class="footnotes-title">注释与参考</div><ol>${items}</ol></section>`);
  }

  return parts.join('\n');
}

module.exports = {
  renderMarkdownBlocks,
  renderOfflineFormula,
  renderInlineMarkdown,
  normalizeCommonLatex,
  replaceLatexCommand1,
  replaceLatexCommand2,
  splitPipeRow,
  parseAlignments,
  isPipeSeparator,
  extractFootnoteDefinitions
};
