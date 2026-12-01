/**
 * 模块名称：CommonMark 兼容块级与行内 Markdown 解析器（含公式、任务清单与脚注扩展）
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：解析标题、引用、有序/无序列表、待办任务清单、围栏代码块、Markdown 管道表格、
 *           TSV 制表符表格、离线数学/化学公式块、脚注引用与行内高亮/删除线/上下标，
 *           同时对全部文本执行严格 HTML 转义，防止脚本注入。
 */

const { escapeHtml } = require('./filename');

// 遵循 CommonMark §4.5：反引号代码围栏的信息串不能再包含反引号，避免把行首行内代码误判为代码块
const FENCE_OPEN_RE = /^`{3,}([^\s`]*)[^`]*$/;
const FENCE_CLOSE_RE = /^`{3,}\s*$/;
const HR_RE = /^(?:---+|\*\*\*+|___+)$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const TASK_ITEM_RE = /^[-*•]\s+\[([ xX])\]\s+(.*)$/;
const UNORDERED_ITEM_RE = /^[-*•]\s+/;
const ORDERED_ITEM_RE = /^\d+[.)、]\s+/;
const FOOTNOTE_DEF_RE = /^\[\^([^\]]+)\]:\s*(.+)$/;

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

/**
 * 读取从 startIdx 开始的配平花括号参数 { ... }（支持任意层嵌套花括号）
 */
function readBracedArg(str, startIdx) {
  let idx = startIdx;
  while (idx < str.length && str[idx] === ' ') idx += 1;
  if (str[idx] !== '{') return null;
  let depth = 0;
  for (let i = idx; i < str.length; i += 1) {
    if (str[i] === '{') depth += 1;
    else if (str[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: str.slice(idx + 1, i), end: i + 1 };
      }
    }
  }
  return null;
}

function replaceLatexCommand1(str, cmdName, replacer) {
  const token = `\\${cmdName}`;
  let out = str;
  let searchFrom = 0;
  while (searchFrom < out.length) {
    const pos = out.indexOf(token, searchFrom);
    if (pos === -1) break;
    const nextChar = out[pos + token.length];
    if (nextChar && /[A-Za-z]/.test(nextChar)) {
      searchFrom = pos + token.length;
      continue;
    }
    const arg = readBracedArg(out, pos + token.length);
    if (!arg) {
      searchFrom = pos + token.length;
      continue;
    }
    const replacement = replacer(arg.content);
    out = out.slice(0, pos) + replacement + out.slice(arg.end);
    searchFrom = pos + replacement.length;
  }
  return out;
}

function replaceLatexCommand2(str, cmdName, replacer) {
  const token = `\\${cmdName}`;
  let out = str;
  let searchFrom = 0;
  while (searchFrom < out.length) {
    const pos = out.indexOf(token, searchFrom);
    if (pos === -1) break;
    const nextChar = out[pos + token.length];
    if (nextChar && /[A-Za-z]/.test(nextChar)) {
      searchFrom = pos + token.length;
      continue;
    }
    const arg1 = readBracedArg(out, pos + token.length);
    if (!arg1) {
      searchFrom = pos + token.length;
      continue;
    }
    const arg2 = readBracedArg(out, arg1.end);
    if (!arg2) {
      searchFrom = pos + token.length;
      continue;
    }
    const replacement = replacer(arg1.content, arg2.content);
    out = out.slice(0, pos) + replacement + out.slice(arg2.end);
    searchFrom = pos + replacement.length;
  }
  return out;
}

/**
 * 轻量化学式 \ce{...} 预处理（自动把元素下标、离子电荷与反应箭头转为标准上下标表达）
 */
function expandChemExpr(raw) {
  let out = String(raw || '').trim();
  out = out
    .replace(/&lt;=&gt;|&lt;-&gt;|<=>|<->/g, ' ⇌ ')
    .replace(/-&gt;|->/g, ' → ')
    .replace(/&lt;-|<-/g, ' ← ');
  // 离子电荷：如 Fe^3+、SO4^2-、OH-、H+
  out = out.replace(/\^(\d*[+-])/g, '^{$1}');
  out = out.replace(/([A-Za-z)\]}])(\d+)/g, '$1_{$2}');
  out = out.replace(/([A-Za-z0-9)\]}])([+-])(?=\s|$|[),;])/g, '$1^{$2}');
  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * 规范化通用 LaTeX 数学/化学表达式（剥离 \left/\right、转换运算符与符号）
 */
function normalizeCommonLatex(rawExpr, { htmlMode = false } = {}) {
  let out = String(rawExpr || '').trim();
  // 剥离 \left / \right 与常见间距转义
  out = out.replace(/\\(?:left|right)(?![A-Za-z])\s*/g, '');
  out = out.replace(/\\(?:quad|qquad)(?![A-Za-z])/g, '  ');
  out = out.replace(/\\[,;: ]/g, ' ').replace(/\\!/g, '').replace(/\\%/g, '%');
  out = out.replace(/\\(?:big|Big|bigg|Bigg)[lr]?(?![A-Za-z])/g, '');

  // 先展开化学式 \ce{...} 与条件反应箭头 \xrightarrow{...}
  out = replaceLatexCommand1(out, 'ce', (inner) => expandChemExpr(inner));
  out = replaceLatexCommand1(out, 'xrightarrow', (cond) => {
    const cleanCond = cond.trim();
    if (!cleanCond) return ' → ';
    return htmlMode
      ? ` <span class="math-arrow"><span class="math-arrow-cond">${renderOfflineFormulaInner(cleanCond)}</span><span class="math-arrow-shaft">→</span></span> `
      : ` —[${normalizeCommonLatex(cleanCond, { htmlMode: false })}]→ `;
  });

  // 标准函数运算符（\ln, \log, \exp, \sin, \cos 等）
  const opRe = new RegExp(`\\\\(${LATEX_OPERATORS.join('|')})(?![A-Za-z])`, 'g');
  out = out.replace(opRe, (_, op) => (htmlMode ? `<span class="math-text">${op}</span>` : op));

  for (const [cmd, sym] of LATEX_SYMBOLS) {
    const re = new RegExp(`${cmd.replace('\\', '\\\\')}(?![A-Za-z])`, 'g');
    out = out.replace(re, sym);
  }
  return out;
}

/**
 * 纯离线 LaTeX 风格数学/化学公式转安全 HTML（支持嵌套花括号分数、\ce{} 化学式与条件箭头）
 */
function renderOfflineFormula(rawExpr) {
  let out = escapeHtml(String(rawExpr || '').trim());
  out = normalizeCommonLatex(out, { htmlMode: true });

  // 递归展开嵌套 \frac{分子}{分母}、\sqrt{被开方数} 与正体文字指令
  out = replaceLatexCommand2(out, 'frac', (num, den) => {
    return `<span class="math-frac"><span class="math-num">${renderOfflineFormulaInner(num)}</span><span class="math-den">${renderOfflineFormulaInner(den)}</span></span>`;
  });
  out = replaceLatexCommand1(out, 'sqrt', (inner) => {
    return `<span class="math-sqrt">√<span class="math-radicand">${renderOfflineFormulaInner(inner)}</span></span>`;
  });
  out = replaceLatexCommand1(out, 'text', (inner) => `<span class="math-text">${inner}</span>`);
  out = replaceLatexCommand1(out, 'mathrm', (inner) => `<span class="math-text">${inner}</span>`);
  out = replaceLatexCommand1(out, 'mathbf', (inner) => `<strong>${renderOfflineFormulaInner(inner)}</strong>`);
  out = replaceLatexCommand1(out, 'mathit', (inner) => `<em>${renderOfflineFormulaInner(inner)}</em>`);

  return applyHtmlScripts(out);
}

function renderOfflineFormulaInner(alreadyEscaped) {
  let out = normalizeCommonLatex(alreadyEscaped, { htmlMode: true });
  out = replaceLatexCommand2(out, 'frac', (num, den) => {
    return `<span class="math-frac"><span class="math-num">${renderOfflineFormulaInner(num)}</span><span class="math-den">${renderOfflineFormulaInner(den)}</span></span>`;
  });
  out = replaceLatexCommand1(out, 'sqrt', (inner) => {
    return `<span class="math-sqrt">√<span class="math-radicand">${renderOfflineFormulaInner(inner)}</span></span>`;
  });
  out = replaceLatexCommand1(out, 'text', (inner) => `<span class="math-text">${inner}</span>`);
  out = replaceLatexCommand1(out, 'mathrm', (inner) => `<span class="math-text">${inner}</span>`);
  return applyHtmlScripts(out);
}

function applyHtmlScripts(str) {
  let out = str;
  // 配平花括号上下标（支持嵌套）
  for (let pass = 0; pass < 3; pass += 1) {
    out = out.replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>');
    out = out.replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>');
  }
  out = out.replace(/\^([A-Za-z0-9+\-‡†*])/g, '<sup>$1</sup>');
  out = out.replace(/_([A-Za-z0-9+\-])/g, '<sub>$1</sub>');
  return out;
}

/**
 * 渲染行内 Markdown 语法：行内代码、行内公式、脚注角标、加粗、斜体、删除线、高亮与上下标
 */
function renderInlineMarkdown(escapedText, footnoteCtx = null) {
  const placeholders = [];
  const stash = (html) => {
    const token = `\u0000TOK${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  // 1. 优先保护行内代码
  let result = escapedText.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));

  // 2. 行内公式 $...$ 与 \(...\)（避开货币数字如 $100）
  result = result.replace(/\\\(([^\n]+?)\\\)/g, (_, expr) => {
    return stash(`<span class="math-inline">${renderOfflineFormulaInner(expr.trim())}</span>`);
  });
  result = result.replace(/\$([^\s$][^$\n]*?[^\s$]|[^\s$0-9])\$/g, (full, expr) => {
    if (/^\d+(?:[.,]\d+)*$/.test(expr.trim())) return full;
    return stash(`<span class="math-inline">${renderOfflineFormulaInner(expr)}</span>`);
  });

  // 3. 脚注角标 [^id]
  if (footnoteCtx) {
    result = result.replace(/\[\^([^\]]+)\]/g, (full, rawId) => {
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

  // 4. 荧光高亮 ==重点== 与删除线 ~~删除~~
  result = result.replace(/==([^=\n]+?)==/g, '<mark>$1</mark>');
  result = result.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>');

  // 5. 加粗与斜体
  result = result.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  result = result.replace(
    /(^|[\s(（])\*([^\s*][^*]*?[^\s*]|[^\s*])\*(?=$|[\s.,!?;:)）\u3002\uff0c])/g,
    '$1<em>$2</em>'
  );

  // 6. 化学/数学便捷上下标（如 H~2~O、ΔΔG^‡^）
  result = result.replace(/\^([^\s^\n]{1,16})\^/g, '<sup>$1</sup>');
  result = result.replace(/(?<!~)~([^\s~\n]{1,16})~(?!~)/g, '<sub>$1</sub>');

  return result.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)]);
}

function formatInline(rawText, footnoteCtx = null) {
  return renderInlineMarkdown(escapeHtml(rawText), footnoteCtx);
}

function splitPipeRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);

  const cells = [];
  let current = '';
  let inCode = false;
  let inMath = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === '$' && !inCode) {
      inMath = !inMath;
      current += ch;
      continue;
    }
    if (ch === '|' && !inCode && !inMath) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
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

function startsMathBlock(trimmed) {
  return trimmed.startsWith('$$') || trimmed.startsWith('\\[');
}

function renderTableHtml(headers, rows, alignments = [], footnoteCtx = null) {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length));
  const alignAt = (col) => alignments[col] || 'left';

  const headCells = Array.from({ length: colCount }, (_, col) => {
    return `<th style="text-align:${alignAt(col)}">${formatInline(headers[col] || '', footnoteCtx)}</th>`;
  }).join('');

  const bodyRows = rows
    .map((row) => {
      const cells = Array.from({ length: colCount }, (_, col) => {
        return `<td style="text-align:${alignAt(col)}">${formatInline(row[col] || '', footnoteCtx)}</td>`;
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
    next += 1;
  }
  if (next < lines.length) next += 1;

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

  // 单行 $$公式$$ 或 \[公式\]
  if (first.length > openTok.length + closeTok.length && first.endsWith(closeTok)) {
    const expr = first.slice(openTok.length, -closeTok.length).trim();
    return {
      html: `<div class="math-block">${renderOfflineFormula(expr)}</div>`,
      next: start + 1
    };
  }

  const exprLines = [];
  const firstTail = first.slice(openTok.length).trim();
  if (firstTail) exprLines.push(firstTail);
  let next = start + 1;
  while (next < lines.length) {
    const trimmed = lines[next].trim();
    if (trimmed === closeTok) {
      next += 1;
      break;
    }
    if (trimmed.endsWith(closeTok)) {
      const before = trimmed.slice(0, -closeTok.length).trim();
      if (before) exprLines.push(before);
      next += 1;
      break;
    }
    exprLines.push(lines[next]);
    next += 1;
  }

  const rendered = exprLines.map((ln) => renderOfflineFormula(ln)).join('<br />');
  return {
    html: `<div class="math-block">${rendered}</div>`,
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
    next += 1;
  }
  return { html: renderTableHtml(headers, rows, alignments, footnoteCtx), next };
}

function readTsvTable(lines, start, footnoteCtx) {
  const matrix = [];
  let next = start;
  while (next < lines.length && isTsvRow(lines[next])) {
    matrix.push(lines[next].split('\t').map((cell) => cell.trim()));
    next += 1;
  }
  return { html: renderTableHtml(matrix[0], matrix.slice(1), [], footnoteCtx), next };
}

function readQuoteBlock(lines, start, footnoteCtx) {
  const quotes = [];
  let next = start;
  while (next < lines.length && lines[next].trim().startsWith('>')) {
    quotes.push(formatInline(lines[next].trim().replace(/^>\s?/, ''), footnoteCtx));
    next += 1;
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
    next += 1;
  }
  return { html: `<ul class="task-list">${items.join('')}</ul>`, next };
}

function readListBlock(lines, start, markerRe, tag, footnoteCtx) {
  const items = [];
  let next = start;
  while (next < lines.length && markerRe.test(lines[next].trim()) && !TASK_ITEM_RE.test(lines[next].trim())) {
    const text = lines[next].trim().replace(markerRe, '');
    items.push(`<li>${formatInline(text, footnoteCtx)}</li>`);
    next += 1;
  }
  return { html: `<${tag}>${items.join('')}</${tag}>`, next };
}

function readParagraph(lines, start, footnoteCtx) {
  const paragraph = [];
  let next = start;
  while (next < lines.length && !isBlockStart(lines, next)) {
    paragraph.push(formatInline(lines[next], footnoteCtx));
    next += 1;
  }
  if (paragraph.length === 0) {
    paragraph.push(formatInline(lines[next], footnoteCtx));
    next += 1;
  }
  return { html: `<p>${paragraph.join('<br />')}</p>`, next };
}

function parseNextBlock(lines, idx, footnoteCtx) {
  const trimmed = lines[idx].trim();

  const fenceMatch = trimmed.match(FENCE_OPEN_RE);
  if (fenceMatch) return readCodeFence(lines, idx, fenceMatch[1]);
  if (startsMathBlock(trimmed)) return readMathBlock(lines, idx);
  if (startsPipeTable(lines, idx)) return readPipeTable(lines, idx, footnoteCtx);
  if (startsTsvTable(lines, idx)) return readTsvTable(lines, idx, footnoteCtx);
  if (HR_RE.test(trimmed)) return { html: '<hr class="divider" />', next: idx + 1 };

  const headingMatch = trimmed.match(HEADING_RE);
  if (headingMatch) {
    const depth = headingMatch[1].length;
    const tagLevel = Math.min(depth + 1, 5);
    return {
      html: `<h${tagLevel} class="md-h${depth}">${formatInline(headingMatch[2], footnoteCtx)}</h${tagLevel}>`,
      next: idx + 1
    };
  }

  if (trimmed.startsWith('>')) return readQuoteBlock(lines, idx, footnoteCtx);
  if (TASK_ITEM_RE.test(trimmed)) return readTaskListBlock(lines, idx, footnoteCtx);
  if (UNORDERED_ITEM_RE.test(trimmed)) return readListBlock(lines, idx, UNORDERED_ITEM_RE, 'ul', footnoteCtx);
  if (ORDERED_ITEM_RE.test(trimmed)) return readListBlock(lines, idx, ORDERED_ITEM_RE, 'ol', footnoteCtx);
  return readParagraph(lines, idx, footnoteCtx);
}

/**
 * 预处理提取文档中的脚注定义行（跳过代码围栏内部）
 */
function extractFootnoteDefinitions(lines) {
  const defs = new Map();
  const bodyLines = [];
  let insideFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const isFenceEdge = insideFence ? FENCE_CLOSE_RE.test(trimmed) : FENCE_OPEN_RE.test(trimmed);
    if (isFenceEdge) {
      insideFence = !insideFence;
      bodyLines.push(line);
      continue;
    }

    if (!insideFence) {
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
      idx += 1;
      continue;
    }
    const block = parseNextBlock(bodyLines, idx, footnoteCtx);
    parts.push(block.html);
    idx = block.next;
  }

  if (footnoteCtx.ordered.length > 0) {
    const items = footnoteCtx.ordered
      .map((key, i) => {
        const num = i + 1;
        return `<li id="fn-${num}">${formatInline(defs.get(key) || '')}</li>`;
      })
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
  splitPipeRow
};
