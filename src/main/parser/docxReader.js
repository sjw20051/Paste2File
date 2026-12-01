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

function extractParagraphText(pXml) {
  let out = '';
  const tokenRe = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s+[^>]*)?\/>/g;
  let match = tokenRe.exec(pXml);
  while (match) {
    if (match[1] !== undefined) {
      out += decodeXmlEntities(match[1]);
    } else if (match[0].startsWith('<w:tab')) {
      out += '  ';
    } else {
      out += '\n';
    }
    match = tokenRe.exec(pXml);
  }
  return out.trim();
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
    const cells = [];
    const tcRe = /<w:tc(?:\s+[^>]*)?>([\s\S]*?)<\/w:tc>/g;
    let tcMatch = tcRe.exec(trMatch[1]);
    while (tcMatch) {
      const pTexts = [];
      const pRe = /<w:p(?:\s+[^>]*)?>([\s\S]*?)<\/w:p>/g;
      let pMatch = pRe.exec(tcMatch[1]);
      while (pMatch) {
        const t = extractParagraphText(pMatch[1]);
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
      const text = extractParagraphText(chunk);
      if (text) {
        // 跳过秒贴自动生成的元信息副行，避免二次导入时重复堆叠
        if (/^生成时间：.+?\|\s*约\s*[\d,]+\s*字/.test(text)) {
          match = tokenRe.exec(bodyXml);
          continue;
        }
        const hLevel = detectHeadingLevel(chunk);
        if (hLevel > 0 && text.length <= 80 && !text.startsWith('#')) {
          blocks.push(`${'#'.repeat(hLevel)} ${text}`);
        } else if (text.startsWith('☑ ')) {
          blocks.push(`- [x] ${text.slice(2).trim()}`);
        } else if (text.startsWith('☐ ')) {
          blocks.push(`- [ ] ${text.slice(2).trim()}`);
        } else if (text.startsWith('•  ') || text.startsWith('• ')) {
          blocks.push(`- ${text.replace(/^•\s+/, '')}`);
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
