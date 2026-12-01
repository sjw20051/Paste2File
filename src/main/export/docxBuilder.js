/**
 * 模块名称：纯原生零依赖 Word (.docx / OOXML) 文档生成引擎
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：完全基于 Node.js 内置 zlib 模块实现标准 ZIP 打包与 Office Open XML 生成，
 *           支持多级标题、行内样式（加粗/斜体/删除线/高亮/代码/上下标）、离线数学与化学公式、
 *           脚注与尾注区块、待办列表、多轮对话、引用块、带语言标注代码块、跨页表头重复数据表格、
 *           原生页眉页脚动态页码、自适应横竖页及内嵌 PNG/JPEG 图片与图注，
 *           生成的 .docx 文件可在 Microsoft Word、WPS Office 与 Apple Pages 中原生编辑。
 */

const zlib = require('zlib');
const { APP_SHORT_NAME, resolveThemePreset } = require('../config');
const { formatDateTime, extractTitle, extractDisplayTitle, stripLeadingMatchingHeading } = require('../parser/filename');
const { detectDialogueTurns } = require('../parser/dialogue');
const { shouldUseRichHtml } = require('../parser/htmlSanitizer');
const { htmlToMarkdown } = require('../parser/htmlToMarkdown');
const {
  normalizeCommonLatex,
  replaceLatexCommand1,
  replaceLatexCommand2,
  splitPipeRow
} = require('../parser/markdown');

const DOCX_LATEX_SYMBOLS = [
  ['\\rightleftharpoons', '⇌'],
  ['\\leftrightarrow', '↔'],
  ['\\Rightarrow', '⇒'],
  ['\\Leftarrow', '⇐'],
  ['\\rightarrow', '→'],
  ['\\leftarrow', '←'],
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
  ['\\times', '×'],
  ['\\cdot', '·'],
  ['\\div', '÷'],
  ['\\leq', '≤'],
  ['\\geq', '≥'],
  ['\\neq', '≠'],
  ['\\approx', '≈'],
  ['\\equiv', '≡'],
  ['\\infty', '∞'],
  ['\\partial', '∂'],
  ['\\nabla', '∇'],
  ['\\sum', '∑'],
  ['\\prod', '∏'],
  ['\\int', '∫'],
  ['\\degree', '°'],
  ['\\circ', '°'],
  ['\\dagger', '†'],
  ['\\ddagger', '‡']
];

/* ==================== 1. 纯原生标准 ZIP 打包器 ==================== */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC32_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * 将内存文件列表打包为标准 ZIP Buffer（Deflate 压缩，完全符合 PKWARE 规范）
 */
function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const compressed = zlib.deflateRawSync(dataBuf, { level: 6 });
    const checksum = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 文件名标记
    localHeader.writeUInt16LE(8, 8);      // Deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/* ==================== 2. XML 与媒体尺寸解析工具 ==================== */

function xmlEscape(text) {
  return String(text || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexNoHash(color, fallback = '007AFF') {
  const m = String(color || '').match(/^#?([0-9a-fA-F]{6})$/);
  return m ? m[1].toUpperCase() : fallback;
}

/**
 * 解析 PNG / JPEG 二进制头以读取原始像素宽高，保证插入 Word 的图片比例不失真
 */
function readImageDimensions(buf, ext) {
  if (ext === 'png' && buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  if ((ext === 'jpg' || ext === 'jpeg') && buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        const h = buf.readUInt16BE(i + 5);
        const w = buf.readUInt16BE(i + 7);
        if (w > 0 && h > 0) return { width: w, height: h };
        break;
      }
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }
  return { width: 800, height: 500 };
}

function parseDataUriImage(rawItem) {
  const src = typeof rawItem === 'string' ? rawItem.trim() : String(rawItem?.src || '').trim();
  const caption = typeof rawItem === 'object' && rawItem?.caption ? String(rawItem.caption).trim() : '';
  const match = src.match(/^data:image\/(png|jpe?g|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length < 16) return null;
  const dims = readImageDimensions(buffer, ext);
  return { ext, buffer, width: dims.width, height: dims.height, caption };
}

/* ==================== 3. OOXML 段落与表格构件 ==================== */

function buildRunXml(text, opts = {}) {
  const rPr = [];
  if (opts.font) {
    rPr.push(`<w:rFonts w:ascii="${opts.font}" w:hAnsi="${opts.font}" w:eastAsia="${opts.eastAsia || 'PingFang SC'}"/>`);
  }
  if (opts.bold) rPr.push('<w:b/>');
  if (opts.italic) rPr.push('<w:i/>');
  if (opts.strike) rPr.push('<w:strike/>');
  if (opts.color) rPr.push(`<w:color w:val="${hexNoHash(opts.color)}"/>`);
  if (opts.size) rPr.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
  if (opts.highlight) rPr.push(`<w:highlight w:val="${opts.highlight}"/>`);
  if (opts.shade) rPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${hexNoHash(opts.shade)}"/>`);
  if (opts.vertAlign) rPr.push(`<w:vertAlign w:val="${opts.vertAlign}"/>`);

  const rPrXml = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
  return `<w:r>${rPrXml}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
}

/**
 * 将离线 LaTeX 数学/化学公式转为 Word 原生上下标 Run 序列（支持嵌套 \frac、\ce{} 化学式与条件箭头）
 */
function flattenLatexForDocx(rawExpr) {
  let out = normalizeCommonLatex(rawExpr, { htmlMode: false });
  out = replaceLatexCommand2(out, 'frac', (num, den) => `(${flattenLatexForDocx(num)})/(${flattenLatexForDocx(den)})`);
  out = replaceLatexCommand1(out, 'sqrt', (inner) => `√(${flattenLatexForDocx(inner)})`);
  out = replaceLatexCommand1(out, 'text', (inner) => inner);
  out = replaceLatexCommand1(out, 'mathrm', (inner) => inner);
  out = replaceLatexCommand1(out, 'mathbf', (inner) => inner);
  out = replaceLatexCommand1(out, 'mathit', (inner) => inner);
  return out;
}

function buildFormulaRunsXml(rawExpr, baseOpts = {}) {
  const out = flattenLatexForDocx(rawExpr);

  const formulaBase = { ...baseOpts, font: 'Times New Roman', eastAsia: 'Songti SC' };
  const scriptRe = /(\^\{[^{}]+\}|_\{[^{}]+\}|\^[A-Za-z0-9+\-‡†*]|_[A-Za-z0-9+\-])/g;
  const parts = [];
  let lastIndex = 0;
  let match = scriptRe.exec(out);

  while (match) {
    if (match.index > lastIndex) {
      parts.push(buildRunXml(out.slice(lastIndex, match.index), formulaBase));
    }
    const tok = match[0];
    const isSup = tok.startsWith('^');
    const content = tok.startsWith('^{') || tok.startsWith('_{') ? tok.slice(2, -1) : tok.slice(1);
    parts.push(buildRunXml(content, { ...formulaBase, vertAlign: isSup ? 'superscript' : 'subscript' }));
    lastIndex = match.index + tok.length;
    match = scriptRe.exec(out);
  }

  if (lastIndex < out.length) {
    parts.push(buildRunXml(out.slice(lastIndex), formulaBase));
  }
  return parts.length ? parts.join('') : buildRunXml(out, formulaBase);
}

/**
 * 构建 Word 原生动态域代码（如 PAGE / NUMPAGES）
 */
function buildFieldXml(fieldName, opts = {}) {
  const rPr = [];
  if (opts.color) rPr.push(`<w:color w:val="${hexNoHash(opts.color)}"/>`);
  if (opts.size) rPr.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
  const rPrXml = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
  return [
    `<w:r>${rPrXml}<w:fldChar w:fldCharType="begin"/></w:r>`,
    `<w:r>${rPrXml}<w:instrText xml:space="preserve"> ${fieldName} </w:instrText></w:r>`,
    `<w:r>${rPrXml}<w:fldChar w:fldCharType="separate"/></w:r>`,
    `<w:r>${rPrXml}<w:t>1</w:t></w:r>`,
    `<w:r>${rPrXml}<w:fldChar w:fldCharType="end"/></w:r>`
  ].join('');
}

/**
 * 解析行内 Markdown（加粗、斜体、删除线、高亮、行内代码、行内公式、脚注角标、化学上下标）为 Word Run 序列
 */
function buildInlineRunsXml(rawText, baseOpts = {}, footnoteCtx = null) {
  const text = String(rawText || '');
  const tokenRe = /(`[^`]+`|\\\([^\n]+?\\\)|\$(?:[^\s$][^$\n]*?[^\s$]|[^\s$0-9])\$|\[\^[^\]]+\]|\*\*[^*]+?\*\*|==[^=\n]+?==|~~[^~\n]+?~~|\*[^\s*][^*]*?\*|\^[^\s^\n]{1,12}\^|~[^\s~\n]{1,12}~)/g;
  const parts = [];
  let lastIndex = 0;
  let match = tokenRe.exec(text);

  while (match) {
    if (match.index > lastIndex) {
      parts.push(buildRunXml(text.slice(lastIndex, match.index), baseOpts));
    }
    const tok = match[0];
    if (tok.startsWith('`')) {
      parts.push(buildRunXml(tok.slice(1, -1), { ...baseOpts, font: 'Consolas', shade: 'F1F5F9', color: '0F172A' }));
    } else if (tok.startsWith('\\(') && tok.endsWith('\\)')) {
      parts.push(buildFormulaRunsXml(tok.slice(2, -2).trim(), baseOpts));
    } else if (tok.startsWith('$') && tok.endsWith('$')) {
      const expr = tok.slice(1, -1).trim();
      if (/^\d+(?:[.,]\d+)*$/.test(expr)) {
        parts.push(buildRunXml(tok, baseOpts));
      } else {
        parts.push(buildFormulaRunsXml(expr, baseOpts));
      }
    } else if (tok.startsWith('[^') && tok.endsWith(']')) {
      const key = tok.slice(2, -1).trim();
      if (footnoteCtx && footnoteCtx.defs.has(key)) {
        let num = footnoteCtx.orderMap.get(key);
        if (!num) {
          footnoteCtx.ordered.push(key);
          num = footnoteCtx.ordered.length;
          footnoteCtx.orderMap.set(key, num);
        }
        parts.push(buildRunXml(`[${num}]`, { ...baseOpts, vertAlign: 'superscript', color: footnoteCtx.themeHex || '0056B3' }));
      } else {
        parts.push(buildRunXml(tok, baseOpts));
      }
    } else if (tok.startsWith('**')) {
      parts.push(buildRunXml(tok.slice(2, -2), { ...baseOpts, bold: true }));
    } else if (tok.startsWith('==')) {
      parts.push(buildRunXml(tok.slice(2, -2), { ...baseOpts, highlight: 'yellow' }));
    } else if (tok.startsWith('~~')) {
      parts.push(buildRunXml(tok.slice(2, -2), { ...baseOpts, strike: true, color: '64748B' }));
    } else if (tok.startsWith('*')) {
      parts.push(buildRunXml(tok.slice(1, -1), { ...baseOpts, italic: true }));
    } else if (tok.startsWith('^')) {
      parts.push(buildRunXml(tok.slice(1, -1), { ...baseOpts, vertAlign: 'superscript' }));
    } else if (tok.startsWith('~')) {
      parts.push(buildRunXml(tok.slice(1, -1), { ...baseOpts, vertAlign: 'subscript' }));
    }
    lastIndex = match.index + tok.length;
    match = tokenRe.exec(text);
  }

  if (lastIndex < text.length) {
    parts.push(buildRunXml(text.slice(lastIndex), baseOpts));
  }
  return parts.length ? parts.join('') : buildRunXml('', baseOpts);
}

function buildParagraphXml(runsXml, pOpts = {}) {
  const pPr = [];
  if (pOpts.style) pPr.push(`<w:pStyle w:val="${pOpts.style}"/>`);
  if (pOpts.align) pPr.push(`<w:jc w:val="${pOpts.align}"/>`);
  if (pOpts.keepNext) pPr.push('<w:keepNext/>');
  if (pOpts.pageBreakBefore) pPr.push('<w:pageBreakBefore/>');
  if (pOpts.spacingBefore !== undefined || pOpts.spacingAfter !== undefined || pOpts.line !== undefined) {
    const attrs = [];
    if (pOpts.spacingBefore !== undefined) attrs.push(`w:before="${pOpts.spacingBefore}"`);
    if (pOpts.spacingAfter !== undefined) attrs.push(`w:after="${pOpts.spacingAfter}"`);
    if (pOpts.line !== undefined) attrs.push(`w:line="${pOpts.line}" w:lineRule="auto"`);
    pPr.push(`<w:spacing ${attrs.join(' ')}/>`);
  }
  if (pOpts.indentLeft) {
    pPr.push(`<w:ind w:left="${pOpts.indentLeft}"/>`);
  }
  if (pOpts.shade) {
    pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${hexNoHash(pOpts.shade)}"/>`);
  }
  if (pOpts.leftBorderColor) {
    pPr.push(`<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="${hexNoHash(pOpts.leftBorderColor)}"/></w:pBdr>`);
  }
  if (pOpts.bottomBorderColor) {
    pPr.push(`<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="${hexNoHash(pOpts.bottomBorderColor)}"/></w:pBdr>`);
  }

  const pPrXml = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
  return `<w:p>${pPrXml}${runsXml}</w:p>`;
}

function buildTableXml(headers, rows, themeHex, bodyHalfPt, { isLandscape = false, alignments = [], footnoteCtx = null } = {}) {
  const colCount = Math.max(1, headers.length, ...rows.map((r) => r.length));
  const totalWidth = isLandscape ? 14000 : 9500;
  const colWidth = Math.floor(totalWidth / colCount);

  const cellXml = (text, isHeader, shaded, colIdx) => {
    const fill = isHeader ? 'EFF6FF' : (shaded ? 'F8FAFC' : 'FFFFFF');
    const runs = buildInlineRunsXml(text, {
      bold: isHeader,
      color: isHeader ? themeHex : '1F2937',
      size: Math.max(18, bodyHalfPt - 2)
    }, footnoteCtx);
    const align = alignments[colIdx] && alignments[colIdx] !== 'left' ? alignments[colIdx] : undefined;
    return `<w:tc>
      <w:tcPr>
        <w:tcW w:w="${colWidth}" w:type="dxa"/>
        <w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>
        <w:tcMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tcMar>
      </w:tcPr>
      ${buildParagraphXml(runs, { align, spacingBefore: 0, spacingAfter: 0, line: 276 })}
    </w:tc>`;
  };

  const headRow = `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${Array.from({ length: colCount }, (_, i) => cellXml(headers[i] || '', true, false, i)).join('')}</w:tr>`;
  const bodyRows = rows
    .map((row, rIdx) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${Array.from({ length: colCount }, (_, i) => cellXml(row[i] || '', false, rIdx % 2 === 1, i)).join('')}</w:tr>`)
    .join('');

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalWidth}" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
      </w:tblBorders>
    </w:tblPr>
    ${headRow}
    ${bodyRows}
  </w:tbl>
  ${buildParagraphXml('', { spacingBefore: 0, spacingAfter: 100 })}`;
}

function buildImageDrawingXml(relId, docPrId, widthPx, heightPx, isLandscape) {
  const maxWidthEmu = isLandscape ? 7600000 : 5400000;
  const maxHeightEmu = isLandscape ? 4800000 : 6200000;
  let cx = widthPx * 9525;
  let cy = heightPx * 9525;
  if (cx > maxWidthEmu) {
    const ratio = maxWidthEmu / cx;
    cx = Math.round(cx * ratio);
    cy = Math.round(cy * ratio);
  }
  if (cy > maxHeightEmu) {
    const ratio = maxHeightEmu / cy;
    cx = Math.round(cx * ratio);
    cy = Math.round(cy * ratio);
  }

  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="100" w:after="60"/></w:pPr><w:r><w:drawing>
    <wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
      <wp:extent cx="${cx}" cy="${cy}"/>
      <wp:docPr id="${docPrId}" name="Picture ${docPrId}"/>
      <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
            <pic:nvPicPr><pic:cNvPr id="${docPrId}" name="Image ${docPrId}"/><pic:cNvPicPr/></pic:nvPicPr>
            <pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
            <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
          </pic:pic>
        </a:graphicData>
      </a:graphic>
    </wp:inline>
  </w:drawing></w:r></w:p>`;
}

/* ==================== 4. 文本块转 OOXML 管线 ==================== */

function splitPipeCells(line) {
  return splitPipeRow(line);
}

function isPipeSep(line) {
  const cells = splitPipeCells(line);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseDocxAlignments(line) {
  return splitPipeCells(line).map((c) => {
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

function renderMarkdownToWordXml(markdownText, themeHex, bodyHalfPt, lineTwips, { isLandscape = false } = {}) {
  const rawLines = String(markdownText || '').replace(/\r\n?/g, '\n').split('\n');
  const footnoteDefs = new Map();
  const lines = [];
  for (const line of rawLines) {
    const fnMatch = line.trim().match(/^\[\^([^\]]+)\]:\s*(.+)$/);
    if (fnMatch) {
      footnoteDefs.set(fnMatch[1].trim(), fnMatch[2].trim());
    } else {
      lines.push(line);
    }
  }
  const footnoteCtx = { defs: footnoteDefs, orderMap: new Map(), ordered: [], themeHex };

  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // 围栏代码块（带可选语言标注、浅灰底纹与主题左边框）
    const fence = trimmed.match(/^`{3,}([^\s`]*)[^`]*$/);
    if (fence) {
      const lang = (fence[1] || '').trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^`{3,}\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      if (lang) {
        blocks.push(
          buildParagraphXml(
            buildRunXml(lang.toUpperCase(), { font: 'Consolas', bold: true, size: Math.max(15, bodyHalfPt - 5), color: themeHex }),
            { keepNext: true, shade: 'EFF6FF', leftBorderColor: themeHex, spacingBefore: 90, spacingAfter: 20, line: 220 }
          )
        );
      }
      codeLines.forEach((cl, idx) => {
        blocks.push(
          buildParagraphXml(
            buildRunXml(cl || ' ', { font: 'Consolas', size: Math.max(17, bodyHalfPt - 3), color: '1E293B' }),
            {
              shade: 'F8FAFC',
              leftBorderColor: themeHex,
              spacingBefore: !lang && idx === 0 ? 80 : 0,
              spacingAfter: idx === codeLines.length - 1 ? 100 : 20,
              line: 240
            }
          )
        );
      });
      continue;
    }

    // 公式块 $$...$$ 或 \[...\]（完整保留多行首尾内容与换行，采用原生上下标渲染）
    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const isBracket = trimmed.startsWith('\\[');
      const openTok = isBracket ? '\\[' : '$$';
      const closeTok = isBracket ? '\\]' : '$$';
      const exprLines = [];
      if (trimmed.length > openTok.length + closeTok.length && trimmed.endsWith(closeTok)) {
        exprLines.push(trimmed.slice(openTok.length, -closeTok.length).trim());
        i += 1;
      } else {
        const firstTail = trimmed.slice(openTok.length).trim();
        if (firstTail) exprLines.push(firstTail);
        i += 1;
        while (i < lines.length) {
          const cur = lines[i].trim();
          if (cur === closeTok) {
            i += 1;
            break;
          }
          if (cur.endsWith(closeTok)) {
            const before = cur.slice(0, -closeTok.length).trim();
            if (before) exprLines.push(before);
            i += 1;
            break;
          }
          if (cur) exprLines.push(cur);
          i += 1;
        }
      }
      const lineRuns = exprLines
        .map((ln) => buildFormulaRunsXml(ln, { italic: true, size: bodyHalfPt + 1, color: '0F172A' }))
        .join('<w:r><w:br/></w:r>');
      blocks.push(
        buildParagraphXml(
          lineRuns || buildRunXml('', { size: bodyHalfPt + 1 }),
          { align: 'center', shade: 'F8FAFC', spacingBefore: 100, spacingAfter: 100, line: lineTwips }
        )
      );
      continue;
    }

    // 管道表格与 TSV 制表符表格
    if (trimmed.includes('|') && i + 1 < lines.length && isPipeSep(lines[i + 1])) {
      const headers = splitPipeCells(lines[i]);
      const alignments = parseDocxAlignments(lines[i + 1]);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitPipeCells(lines[i]));
        i += 1;
      }
      blocks.push(buildTableXml(headers, rows, themeHex, bodyHalfPt, { isLandscape, alignments, footnoteCtx }));
      continue;
    }

    if (lines[i].includes('\t') && i + 1 < lines.length && lines[i + 1].includes('\t')) {
      const matrix = [];
      while (i < lines.length && lines[i].includes('\t')) {
        matrix.push(lines[i].split('\t').map((c) => c.trim()));
        i += 1;
      }
      if (matrix.length >= 2) {
        blocks.push(buildTableXml(matrix[0], matrix.slice(1), themeHex, bodyHalfPt, { isLandscape, footnoteCtx }));
        continue;
      }
    }

    // 多级标题（挂载原生 Word Heading1–Heading4 大纲样式）
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const lv = hMatch[1].length;
      const sizes = { 1: bodyHalfPt + 10, 2: bodyHalfPt + 6, 3: bodyHalfPt + 3, 4: bodyHalfPt + 1 };
      blocks.push(
        buildParagraphXml(
          buildInlineRunsXml(hMatch[2], { bold: true, size: sizes[lv] || bodyHalfPt + 2, color: lv <= 2 ? themeHex : '1E293B' }, footnoteCtx),
          {
            style: `Heading${lv}`,
            keepNext: true,
            spacingBefore: lv === 1 ? 220 : 160,
            spacingAfter: 80,
            bottomBorderColor: lv === 1 ? 'E2E8F0' : undefined
          }
        )
      );
      i += 1;
      continue;
    }

    // 分割线
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push(buildParagraphXml('', { bottomBorderColor: 'CBD5E1', spacingBefore: 80, spacingAfter: 120 }));
      i += 1;
      continue;
    }

    // 引用块
    if (trimmed.startsWith('>')) {
      const qLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        buildParagraphXml(
          buildInlineRunsXml(qLines.join(' '), { size: bodyHalfPt - 1, color: '475569' }, footnoteCtx),
          { shade: 'F8FAFC', leftBorderColor: themeHex, indentLeft: 200, spacingBefore: 80, spacingAfter: 100, line: lineTwips }
        )
      );
      continue;
    }

    // 待办任务项
    const taskMatch = trimmed.match(/^[-*•]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x';
      const prefix = checked ? '☑ ' : '☐ ';
      blocks.push(
        buildParagraphXml(
          buildRunXml(prefix, { bold: true, color: checked ? themeHex : '64748B', size: bodyHalfPt }) +
            buildInlineRunsXml(taskMatch[2], { size: bodyHalfPt, strike: checked, color: checked ? '64748B' : '1F2937' }, footnoteCtx),
          { indentLeft: 240, spacingBefore: 30, spacingAfter: 50, line: lineTwips }
        )
      );
      i += 1;
      continue;
    }

    // 无序 / 有序列表
    if (/^[-*•]\s+/.test(trimmed)) {
      const itemText = trimmed.replace(/^[-*•]\s+/, '');
      blocks.push(
        buildParagraphXml(
          buildRunXml('•  ', { bold: true, color: themeHex, size: bodyHalfPt }) +
            buildInlineRunsXml(itemText, { size: bodyHalfPt, color: '1F2937' }, footnoteCtx),
          { indentLeft: 260, spacingBefore: 30, spacingAfter: 50, line: lineTwips }
        )
      );
      i += 1;
      continue;
    }

    if (/^\d+[.)、]\s+/.test(trimmed)) {
      blocks.push(
        buildParagraphXml(
          buildInlineRunsXml(trimmed, { size: bodyHalfPt, color: '1F2937' }, footnoteCtx),
          { indentLeft: 260, spacingBefore: 30, spacingAfter: 50, line: lineTwips }
        )
      );
      i += 1;
      continue;
    }

    // 普通正文段落
    blocks.push(
      buildParagraphXml(
        buildInlineRunsXml(trimmed, { size: bodyHalfPt, color: '1F2937' }, footnoteCtx),
        { spacingBefore: 40, spacingAfter: 110, line: lineTwips }
      )
    );
    i += 1;
  }

  // 文档尾注/脚注清单区块
  if (footnoteCtx.ordered.length > 0) {
    blocks.push(buildParagraphXml('', { bottomBorderColor: 'CBD5E1', spacingBefore: 160, spacingAfter: 80 }));
    blocks.push(
      buildParagraphXml(
        buildRunXml('注释与脚注', { bold: true, size: Math.max(18, bodyHalfPt - 2), color: '334155' }),
        { keepNext: true, spacingBefore: 40, spacingAfter: 60 }
      )
    );
    footnoteCtx.ordered.forEach((key, idx) => {
      const noteText = footnoteCtx.defs.get(key) || '';
      blocks.push(
        buildParagraphXml(
          buildRunXml(`[${idx + 1}] `, { bold: true, size: Math.max(17, bodyHalfPt - 3), color: themeHex }) +
            buildInlineRunsXml(noteText, { size: Math.max(17, bodyHalfPt - 3), color: '475569' }),
          { indentLeft: 180, spacingBefore: 20, spacingAfter: 40, line: 280 }
        )
      );
    });
  }

  return blocks.join('\n');
}

/* ==================== 5. 主导出函数：生成完整 .docx Buffer ==================== */

function buildDocxBuffer(payload = {}, options = {}) {
  const rawText = String(payload.text || '').replace(/\r\n?/g, '\n').trim();
  const rawHtml = String(payload.html || '');
  const rawImages = Array.isArray(payload.images) ? payload.images : [];
  const createdAt = options.createdAt instanceof Date ? options.createdAt : new Date();
  const { full: formattedTime } = formatDateTime(createdAt);

  const theme = resolveThemePreset(options.theme);
  const themeHex = hexNoHash(theme.accentDark || theme.accent, '0056B3');
  const bodyHalfPt = options.fontScale === 'large' ? 24 : options.fontScale === 'small' ? 20 : 22;
  const lineTwips = options.lineHeight === 'relaxed' ? 380 : options.lineHeight === 'compact' ? 300 : 340;
  const isLandscape = options.pdfOrientation === 'landscape';

  let effectiveText = rawText;
  let mode = 'markdown';
  if (options.preserveRichFormat !== false && shouldUseRichHtml(rawHtml, rawText)) {
    const md = htmlToMarkdown(rawHtml);
    if (md) {
      effectiveText = md;
      mode = 'rich-html';
    }
  } else if (!effectiveText && rawHtml) {
    effectiveText = htmlToMarkdown(rawHtml);
  }

  const ov = options.docOverrides && typeof options.docOverrides === 'object' ? options.docOverrides : {};
  const title = String(ov.customTitle || '').trim() || options.title || extractDisplayTitle(effectiveText, rawImages.length ? '图片文档' : '长文文档');
  const subtitle = String(ov.subtitle || '').trim();
  const showMeta = typeof ov.showMeta === 'boolean' ? ov.showMeta : Boolean(options.showDocMeta);
  const showFooter = ov.showFooter !== false;
  const effectiveHeader = String(ov.customHeader || options.headerText || '').trim();
  const bodyParts = [];

  // 文档标题卡片（自定义页眉已由 word/header1.xml 原生页眉渲染，不再于首页正文重复输出）
  bodyParts.push(
    buildParagraphXml(
      buildRunXml(title, { bold: true, size: bodyHalfPt + 14, color: '0F172A' }),
      { spacingBefore: 40, spacingAfter: subtitle ? 40 : 80 }
    )
  );
  if (subtitle) {
    bodyParts.push(
      buildParagraphXml(
        buildRunXml(subtitle, { size: bodyHalfPt - 1, color: '64748B' }),
        { spacingBefore: 0, spacingAfter: showMeta ? 60 : 160 }
      )
    );
  }
  const charCount = effectiveText.replace(/\s/g, '').length;
  if (showMeta) {
    bodyParts.push(
      buildParagraphXml(
        buildRunXml(`生成时间：${formattedTime}   |   约 ${charCount.toLocaleString('zh-CN')} 字   |   ${theme.name}   |   ${APP_SHORT_NAME}`, {
          size: 18,
          color: '64748B'
        }),
        { bottomBorderColor: themeHex, spacingBefore: 0, spacingAfter: 200 }
      )
    );
  } else {
    bodyParts.push(buildParagraphXml('', { bottomBorderColor: themeHex, spacingBefore: 0, spacingAfter: 140 }));
  }

  // 正文（支持多轮对话分块与结构化 Markdown）
  const detectDialogue = options.detectDialogue !== false;
  const turns = detectDialogue && mode !== 'rich-html' ? detectDialogueTurns(effectiveText) : null;
  if (turns && turns.length >= 2) {
    mode = 'dialogue';
    for (const turn of turns) {
      if (turn.speaker) {
        const meta = turn.time ? `  (${turn.time})` : '';
        bodyParts.push(
          buildParagraphXml(
            buildRunXml(turn.speaker, { bold: true, size: bodyHalfPt, color: themeHex }) +
              buildRunXml(meta, { size: 18, color: '94A3B8' }),
            { keepNext: true, shade: 'F1F5F9', leftBorderColor: themeHex, spacingBefore: 120, spacingAfter: 40 }
          )
        );
      }
      bodyParts.push(renderMarkdownToWordXml(turn.body, themeHex, bodyHalfPt, lineTwips, { isLandscape }));
    }
  } else if (effectiveText) {
    const dedupedText = stripLeadingMatchingHeading(effectiveText, title);
    bodyParts.push(renderMarkdownToWordXml(dedupedText, themeHex, bodyHalfPt, lineTwips, { isLandscape }));
  }

  // 嵌入图片与图注
  const mediaEntries = [];
  const relEntries = [];
  const usedExts = new Set();
  let imgIdx = 0;

  for (const rawImg of rawImages) {
    const parsed = parseDataUriImage(rawImg);
    if (!parsed) continue;
    imgIdx += 1;
    const relId = `rIdImg${imgIdx}`;
    const fileName = `image${imgIdx}.${parsed.ext}`;
    usedExts.add(parsed.ext);
    mediaEntries.push({ name: `word/media/${fileName}`, data: parsed.buffer });
    relEntries.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${fileName}"/>`
    );
    bodyParts.push(buildImageDrawingXml(relId, 100 + imgIdx, parsed.width, parsed.height, isLandscape));
    if (parsed.caption) {
      bodyParts.push(
        buildParagraphXml(
          buildRunXml(`图 ${imgIdx}：${parsed.caption}`, { size: 18, color: '64748B', italic: true }),
          { align: 'center', spacingBefore: 20, spacingAfter: 140 }
        )
      );
    }
  }

  if (!effectiveText && imgIdx > 0) mode = 'image';

  const marginDxa = options.pdfMargin === 'narrow' ? 840 : options.pdfMargin === 'wide' ? 1680 : 1200;
  const pageWidth = isLandscape ? 16838 : 11906;
  const pageHeight = isLandscape ? 11906 : 16838;
  const orientAttr = isLandscape ? ' w:orient="landscape"' : '';

  const customHeaderText = effectiveHeader;
  const pageNumberMode = options.pdfPageNumber || 'center';
  const sectPrRefs = [];
  const extraParts = [];
  const extraContentTypes = [];

  if (customHeaderText) {
    const headerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  ${buildParagraphXml(
    buildRunXml(customHeaderText, { size: 17, color: '94A3B8' }),
    { align: 'right', bottomBorderColor: 'E2E8F0', spacingBefore: 0, spacingAfter: 60 }
  )}
</w:hdr>`;
    extraParts.push({ name: 'word/header1.xml', data: headerXml });
    relEntries.push(
      '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>'
    );
    extraContentTypes.push(
      '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
    );
    sectPrRefs.push('<w:headerReference w:type="default" r:id="rIdHeader"/>');
  }

  if (pageNumberMode !== 'none' || showFooter) {
    const footerAlign = pageNumberMode === 'right' ? 'right' : 'center';
    const fRunOpts = { size: 17, color: '94A3B8' };
    const footerRuns = pageNumberMode === 'none'
      ? buildRunXml(APP_SHORT_NAME, fRunOpts)
      : [
          buildRunXml('第 ', fRunOpts),
          buildFieldXml('PAGE', fRunOpts),
          buildRunXml(' / ', fRunOpts),
          buildFieldXml('NUMPAGES', fRunOpts),
          buildRunXml(showFooter ? ` 页 · ${APP_SHORT_NAME}` : ' 页', fRunOpts)
        ].join('');
    const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  ${buildParagraphXml(footerRuns, { align: footerAlign, spacingBefore: 40, spacingAfter: 0 })}
</w:ftr>`;
    extraParts.push({ name: 'word/footer1.xml', data: footerXml });
    relEntries.push(
      '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
    );
    extraContentTypes.push(
      '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
    );
    sectPrRefs.push('<w:footerReference w:type="default" r:id="rIdFooter"/>');
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n')}
    <w:sectPr>
      ${sectPrRefs.join('\n      ')}
      <w:pgSz w:w="${pageWidth}" w:h="${pageHeight}"${orientAttr}/>
      <w:pgMar w:top="${marginDxa}" w:right="${marginDxa}" w:bottom="${marginDxa}" w:left="${marginDxa}" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="PingFang SC" w:hAnsi="PingFang SC" w:eastAsia="PingFang SC" w:cs="PingFang SC"/>
        <w:sz w:val="${bodyHalfPt}"/>
        <w:szCs w:val="${bodyHalfPt}"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:pPr><w:outlineLvl w:val="3"/></w:pPr></w:style>
</w:styles>`;

  const mimeMap = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' };
  const extDefaults = Array.from(usedExts)
    .map((ext) => `<Default Extension="${ext}" ContentType="${mimeMap[ext] || 'image/png'}"/>`)
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${extDefaults}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  ${extraContentTypes.join('\n  ')}
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${relEntries.join('\n  ')}
</Relationships>`;

  const corePropsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>${xmlEscape(title)}</dc:title>
  <dc:creator>${xmlEscape(APP_SHORT_NAME)}</dc:creator>
</cp:coreProperties>`;

  const zipEntries = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'docProps/core.xml', data: corePropsXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
    { name: 'word/document.xml', data: documentXml },
    ...extraParts,
    ...mediaEntries
  ];

  return {
    title,
    mode,
    buffer: buildZipBuffer(zipEntries)
  };
}

module.exports = {
  buildDocxBuffer,
  buildZipBuffer
};
