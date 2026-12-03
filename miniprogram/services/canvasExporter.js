const { APP_SHORT_NAME, resolveThemePreset } = require('../core/config');
const { detectDialogueTurns } = require('../core/dialogue');
const { formatDateTime, extractDisplayTitle, stripLeadingMatchingHeading } = require('../core/filename');
const { splitPipeRow, normalizeCommonLatex } = require('../core/markdown');
const { encodeUtf8, concatBytes } = require('../core/bytes');

const FONT_SANS = 'sans-serif';
const FONT_MONO = 'monospace';

const ROLE_COLORS = {
  user: { bg: '#f4fcf7', border: '#c8edd8', accent: '#07c160', speaker: '#067a3c' },
  ai: { bg: '#f8fafc', border: '#e2e8f0', accent: '#2563eb', speaker: '#1d4ed8' },
  third: { bg: '#fffbf5', border: '#f3e2c7', accent: '#d97706', speaker: '#b45309' },
  note: { bg: '#fafafa', border: '#e5e7eb', accent: '#94a3b8', speaker: '#334155' }
};

const MAX_PNG_CSS_HEIGHT = 4000;

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function cleanInlineSyntax(raw) {
  return String(raw || '')
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, f) => normalizeCommonLatex(f, { htmlMode: false }))
    .replace(/\$([^$\n]+?)\$/g, (_, f) => normalizeCommonLatex(f, { htmlMode: false }))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');
}

function wrapLine(ctx, text, maxWidth) {
  const str = String(text || '');
  if (!str) return [''];
  const safeMax = Math.max(24, maxWidth);
  const lines = [];
  let current = '';

  for (const ch of str) {
    const next = current + ch;
    if (ctx.measureText(next).width > safeMax && current) {
      lines.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function parseMarkdownBlocks(rawText) {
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

    if (/^`{3,}/.test(trimmed)) {
      const lang = trimmed.replace(/^`{3,}/, '').trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^`{3,}\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, text: codeLines.join('\n') });
      continue;
    }

    if (trimmed.startsWith('$$')) {
      const exprLines = [];
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        exprLines.push(trimmed.slice(2, -2).trim());
        i += 1;
      } else {
        exprLines.push(trimmed.slice(2).trim());
        i += 1;
        while (i < lines.length && !lines[i].trim().endsWith('$$')) {
          exprLines.push(lines[i].trim());
          i += 1;
        }
        if (i < lines.length) {
          exprLines.push(lines[i].trim().slice(0, -2).trim());
          i += 1;
        }
      }
      blocks.push({ type: 'formula', text: normalizeCommonLatex(exprLines.filter(Boolean).join(' '), { htmlMode: false }) });
      continue;
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      blocks.push({ type: 'heading', level: hMatch[1].length, text: cleanInlineSyntax(hMatch[2]) });
      i += 1;
      continue;
    }

    // Markdown 管道表格
    if (trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(lines[i + 1].trim())) {
      const headers = splitPipeRow(trimmed).map(cleanInlineSyntax);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitPipeRow(lines[i].trim()).map(cleanInlineSyntax));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    if (trimmed.startsWith('>')) {
      const qLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(cleanInlineSyntax(lines[i].trim().replace(/^>\s?/, '')));
        i += 1;
      }
      blocks.push({ type: 'quote', text: qLines.join('\n') });
      continue;
    }

    const taskMatch = trimmed.match(/^[-*•]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const mark = taskMatch[1].toLowerCase() === 'x' ? '☑' : '☐';
      blocks.push({ type: 'listItem', text: `${mark}  ${cleanInlineSyntax(taskMatch[2])}` });
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      blocks.push({ type: 'listItem', text: `•  ${cleanInlineSyntax(trimmed.replace(/^[-*•]\s+/, ''))}` });
      i += 1;
      continue;
    }

    if (/^\d+[.)、]\s+/.test(trimmed)) {
      blocks.push({ type: 'listItem', text: cleanInlineSyntax(trimmed) });
      i += 1;
      continue;
    }

    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (!cur || /^`{3,}|^#{1,4}\s+|^>|^\$\$|^(?:---+|\*\*\*+|___+)$|^[-*•]\s+|^\d+[.)、]\s+/.test(cur)) {
        break;
      }
      if (cur.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(lines[i + 1].trim())) {
        break;
      }
      paraLines.push(cleanInlineSyntax(cur));
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}

// 纯 Uint8Array 组装标准 PDF 1.4 文档（不依赖 TextEncoder / atob）
function buildPdfFromJpegPages(pages, pageWidthPt, pageHeightPt) {
  const chunks = [];
  const offsets = [0];
  let byteLen = 0;

  function pushBytes(arr) {
    chunks.push(arr);
    byteLen += arr.length;
  }

  function pushStr(str) {
    pushBytes(encodeUtf8(str));
  }

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const totalPages = pages.length;
  const pageIds = [];
  for (let i = 0; i < totalPages; i += 1) {
    pageIds.push(3 + i * 3);
  }

  function startObj(id) {
    offsets[id] = byteLen;
    pushStr(`${id} 0 obj\n`);
  }

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`);

  const wStr = pageWidthPt.toFixed(2);
  const hStr = pageHeightPt.toFixed(2);

  for (let i = 0; i < totalPages; i += 1) {
    const page = pages[i];
    const pageId = 3 + i * 3;
    const imgId = pageId + 1;
    const contentId = pageId + 2;
    const imgName = `/Im${i + 1}`;

    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wStr} ${hStr}] ` +
      `/Resources << /XObject << ${imgName} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${page.pxWidth} /Height ${page.pxHeight} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(page.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    const drawCmd = `q\n${wStr} 0 0 ${hStr} 0 0 cm\n${imgName} Do\nQ\n`;
    const drawBytes = encodeUtf8(drawCmd);
    startObj(contentId);
    pushStr(`<< /Length ${drawBytes.length} >>\nstream\n`);
    pushBytes(drawBytes);
    pushStr('endstream\nendobj\n');
  }

  const xrefStart = byteLen;
  const objCount = 3 + totalPages * 3;
  pushStr(`xref\n0 ${objCount}\n0000000000 65535 f \n`);
  for (let id = 1; id < objCount; id += 1) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(`trailer\n<< /Size ${objCount} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
  return concatBytes(chunks);
}

function loadCanvasImage(canvas, src) {
  return new Promise((resolve) => {
    try {
      const img = canvas.createImage();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

function measureLayout(ctx, payload, loadedImages, profile, theme, settings) {
  const fontScaleMap = { small: 0.9, normal: 1.0, large: 1.14 };
  const scale = fontScaleMap[settings.fontScale] || 1.0;
  const baseFont = Math.round(profile.baseFont * scale);
  const lineH = Math.round(baseFont * 1.62);
  const contentW = profile.width - profile.padX * 2;

  const rawText = String(payload.text || '').replace(/\r\n?/g, '\n').trim();
  const title = payload.title || extractDisplayTitle(rawText, loadedImages.length ? '图片文档' : '长文文档');
  const turns = settings.detectDialogue !== false ? detectDialogueTurns(rawText) : null;
  const bodyText = turns ? rawText : stripLeadingMatchingHeading(rawText, title);

  const items = [];

  // 版头项
  const titleFontSize = Math.round(baseFont * 1.5);
  ctx.font = `700 ${titleFontSize}px ${FONT_SANS}`;
  const titleLines = wrapLine(ctx, title, contentW);
  const titleLineH = Math.round(titleFontSize * 1.32);
  const metaExtra = settings.showDocMeta ? 26 : 0;
  items.push({
    kind: 'header',
    titleLines,
    titleFontSize,
    titleLineH,
    metaText: settings.showDocMeta ? `${formatDateTime(new Date()).full}  ·  ${theme.name}` : '',
    height: titleLines.length * titleLineH + metaExtra + 22
  });

  if (turns && turns.length > 0) {
    for (const turn of turns) {
      const cardPadX = 14;
      const cardPadY = 12;
      const innerW = contentW - cardPadX * 2 - 4;
      ctx.font = `400 ${baseFont}px ${FONT_SANS}`;
      const bodyLines = [];
      for (const rawLine of turn.text.split('\n')) {
        bodyLines.push(...wrapLine(ctx, cleanInlineSyntax(rawLine), innerW));
      }
      const headerH = 22;
      const h = cardPadY * 2 + headerH + bodyLines.length * lineH + 6;
      items.push({
        kind: 'dialogue',
        turn,
        bodyLines,
        cardPadX,
        cardPadY,
        headerH,
        baseFont,
        lineH,
        height: h + 10
      });
    }
  } else if (bodyText) {
    const blocks = parseMarkdownBlocks(bodyText);
    for (const block of blocks) {
      if (block.type === 'heading') {
        const sizeMap = { 1: 1.35, 2: 1.22, 3: 1.12, 4: 1.05 };
        const hSize = Math.round(baseFont * (sizeMap[block.level] || 1.1));
        const hLine = Math.round(hSize * 1.38);
        ctx.font = `700 ${hSize}px ${FONT_SANS}`;
        const wrapped = wrapLine(ctx, block.text, contentW);
        items.push({
          kind: 'heading',
          level: block.level,
          lines: wrapped,
          fontSize: hSize,
          lineH: hLine,
          height: wrapped.length * hLine + 16
        });
      } else if (block.type === 'code' || block.type === 'formula') {
        const codeFont = Math.max(11, Math.round(baseFont * 0.88));
        const codeLineH = Math.round(codeFont * 1.55);
        ctx.font = `400 ${codeFont}px ${FONT_MONO}`;
        const wrapped = [];
        for (const l of block.text.split('\n')) {
          wrapped.push(...wrapLine(ctx, l, contentW - 24));
        }
        items.push({
          kind: block.type,
          lines: wrapped,
          fontSize: codeFont,
          lineH: codeLineH,
          height: wrapped.length * codeLineH + 28
        });
      } else if (block.type === 'quote') {
        ctx.font = `400 ${baseFont}px ${FONT_SANS}`;
        const wrapped = [];
        for (const l of block.text.split('\n')) {
          wrapped.push(...wrapLine(ctx, l, contentW - 26));
        }
        items.push({
          kind: 'quote',
          lines: wrapped,
          fontSize: baseFont,
          lineH,
          height: wrapped.length * lineH + 22
        });
      } else if (block.type === 'hr') {
        items.push({ kind: 'hr', height: 22 });
      } else if (block.type === 'table') {
        const colCount = Math.max(1, block.headers.length);
        const colW = contentW / colCount;
        const cellFont = Math.max(11, Math.round(baseFont * 0.88));
        const cellLineH = Math.round(cellFont * 1.42);
        ctx.font = `400 ${cellFont}px ${FONT_SANS}`;
        const allRows = [block.headers, ...block.rows].map((row, rIdx) => {
          const cells = Array.from({ length: colCount }, (_, cIdx) => wrapLine(ctx, row[cIdx] || '', colW - 12));
          const maxLines = Math.max(1, ...cells.map((c) => c.length));
          return { isHead: rIdx === 0, cells, rowH: maxLines * cellLineH + 14 };
        });
        const totalH = allRows.reduce((acc, r) => acc + r.rowH, 0);
        items.push({
          kind: 'table',
          rows: allRows,
          colW,
          cellFont,
          cellLineH,
          height: totalH + 16
        });
      } else {
        ctx.font = `400 ${baseFont}px ${FONT_SANS}`;
        const wrapped = [];
        for (const l of block.text.split('\n')) {
          wrapped.push(...wrapLine(ctx, l, contentW));
        }
        items.push({
          kind: block.type === 'listItem' ? 'listItem' : 'paragraph',
          lines: wrapped,
          fontSize: baseFont,
          lineH,
          height: wrapped.length * lineH + (block.type === 'listItem' ? 6 : 12)
        });
      }
    }
  }

  for (const imgInfo of loadedImages) {
    if (!imgInfo || !imgInfo.img) continue;
    const natW = imgInfo.img.width || 800;
    const natH = imgInfo.img.height || 500;
    const drawW = Math.min(contentW, natW);
    const maxImgH = Math.round(profile.maxImgHeight || 420);
    const rawH = Math.round((drawW * natH) / natW);
    const drawH = Math.min(rawH, maxImgH);
    const finalW = rawH > maxImgH ? Math.round((drawH * natW) / natH) : drawW;
    const capH = imgInfo.caption ? 24 : 0;
    items.push({
      kind: 'image',
      img: imgInfo.img,
      drawW: finalW,
      drawH,
      caption: imgInfo.caption || '',
      height: drawH + capH + 18
    });
  }

  return { title, items, contentW, baseFont };
}

function drawWatermark(ctx, width, height, watermarkText) {
  const wm = String(watermarkText || '').trim();
  if (!wm) return;
  ctx.save();
  ctx.fillStyle = 'rgba(100, 116, 139, 0.11)';
  ctx.font = `600 18px ${FONT_SANS}`;
  ctx.translate(width / 2, height / 2);
  ctx.rotate((-24 * Math.PI) / 180);
  for (let y = -height; y <= height; y += 140) {
    for (let x = -width; x <= width; x += 220) {
      ctx.fillText(wm, x, y);
    }
  }
  ctx.restore();
}

function drawItem(ctx, item, x, y, contentW, theme) {
  ctx.textBaseline = 'top';

  if (item.kind === 'header') {
    ctx.fillStyle = theme.heading || theme.text;
    ctx.font = `700 ${item.titleFontSize}px ${FONT_SANS}`;
    let cy = y;
    for (const line of item.titleLines) {
      ctx.fillText(line, x, cy);
      cy += item.titleLineH;
    }
    if (item.metaText) {
      ctx.fillStyle = theme.muted || '#6b7280';
      ctx.font = `400 11px ${FONT_SANS}`;
      ctx.fillText(item.metaText, x, cy + 4);
      cy += 24;
    }
    ctx.strokeStyle = theme.rule || '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, cy + 10);
    ctx.lineTo(x + contentW, cy + 10);
    ctx.stroke();
    return;
  }

  if (item.kind === 'dialogue') {
    const palette = ROLE_COLORS[item.turn.role] || ROLE_COLORS.note;
    const cardH = item.height - 10;
    roundRectPath(ctx, x, y, contentW, cardH, 10);
    ctx.fillStyle = palette.bg;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 左侧色条
    roundRectPath(ctx, x, y, 4, cardH, 2);
    ctx.fillStyle = palette.accent;
    ctx.fill();

    ctx.fillStyle = palette.speaker;
    ctx.font = `700 12px ${FONT_SANS}`;
    const speakerLabel = item.turn.time ? `${item.turn.speaker}  ${item.turn.time}` : item.turn.speaker;
    ctx.fillText(speakerLabel, x + item.cardPadX, y + item.cardPadY);

    ctx.fillStyle = theme.text || '#111827';
    ctx.font = `400 ${item.baseFont}px ${FONT_SANS}`;
    let cy = y + item.cardPadY + item.headerH;
    for (const line of item.bodyLines) {
      ctx.fillText(line, x + item.cardPadX, cy);
      cy += item.lineH;
    }
    return;
  }

  if (item.kind === 'heading') {
    ctx.fillStyle = theme.heading || theme.text;
    ctx.font = `700 ${item.fontSize}px ${FONT_SANS}`;
    let cy = y + 6;
    for (const line of item.lines) {
      ctx.fillText(line, x, cy);
      cy += item.lineH;
    }
    return;
  }

  if (item.kind === 'code' || item.kind === 'formula') {
    const boxH = item.height - 10;
    roundRectPath(ctx, x, y, contentW, boxH, 8);
    ctx.fillStyle = theme.codeBg || '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = theme.rule || '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = theme.text || '#111827';
    ctx.font = `400 ${item.fontSize}px ${FONT_MONO}`;
    let cy = y + 9;
    for (const line of item.lines) {
      ctx.fillText(line, x + 12, cy);
      cy += item.lineH;
    }
    return;
  }

  if (item.kind === 'quote') {
    const boxH = item.height - 8;
    roundRectPath(ctx, x, y, contentW, boxH, 6);
    ctx.fillStyle = theme.accentSoft || '#f3f4f6';
    ctx.fill();
    ctx.fillStyle = theme.accent || '#0071e3';
    ctx.fillRect(x, y, 3.5, boxH);

    ctx.fillStyle = theme.muted || '#4b5563';
    ctx.font = `400 ${item.fontSize}px ${FONT_SANS}`;
    let cy = y + 7;
    for (const line of item.lines) {
      ctx.fillText(line, x + 14, cy);
      cy += item.lineH;
    }
    return;
  }

  if (item.kind === 'hr') {
    ctx.strokeStyle = theme.rule || '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 10);
    ctx.lineTo(x + contentW, y + 10);
    ctx.stroke();
    return;
  }

  if (item.kind === 'table') {
    let cy = y;
    for (const row of item.rows) {
      if (row.isHead) {
        ctx.fillStyle = theme.tableHeadBg || '#f3f4f6';
        ctx.fillRect(x, cy, contentW, row.rowH);
      }
      ctx.strokeStyle = theme.rule || '#e5e7eb';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(x, cy, contentW, row.rowH);

      row.cells.forEach((cellLines, cIdx) => {
        const cx = x + cIdx * item.colW;
        if (cIdx > 0) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx, cy + row.rowH);
          ctx.stroke();
        }
        ctx.fillStyle = row.isHead ? (theme.tableHeadText || theme.heading || '#111827') : (theme.text || '#111827');
        ctx.font = `${row.isHead ? '700' : '400'} ${item.cellFont}px ${FONT_SANS}`;
        let ty = cy + 7;
        for (const cl of cellLines) {
          ctx.fillText(cl, cx + 6, ty);
          ty += item.cellLineH;
        }
      });
      cy += row.rowH;
    }
    return;
  }

  if (item.kind === 'image') {
    const imgX = x + Math.max(0, (contentW - item.drawW) / 2);
    ctx.drawImage(item.img, imgX, y, item.drawW, item.drawH);
    if (item.caption) {
      ctx.fillStyle = theme.muted || '#6b7280';
      ctx.font = `400 11px ${FONT_SANS}`;
      const capW = ctx.measureText(item.caption).width;
      ctx.fillText(item.caption, x + Math.max(0, (contentW - capW) / 2), y + item.drawH + 6);
    }
    return;
  }

  // paragraph / listItem
  ctx.fillStyle = theme.text || '#111827';
  ctx.font = `400 ${item.fontSize}px ${FONT_SANS}`;
  let cy = y;
  for (const line of item.lines) {
    ctx.fillText(line, x, cy);
    cy += item.lineH;
  }
}

function canvasToTempFile(canvas, opts) {
  return new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvas,
      ...opts,
      success: (res) => resolve(res.tempFilePath),
      fail: (err) => reject(new Error(err?.errMsg || '画布导出失败'))
    });
  });
}

async function renderToPngFile(canvas, payload, settings, destPath) {
  const theme = resolveThemePreset(settings.theme);
  const isA4 = settings.pdfStyle === 'a4';
  const profile = {
    width: isA4 ? 680 : 420,
    padX: isA4 ? 38 : 24,
    padTop: 32,
    padBottom: 42,
    baseFont: isA4 ? 14 : 13,
    maxImgHeight: 560
  };
  const dpr = 2;
  const ctx = canvas.getContext('2d');

  const loadedImages = [];
  for (const imgItem of payload.images || []) {
    const src = typeof imgItem === 'string' ? imgItem : imgItem.src;
    if (!src) continue;
    const loaded = await loadCanvasImage(canvas, src);
    if (loaded) loadedImages.push({ img: loaded, caption: imgItem.caption || '' });
  }

  const layout = measureLayout(ctx, payload, loadedImages, profile, theme, settings);
  const bodyHeight = layout.items.reduce((acc, item) => acc + item.height, 0);
  const totalHeight = Math.min(MAX_PNG_CSS_HEIGHT, Math.max(240, profile.padTop + bodyHeight + profile.padBottom));

  canvas.width = profile.width * dpr;
  canvas.height = totalHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = theme.paper || '#ffffff';
  ctx.fillRect(0, 0, profile.width, totalHeight);

  let y = profile.padTop;
  for (const item of layout.items) {
    if (y + item.height > totalHeight - 28) break;
    drawItem(ctx, item, profile.padX, y, layout.contentW, theme);
    y += item.height;
  }

  drawWatermark(ctx, profile.width, totalHeight, settings.watermarkText);

  ctx.fillStyle = theme.muted || '#9ca3af';
  ctx.font = `400 11px ${FONT_SANS}`;
  const stamp = APP_SHORT_NAME;
  const stampW = ctx.measureText(stamp).width;
  ctx.fillText(stamp, (profile.width - stampW) / 2, totalHeight - 24);

  const tempPath = await canvasToTempFile(canvas, {
    fileType: 'png',
    destWidth: canvas.width,
    destHeight: canvas.height
  });

  const fs = wx.getFileSystemManager();
  fs.copyFileSync(tempPath, destPath);
  const stat = fs.statSync(destPath);
  return {
    title: layout.title,
    sizeBytes: stat.size || 0,
    pageCount: 1,
    clipped: profile.padTop + bodyHeight + profile.padBottom > MAX_PNG_CSS_HEIGHT
  };
}

async function renderToPdfFile(canvas, payload, settings, destPath) {
  const theme = resolveThemePreset(settings.theme);
  const isA4 = settings.pdfStyle === 'a4';
  const profile = isA4
    ? { width: 595, height: 842, padX: 44, padTop: 44, padBottom: 46, baseFont: 13.5, maxImgHeight: 460 }
    : { width: 390, height: 640, padX: 24, padTop: 32, padBottom: 38, baseFont: 13, maxImgHeight: 340 };
  const dpr = 2;
  const ctx = canvas.getContext('2d');

  const loadedImages = [];
  for (const imgItem of payload.images || []) {
    const src = typeof imgItem === 'string' ? imgItem : imgItem.src;
    if (!src) continue;
    const loaded = await loadCanvasImage(canvas, src);
    if (loaded) loadedImages.push({ img: loaded, caption: imgItem.caption || '' });
  }

  const layout = measureLayout(ctx, payload, loadedImages, profile, theme, settings);
  const maxBodyH = profile.height - profile.padTop - profile.padBottom;

  // 按页切分绘制项
  const pagesItems = [];
  let currentPage = [];
  let usedH = 0;

  for (const item of layout.items) {
    if (usedH > 0 && usedH + item.height > maxBodyH) {
      pagesItems.push(currentPage);
      currentPage = [];
      usedH = 0;
    }
    currentPage.push(item);
    usedH += item.height;
  }
  if (currentPage.length > 0 || pagesItems.length === 0) {
    pagesItems.push(currentPage);
  }

  const fs = wx.getFileSystemManager();
  const jpegPages = [];

  canvas.width = profile.width * dpr;
  canvas.height = profile.height * dpr;

  for (let pIdx = 0; pIdx < pagesItems.length; pIdx += 1) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = theme.paper || '#ffffff';
    ctx.fillRect(0, 0, profile.width, profile.height);

    // 可选页眉
    if (settings.headerText && pIdx > 0) {
      ctx.fillStyle = theme.muted || '#94a3b8';
      ctx.font = `400 10px ${FONT_SANS}`;
      const hw = ctx.measureText(settings.headerText).width;
      ctx.fillText(settings.headerText, (profile.width - hw) / 2, 14);
    }

    let y = profile.padTop;
    for (const item of pagesItems[pIdx]) {
      drawItem(ctx, item, profile.padX, y, layout.contentW, theme);
      y += item.height;
    }

    drawWatermark(ctx, profile.width, profile.height, settings.watermarkText);

    // 页脚页码
    ctx.fillStyle = theme.muted || '#9ca3af';
    ctx.font = `400 10.5px ${FONT_SANS}`;
    const footerText = `第 ${pIdx + 1} / ${pagesItems.length} 页  ·  ${APP_SHORT_NAME}`;
    const fw = ctx.measureText(footerText).width;
    ctx.fillText(footerText, (profile.width - fw) / 2, profile.height - 24);

    const jpgPath = await canvasToTempFile(canvas, {
      fileType: 'jpg',
      quality: 0.88,
      destWidth: canvas.width,
      destHeight: canvas.height
    });

    const rawBuf = fs.readFileSync(jpgPath);
    jpegPages.push({
      pxWidth: canvas.width,
      pxHeight: canvas.height,
      jpegBytes: new Uint8Array(rawBuf)
    });
  }

  const pdfBytes = buildPdfFromJpegPages(jpegPages, profile.width, profile.height);
  const ab = pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength);
  fs.writeFileSync(destPath, ab);
  const stat = fs.statSync(destPath);
  return {
    title: layout.title,
    sizeBytes: stat.size || pdfBytes.length,
    pageCount: pagesItems.length
  };
}

module.exports = {
  buildPdfFromJpegPages,
  parseMarkdownBlocks,
  renderToPngFile,
  renderToPdfFile
};
