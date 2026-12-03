const { extractZipEntry } = require('../utils/zip');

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

function hasRunFlag(rPrXml, tag) {
  if (!rPrXml) return false;
  const m = rPrXml.match(new RegExp(`<w:${tag}(?:\\s*\\/>|\\s+w:val="([^"]+)")`, 'i'));
  if (!m) return false;
  return !m[1] || !/^(?:0|false|none)$/i.test(m[1].trim());
}

function readRawTextTokens(xml) {
  let out = '';
  const re = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s+[^>]*)?\/>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    if (m[1] !== undefined) out += decodeXmlEntities(m[1]);
    else if (m[0].startsWith('<w:tab')) out += '  ';
    else out += '\n';
  }
  return out;
}

function formatRunInline(runXml, { preserveInline = true, isHeading = false } = {}) {
  const raw = readRawTextTokens(runXml);
  if (!raw || !preserveInline) return raw;

  const rPrMatch = runXml.match(/<w:rPr[^>]*>([\s\S]*?)<\/w:rPr>/i);
  const rPr = rPrMatch ? rPrMatch[1] : '';

  const vertMatch = rPr.match(/<w:vertAlign\s+w:val="(superscript|subscript)"/i);
  const vert = vertMatch ? vertMatch[1].toLowerCase() : '';
  const bold = !isHeading && hasRunFlag(rPr, 'b');
  const italic = hasRunFlag(rPr, 'i');
  const strike = hasRunFlag(rPr, 'strike');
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
  let m;
  while ((m = runRe.exec(pXml)) !== null) {
    runs.push(formatRunInline(m[0], opts));
  }

  if (runs.length === 0) {
    return readRawTextTokens(pXml).trim();
  }

  // Merge adjacent identical markers created when Word splits a styled phrase across runs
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

  // Fallback for styled-by-hand headings without Heading1..4 style IDs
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

function tableXmlToMarkdown(tblXml) {
  const rows = [];
  const trRe = /<w:tr(?:\s+[^>]*)?>([\s\S]*?)<\/w:tr>/g;
  let trMatch;
  while ((trMatch = trRe.exec(tblXml)) !== null) {
    const isHeader = rows.length === 0 || /<w:tblHeader(?:\s*\/>|\s+[^>]*>)/i.test(trMatch[1]);
    const cells = [];
    const tcRe = /<w:tc(?:\s+[^>]*)?>([\s\S]*?)<\/w:tc>/g;
    let tcMatch;
    while ((tcMatch = tcRe.exec(trMatch[1])) !== null) {
      const cellLines = [];
      const pRe = /<w:p(?:\s+[^>]*)?>([\s\S]*?)<\/w:p>/g;
      let pMatch;
      while ((pMatch = pRe.exec(tcMatch[1])) !== null) {
        const t = extractParagraphText(pMatch[1], { preserveInline: true, isHeading: isHeader });
        if (t) cellLines.push(t);
      }
      cells.push(cellLines.join(' ').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim());
    }
    if (cells.length > 0) rows.push(cells);
  }

  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const pad = (row) => Array.from({ length: colCount }, (_, i) => row[i] || '');
  const header = pad(rows[0]);
  const sep = Array.from({ length: colCount }, () => '---');
  const body = rows.slice(1).map(pad);

  return [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`)
  ].join('\n');
}

function extractDocxToMarkdown(buffer) {
  const docXml = extractZipEntry(buffer, 'word/document.xml');
  if (!docXml) {
    throw new Error('Word 文件中未找到 word/document.xml 正文内容');
  }

  const bodyMatch = docXml.match(/<w:body[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch ? bodyMatch[1] : docXml;

  const blocks = [];
  const blockRe = /<w:tbl(?:\s+[^>]*)?>[\s\S]*?<\/w:tbl>|<w:p(?:\s+[^>]*)?>[\s\S]*?<\/w:p>/g;
  let m;

  while ((m = blockRe.exec(bodyXml)) !== null) {
    const chunk = m[0];
    if (chunk.startsWith('<w:tbl')) {
      const tbl = tableXmlToMarkdown(chunk);
      if (tbl) blocks.push(tbl);
      continue;
    }

    const hLevel = detectHeadingLevel(chunk);
    const text = extractParagraphText(chunk, { preserveInline: true, isHeading: hLevel > 0 });
    if (!text) continue;

    // Skip metadata subtitle lines generated by previous MiaoTie DOCX exports
    if (/^生成时间：.+?\|\s*约\s*[\d,]+\s*字/.test(text)) continue;

    if (hLevel > 0 && text.length <= 80 && !text.startsWith('#')) {
      blocks.push(`${'#'.repeat(hLevel)} ${text}`);
    } else if (/^(?:\*\*)?☑(?:\*\*)?\s+/.test(text)) {
      const body = text.replace(/^(?:\*\*)?☑(?:\*\*)?\s+/, '').replace(/^~~([\s\S]+)~~$/, '$1').trim();
      blocks.push(`- [x] ${body}`);
    } else if (/^(?:\*\*)?☐(?:\*\*)?\s+/.test(text)) {
      blocks.push(`- [ ] ${text.replace(/^(?:\*\*)?☐(?:\*\*)?\s+/, '').trim()}`);
    } else if (/^(?:\*\*)?•(?:\*\*)?\s+/.test(text)) {
      blocks.push(`- ${text.replace(/^(?:\*\*)?•(?:\*\*)?\s+/, '').trim()}`);
    } else {
      blocks.push(text);
    }
  }

  return blocks.join('\n\n').trim();
}

module.exports = {
  extractZipEntry,
  extractDocxToMarkdown
};
