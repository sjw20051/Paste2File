/**
 * 模块名称：纯原生零依赖 Word (.docx) 文档读取与 Markdown 还原解析器
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：完全基于 Node.js 内置 zlib 模块解析标准 .docx (ZIP/OOXML) 归档中的 word/document.xml，
 *           提取多级标题、正文段落、表格与列表并还原为结构化 Markdown 文本，供用户二次编辑与再排版。
 */

const zlib = require('zlib');

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

/**
 * 从标准 ZIP Buffer 中提取指定条目内容（支持 Deflate 与 Store 两种常见压缩方式）
 */
function extractZipEntry(buffer, targetName) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('无效的 Word (.docx) 文件格式');
  }

  // 优先解析 Central Directory（兼容带 Data Descriptor 的标准 Word/WPS 文档）
  let eocdOffset = -1;
  const searchStart = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= searchStart; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('无法定位 .docx 归档目录，文件可能已损坏');
  }

  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  let pos = centralDirOffset;
  const end = Math.min(buffer.length, centralDirOffset + centralDirSize);

  while (pos + 46 <= end && buffer.readUInt32LE(pos) === 0x02014b50) {
    const method = buffer.readUInt16LE(pos + 10);
    const compSize = buffer.readUInt32LE(pos + 20);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.slice(pos + 46, pos + 46 + nameLen).toString('utf8');

    if (name === targetName) {
      if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error('Word 内部条目偏移异常');
      }
      const lNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const lExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      const rawSlice = buffer.slice(dataStart, dataStart + compSize);
      if (method === 0) return rawSlice.toString('utf8');
      if (method === 8) return zlib.inflateRawSync(rawSlice).toString('utf8');
      throw new Error(`不支持的压缩方式：${method}`);
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return '';
}

function isXmlFlagEnabled(rPrXml, tagName) {
  if (!rPrXml) return false;
  const re = new RegExp(`<w:${tagName}(?:\\s*\\/>|\\s+w:val="([^"]+)")`, 'i');
  const m = rPrXml.match(re);
  if (!m) return false;
  if (!m[1]) return true;
  return !/^(?:0|false|none)$/i.test(m[1].trim());
}

function extractRunInlineText(runXml, { preserveInline = true, isHeading = false } = {}) {
  const rPrMatch = runXml.match(/<w:rPr[^>]*>([\s\S]*?)<\/w:rPr>/i);
  const rPr = rPrMatch ? rPrMatch[1] : '';

  let raw = '';
  const innerRe = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s+[^>]*)?\/>/g;
  let m = innerRe.exec(runXml);
  while (m) {
    if (m[1] !== undefined) raw += decodeXmlEntities(m[1]);
    else if (m[0].startsWith('<w:tab')) raw += '  ';
    else raw += '\n';
    m = innerRe.exec(runXml);
  }
  if (!raw || !preserveInline) return raw;

  const vertMatch = rPr.match(/<w:vertAlign\s+w:val="(superscript|subscript)"/i);
  const vert = vertMatch ? vertMatch[1].toLowerCase() : '';
  const bold = !isHeading && isXmlFlagEnabled(rPr, 'b');
  const italic = isXmlFlagEnabled(rPr, 'i');
  const strike = isXmlFlagEnabled(rPr, 'strike');
  const highlight = /<w:highlight\s+w:val="(?!none)[^"]+"/i.test(rPr);

  const lead = raw.match(/^\s*/)[0];
  const trail = raw.match(/\s*$/)[0];
  let core = raw.trim();
  if (!core) return raw;

  if (vert === 'superscript') {
    core = `^${core}^`;
  } else if (vert === 'subscript') {
    core = `~${core}~`;
  } else {
    if (strike) core = `~~${core}~~`;
    if (italic) core = `*${core}*`;
    if (bold) core = `**${core}**`;
    if (highlight) core = `==${core}==`;
  }
  return `${lead}${core}${trail}`;
}

function extractParagraphText(pXml, opts = {}) {
  const runs = [];
  const runRe = /<w:r(?:\s+[^>]*)?>[\s\S]*?<\/w:r>/g;
  let match = runRe.exec(pXml);
  while (match) {
    runs.push(extractRunInlineText(match[0], opts));
    match = runRe.exec(pXml);
  }

  if (runs.length === 0) {
    let fallback = '';
    const tokenRe = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s+[^>]*)?\/>/g;
    let m = tokenRe.exec(pXml);
    while (m) {
      if (m[1] !== undefined) fallback += decodeXmlEntities(m[1]);
      else if (m[0].startsWith('<w:tab')) fallback += '  ';
      else fallback += '\n';
      m = tokenRe.exec(pXml);
    }
    return fallback.trim();
  }

  // 合并相邻同类标记（避免拆分的 run 出现 **a****b** 或 *R**S*）
  return runs
    .join('')
    .replace(/\*\*\*\*/g, '')
    .replace(/~~~~/g, '')
    .replace(/====/g, '')
    .trim();
}

function detectHeadingLevel(pXml) {
  const styleMatch = pXml.match(/<w:pStyle\s+w:val="([^"]+)"/i);
  if (styleMatch) {
    const val = styleMatch[1];
    const hNum = val.match(/(?:Heading|标题)\s*([1-4])/i);
    if (hNum) return Number(hNum[1]);
    if (/^Title$/i.test(val)) return 1;
  }

  // 兼容无样式名但设置了粗体大字号的段落（如自研引擎导出的标题）
  const hasBold = /<w:b(?:\s*\/>|\s+w:val="(?:1|true)")/i.test(pXml);
  const szMatch = pXml.match(/<w:sz\s+w:val="(\d+)"/i);
  if (hasBold && szMatch) {
    const halfPt = Number(szMatch[1]);
    if (halfPt >= 34) return 1;
    if (halfPt >= 28) return 2;
    if (halfPt >= 25) return 3;
  }
  return 0;
}

function convertTableXmlToMarkdown(tblXml) {
  const rows = [];
  const trRe = /<w:tr(?:\s+[^>]*)?>([\s\S]*?)<\/w:tr>/g;
  let trMatch = trRe.exec(tblXml);
  while (trMatch) {
    const isHeaderRow = rows.length === 0 || /<w:tblHeader(?:\s*\/>|\s+[^>]*>)/i.test(trMatch[1]);
    const cells = [];
    const tcRe = /<w:tc(?:\s+[^>]*)?>([\s\S]*?)<\/w:tc>/g;
    let tcMatch = tcRe.exec(trMatch[1]);
    while (tcMatch) {
      const pTexts = [];
      const pRe = /<w:p(?:\s+[^>]*)?>([\s\S]*?)<\/w:p>/g;
      let pMatch = pRe.exec(tcMatch[1]);
      while (pMatch) {
        const t = extractParagraphText(pMatch[1], { preserveInline: true, isHeading: isHeaderRow });
        if (t) pTexts.push(t);
        pMatch = pRe.exec(tcMatch[1]);
      }
      cells.push(pTexts.join(' ').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim());
      tcMatch = tcRe.exec(trMatch[1]);
    }
    if (cells.length > 0) rows.push(cells);
    trMatch = trRe.exec(tblXml);
  }

  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const normalize = (row) => Array.from({ length: colCount }, (_, i) => row[i] || '');
  const header = normalize(rows[0]);
  const sep = Array.from({ length: colCount }, () => '---');
  const body = rows.slice(1).map(normalize);

  return [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`)
  ].join('\n');
}

/**
 * 解析 .docx Buffer，返回干净的结构化 Markdown 文本
 */
function extractDocxToMarkdown(buffer) {
  const docXml = extractZipEntry(buffer, 'word/document.xml');
  if (!docXml) {
    throw new Error('Word 文件中未找到 word/document.xml 正文内容');
  }

  const bodyMatch = docXml.match(/<w:body[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch ? bodyMatch[1] : docXml;

  // 按顶层顺序扫描表格与段落（避免重复解析表格内段落）
  const blocks = [];
  const tokenRe = /<w:tbl(?:\s+[^>]*)?>[\s\S]*?<\/w:tbl>|<w:p(?:\s+[^>]*)?>[\s\S]*?<\/w:p>/g;
  let match = tokenRe.exec(bodyXml);

  while (match) {
    const chunk = match[0];
    if (chunk.startsWith('<w:tbl')) {
      const mdTable = convertTableXmlToMarkdown(chunk);
      if (mdTable) blocks.push(mdTable);
    } else {
      const hLevel = detectHeadingLevel(chunk);
      const text = extractParagraphText(chunk, { preserveInline: true, isHeading: hLevel > 0 });
      if (text) {
        // 跳过秒贴自动生成的元信息副行，避免二次导入时重复堆叠
        if (/^生成时间：.+?\|\s*约\s*[\d,]+\s*字/.test(text)) {
          match = tokenRe.exec(bodyXml);
          continue;
        }
        if (hLevel > 0 && text.length <= 80 && !text.startsWith('#')) {
          blocks.push(`${'#'.repeat(hLevel)} ${text}`);
        } else if (/^(?:\*\*)?☑(?:\*\*)?\s+/.test(text)) {
          const body = text.replace(/^(?:\*\*)?☑(?:\*\*)?\s+/, '').replace(/^~~([\s\S]+)~~$/, '$1').trim();
          blocks.push(`- [x] ${body}`);
        } else if (/^(?:\*\*)?☐(?:\*\*)?\s+/.test(text)) {
          const body = text.replace(/^(?:\*\*)?☐(?:\*\*)?\s+/, '').trim();
          blocks.push(`- [ ] ${body}`);
        } else if (/^(?:\*\*)?•(?:\*\*)?\s+/.test(text)) {
          blocks.push(`- ${text.replace(/^(?:\*\*)?•(?:\*\*)?\s+/, '').trim()}`);
        } else {
          blocks.push(text);
        }
      }
    }
    match = tokenRe.exec(bodyXml);
  }

  return blocks.join('\n\n').trim();
}

module.exports = {
  extractZipEntry,
  extractDocxToMarkdown
};
