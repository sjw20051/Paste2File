(function (globalScope) {
  const FONT_SANS = '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const FONT_MONO = '"SF Mono", Menlo, Consolas, "Courier New", monospace';

  const ROLE_COLORS = {
    user: { bg: '#f4fcf7', border: '#c8edd8', accent: '#07c160', speaker: '#067a3c' },
    ai: { bg: '#f8fafc', border: '#e2e8f0', accent: '#3b82f6', speaker: '#1d4ed8' },
    third: { bg: '#fffbf5', border: '#f3e2c7', accent: '#f59e0b', speaker: '#b45309' },
    note: { bg: '#fafafa', border: '#e5e7eb', accent: '#94a3b8', speaker: '#334155' }
  };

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

  function loadImageElement(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function base64ToUint8Array(base64) {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function buildPdfFromJpegPages(pages, pageWidthPt, pageHeightPt) {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let byteLen = 0;

    function pushBytes(arr) {
      chunks.push(arr);
      byteLen += arr.length;
    }

    function pushStr(str) {
      pushBytes(enc.encode(str));
    }

    pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

    const totalPages = pages.length;
    const pageIds = [];
    for (let i = 0; i < totalPages; i++) {
      pageIds.push(3 + i * 3);
    }

    offsets.push(byteLen);
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    offsets.push(byteLen);
    pushStr(
      `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`
    );

    const wPt = pageWidthPt.toFixed(2);
    const hPt = pageHeightPt.toFixed(2);

    for (let i = 0; i < totalPages; i++) {
      const page = pages[i];
      const pageObjId = 3 + i * 3;
      const contentObjId = 4 + i * 3;
      const imageObjId = 5 + i * 3;
      const imgName = `/Im${i}`;

      offsets.push(byteLen);
      pushStr(
        `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
        `/Resources << /XObject << ${imgName} ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
      );

      const drawCmd = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n${imgName} Do\nQ\n`;
      const drawBytes = enc.encode(drawCmd);
      offsets.push(byteLen);
      pushStr(`${contentObjId} 0 obj\n<< /Length ${drawBytes.length} >>\nstream\n`);
      pushBytes(drawBytes);
      pushStr('endstream\nendobj\n');

      offsets.push(byteLen);
      pushStr(
        `${imageObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.pxWidth} /Height ${page.pxHeight} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`
      );
      pushBytes(page.jpegBytes);
      pushStr('\nendstream\nendobj\n');
    }

    const xrefOffset = byteLen;
    const totalObjects = offsets.length;
    pushStr(`xref\n0 ${totalObjects}\n`);
    pushStr('0000000000 65535 f \n');
    for (let id = 1; id < totalObjects; id++) {
      pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    const merged = new Uint8Array(byteLen);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.length;
    }
    return merged;
  }

  function computeColumnWidths(ctx, headers, rows, totalWidth, fontSize) {
    const colCount = Math.max(1, headers.length, ...rows.map((r) => r.length));
    ctx.font = `600 ${fontSize}px ${FONT_SANS}`;
    const weights = Array(colCount).fill(36);
    const sampleRows = [headers, ...rows.slice(0, 15)];
    for (const row of sampleRows) {
      for (let c = 0; c < colCount; c++) {
        const w = Math.min(220, ctx.measureText(String(row[c] || '')).width + 16);
        if (w > weights[c]) weights[c] = w;
      }
    }
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const minCol = Math.min(44, totalWidth / colCount);
    const widths = weights.map((w) => Math.max(minCol, (w / sum) * totalWidth));
    const adjSum = widths.reduce((a, b) => a + b, 0);
    return widths.map((w) => (w / adjSum) * totalWidth);
  }

  async function preloadImagesInBlocks(blocks) {
    const imgCache = new Map();
    const srcs = [];
    for (const blk of blocks) {
      if (blk.type === 'image' && blk.src) srcs.push(blk.src);
    }
    await Promise.all(
      [...new Set(srcs)].map(async (src) => {
        const el = await loadImageElement(src);
        if (el) imgCache.set(src, el);
      })
    );
    return imgCache;
  }

  async function renderTextToPdf(rawText, options) {
    const parser = globalScope.Paste2FileParser;
    const opts = options || {};
    const pdfStyle = opts.pdfStyle === 'a4' ? 'a4' : 'mobile';
    const detectDialogue = opts.detectDialogue !== false;
    const preserveRichFormat = opts.preserveRichFormat !== false;
    const richHtml = String(opts.richHtml || '');
    const extraImages = Array.isArray(opts.images) ? opts.images.filter(Boolean) : [];
    const now = opts.createdAt instanceof Date ? opts.createdAt : new Date();

    const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    const hasRichTableOrImg = preserveRichFormat && (/<table[\s>]/i.test(richHtml) || /<img[\s>]/i.test(richHtml));

    const fallbackTitle = !normalized && extraImages.length > 0 ? '图片文档' : '长文对话';
    const { title, fileName } = parser.buildSmartFilename(normalized, 'pdf', now, fallbackTitle);
    const { full: formattedTime } = parser.formatDateTime(now);
    const charCount = normalized.replace(/\s/g, '').length;
    const readMinutes = Math.max(1, Math.round(charCount / 400));

    const isMobile = pdfStyle === 'mobile';
    const pageWidthPt = isMobile ? 375 : 595.28;
    const pageHeightPt = isMobile ? 605 : 841.89;
    const dpr = isMobile ? 2.15 : 1.75;

    const marginX = isMobile ? 22 : 42;
    const marginTop = isMobile ? 22 : 38;
    const footerH = 26;
    const contentW = pageWidthPt - marginX * 2;
    const maxY = pageHeightPt - footerH - 12;

    const baseFontSize = isMobile ? 13 : 12;
    const baseLineH = isMobile ? 21.2 : 19.5;
    const tableFontSize = isMobile ? 10.6 : 10.8;
    const tableLineH = isMobile ? 15.5 : 16;

    // Prepare blocks & preload all images first
    let mode = 'markdown';
    let turns = null;
    let docBlocks = [];

    if (hasRichTableOrImg) {
      docBlocks = parser.parseRichHtmlToBlocks(richHtml);
      if (docBlocks.length > 0) {
        mode = 'rich-html';
      }
    }

    if (mode !== 'rich-html') {
      turns = detectDialogue && normalized ? parser.detectDialogueTurns(normalized) : null;
      if (turns && turns.length >= 2) {
        mode = 'dialogue';
      } else if (normalized) {
        docBlocks = parser.parseMarkdownToBlocks(normalized);
      }
    }

    // Append user-pasted / picked images cleanly
    const extraImageBlocks = extraImages.map((src, idx) => ({
      type: 'image',
      src: typeof src === 'string' ? src : src.dataUrl,
      alt: `图片 ${idx + 1}`
    })).filter((b) => b.src);

    const allImageBlocks = [...docBlocks.filter((b) => b.type === 'image'), ...extraImageBlocks];
    const imageMap = await preloadImagesInBlocks(allImageBlocks);

    const canvases = [];
    let ctx = null;
    let cursorY = marginTop;

    function newPage() {
      const c = document.createElement('canvas');
      c.width = Math.round(pageWidthPt * dpr);
      c.height = Math.round(pageHeightPt * dpr);
      const context = c.getContext('2d');
      context.scale(dpr, dpr);
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, pageWidthPt, pageHeightPt);
      context.textBaseline = 'top';
      canvases.push(c);
      ctx = context;
      cursorY = marginTop;
    }

    newPage();

    // 1. Header Card
    const hasAnyTable = docBlocks.some((b) => b.type === 'table') ||
      (turns && turns.some((t) => parser.parseMarkdownToBlocks(t.body).some((b) => b.type === 'table')));
    const hasAnyImg = allImageBlocks.length > 0;
    const badgeText = mode === 'dialogue'
      ? '对话记录'
      : hasAnyTable && hasAnyImg
        ? '图文表格'
        : hasAnyTable
          ? '表格文档'
          : !normalized && hasAnyImg
            ? '图片转 PDF'
            : hasAnyImg
              ? '图文阅读'
              : '长文阅读';

    ctx.font = `700 ${isMobile ? 16.5 : 18.5}px ${FONT_SANS}`;
    const titleLines = wrapLine(ctx, title, contentW - 28);
    const titleLineH = isMobile ? 22 : 25;

    ctx.font = `400 10px ${FONT_SANS}`;
    const metaParts = [formattedTime];
    if (charCount > 0) metaParts.push(`约 ${charCount.toLocaleString('zh-CN')} 字`);
    if (charCount > 0) metaParts.push(`约 ${readMinutes} 分钟`);
    if (hasAnyImg) metaParts.push(`含 ${allImageBlocks.length} 张图`);
    const metaLines = wrapLine(ctx, metaParts.join(' · '), contentW - 28);
    const metaLineH = 14.5;
    const headerH = 14 + 22 + titleLines.length * titleLineH + 6 + metaLines.length * metaLineH + 10;

    roundRectPath(ctx, marginX, cursorY, contentW, headerH, 10);
    const grad = ctx.createLinearGradient(marginX, cursorY, marginX + contentW, cursorY + headerH);
    grad.addColorStop(0, '#f3fbf7');
    grad.addColorStop(1, '#f8fafc');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#d9efe3';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `600 10px ${FONT_SANS}`;
    const badgeW = ctx.measureText(badgeText).width + 14;
    roundRectPath(ctx, marginX + 14, cursorY + 12, badgeW, 18, 9);
    ctx.fillStyle = '#dcfce7';
    ctx.fill();
    ctx.fillStyle = '#067a3c';
    ctx.fillText(badgeText, marginX + 21, cursorY + 15.5);

    let ty = cursorY + 36;
    ctx.font = `700 ${isMobile ? 16.5 : 18.5}px ${FONT_SANS}`;
    ctx.fillStyle = '#111827';
    for (const line of titleLines) {
      ctx.fillText(line, marginX + 14, ty);
      ty += titleLineH;
    }

    ty += 5;
    ctx.font = `400 10px ${FONT_SANS}`;
    ctx.fillStyle = '#64748b';
    for (const ml of metaLines) {
      ctx.fillText(ml, marginX + 14, ty);
      ty += metaLineH;
    }

    cursorY += headerH + 14;

    // 2. Measure & draw blocks (supports tables & images cleanly across pages)
    function measureTableRow(cells, colWidths, isHeader) {
      const padX = 6;
      const padY = 5;
      ctx.font = `${isHeader ? '700' : '400'} ${tableFontSize}px ${FONT_SANS}`;
      let maxLines = 1;
      const wrappedCols = colWidths.map((w, c) => {
        const lines = wrapLine(ctx, cells[c] || '', w - padX * 2);
        if (lines.length > maxLines) maxLines = lines.length;
        return lines;
      });
      return {
        isHeader,
        colWidths,
        wrappedCols,
        height: maxLines * tableLineH + padY * 2
      };
    }

    function drawTableRow(x, y, rowMetric, rowIndex) {
      const padX = 6;
      const padY = 5;
      const totalW = rowMetric.colWidths.reduce((a, b) => a + b, 0);
      ctx.fillStyle = rowMetric.isHeader
        ? '#ecfdf3'
        : rowIndex % 2 === 1
          ? '#f8fafc'
          : '#ffffff';
      ctx.fillRect(x, y, totalW, rowMetric.height);

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 0.85;
      ctx.strokeRect(x, y, totalW, rowMetric.height);

      let cx = x;
      ctx.font = `${rowMetric.isHeader ? '700' : '400'} ${tableFontSize}px ${FONT_SANS}`;
      ctx.fillStyle = rowMetric.isHeader ? '#065f46' : '#1f2937';
      for (let c = 0; c < rowMetric.colWidths.length; c++) {
        const cw = rowMetric.colWidths[c];
        if (c > 0) {
          ctx.beginPath();
          ctx.moveTo(cx, y);
          ctx.lineTo(cx, y + rowMetric.height);
          ctx.stroke();
        }
        let ly = y + padY + 1;
        for (const line of rowMetric.wrappedCols[c]) {
          ctx.fillText(line, cx + padX, ly);
          ly += tableLineH;
        }
        cx += cw;
      }
    }

    function drawBlocks(blocks, boxX, boxW, cardStyle) {
      const items = [];
      const innerX = cardStyle ? boxX + 13 : boxX;
      const innerW = cardStyle ? boxW - 25 : boxW;

      for (const blk of blocks) {
        if (blk.type === 'hr') {
          items.push({ kind: 'hr', height: 14 });
        } else if (blk.type === 'heading') {
          const sz = blk.level === 1 ? baseFontSize + 2.5 : blk.level === 2 ? baseFontSize + 1.5 : baseFontSize + 0.5;
          const lh = sz + 8;
          ctx.font = `700 ${sz}px ${FONT_SANS}`;
          const lines = wrapLine(ctx, blk.text, innerW);
          items.push({ kind: 'heading', level: blk.level, sz, lh, lines, height: 6 + lines.length * lh + 5 });
        } else if (blk.type === 'paragraph') {
          ctx.font = `400 ${baseFontSize}px ${FONT_SANS}`;
          for (const ln of blk.lines) {
            const wrapped = wrapLine(ctx, ln, innerW);
            for (const wl of wrapped) {
              items.push({ kind: 'text', text: wl, height: baseLineH });
            }
          }
          items.push({ kind: 'gap', height: 6 });
        } else if (blk.type === 'ul') {
          ctx.font = `400 ${baseFontSize}px ${FONT_SANS}`;
          for (const item of blk.items) {
            const wrapped = wrapLine(ctx, item, innerW - 14);
            wrapped.forEach((wl, idx) => {
              items.push({ kind: 'bullet', marker: idx === 0 ? '•' : '', text: wl, height: baseLineH });
            });
          }
          items.push({ kind: 'gap', height: 6 });
        } else if (blk.type === 'ol') {
          ctx.font = `400 ${baseFontSize}px ${FONT_SANS}`;
          for (const item of blk.items) {
            const prefix = `${item.num}.`;
            const wrapped = wrapLine(ctx, item.text, innerW - 20);
            wrapped.forEach((wl, idx) => {
              items.push({ kind: 'ol', marker: idx === 0 ? prefix : '', text: wl, height: baseLineH });
            });
          }
          items.push({ kind: 'gap', height: 6 });
        } else if (blk.type === 'quote') {
          ctx.font = `400 ${baseFontSize - 0.5}px ${FONT_SANS}`;
          const qWrapped = [];
          for (const ql of blk.lines) {
            qWrapped.push(...wrapLine(ctx, ql, innerW - 18));
          }
          qWrapped.forEach((wl) => {
            items.push({ kind: 'quote-line', text: wl, height: baseLineH - 1 });
          });
          items.push({ kind: 'gap', height: 7 });
        } else if (blk.type === 'code') {
          const codeSz = isMobile ? 10.8 : 10.2;
          const codeLh = 16.5;
          ctx.font = `400 ${codeSz}px ${FONT_MONO}`;
          if (blk.lang) {
            items.push({ kind: 'code-lang', lang: blk.lang.toUpperCase(), height: 20 });
          }
          const cWrapped = [];
          for (const rl of blk.text.split('\n')) {
            cWrapped.push(...wrapLine(ctx, rl || ' ', innerW - 18));
          }
          cWrapped.forEach((wl, idx) => {
            items.push({
              kind: 'code-line',
              text: wl,
              sz: codeSz,
              isFirst: idx === 0 && !blk.lang,
              height: codeLh + (idx === 0 && !blk.lang ? 6 : 0) + (idx === cWrapped.length - 1 ? 6 : 0)
            });
          });
          items.push({ kind: 'gap', height: 7 });
        } else if (blk.type === 'table') {
          const colWidths = computeColumnWidths(ctx, blk.headers || [], blk.rows || [], innerW, tableFontSize);
          const headerMetric = measureTableRow(blk.headers || [], colWidths, true);
          items.push({ kind: 'table-header', metric: headerMetric, height: headerMetric.height });
          (blk.rows || []).forEach((row, rIdx) => {
            const metric = measureTableRow(row, colWidths, false);
            items.push({ kind: 'table-row', metric, headerMetric, rowIndex: rIdx, height: metric.height });
          });
          items.push({ kind: 'gap', height: 10 });
        } else if (blk.type === 'image') {
          const imgEl = imageMap.get(blk.src);
          if (imgEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
            const maxImgH = maxY - marginTop - 36;
            const scale = Math.min(innerW / imgEl.naturalWidth, maxImgH / imgEl.naturalHeight, 1);
            const drawW = imgEl.naturalWidth * scale;
            const drawH = imgEl.naturalHeight * scale;
            items.push({ kind: 'image', imgEl, drawW, drawH, height: drawH + 12 });
          }
        }
      }

      while (items.length && items[items.length - 1].kind === 'gap') {
        items.pop();
      }

      let idx = 0;
      let isFirstChunk = true;
      while (idx < items.length || (isFirstChunk && cardStyle && cardStyle.speaker)) {
        const headerNeed = isFirstChunk && cardStyle && cardStyle.speaker ? 22 : 0;
        const padTop = cardStyle ? 10 : 0;
        const padBottom = cardStyle ? 10 : 0;
        const minFirstItemH = idx < items.length ? items[idx].height : 0;

        if (cursorY + padTop + headerNeed + minFirstItemH + padBottom > maxY && cursorY > marginTop + 4) {
          newPage();
        }

        const slice = [];
        let sliceH = padTop + headerNeed;
        let consumedCount = 0;

        // If continuing a split table on a new page, repeat its header row only when header + row still fits
        if (!isFirstChunk && idx < items.length && items[idx].kind === 'table-row' && items[idx].headerMetric) {
          const repeatHeader = {
            kind: 'table-header',
            metric: items[idx].headerMetric,
            height: items[idx].headerMetric.height
          };
          if (cursorY + sliceH + repeatHeader.height + items[idx].height + padBottom <= maxY) {
            slice.push(repeatHeader);
            sliceH += repeatHeader.height;
          }
        }

        while (idx < items.length) {
          const item = items[idx];
          if (consumedCount > 0 && cursorY + sliceH + item.height + padBottom > maxY) {
            break;
          }
          slice.push(item);
          sliceH += item.height;
          consumedCount += 1;
          idx += 1;
        }
        const totalSegH = sliceH + padBottom;

        if (cardStyle) {
          roundRectPath(ctx, boxX, cursorY, boxW, totalSegH, 9);
          ctx.fillStyle = cardStyle.bg;
          ctx.fill();
          ctx.strokeStyle = cardStyle.border;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.save();
          roundRectPath(ctx, boxX, cursorY, boxW, totalSegH, 9);
          ctx.clip();
          ctx.fillStyle = cardStyle.accent;
          ctx.fillRect(boxX, cursorY, 3.5, totalSegH);
          ctx.restore();
        }

        let y = cursorY + padTop;
        if (isFirstChunk && cardStyle && cardStyle.speaker) {
          ctx.font = `700 11.5px ${FONT_SANS}`;
          ctx.fillStyle = cardStyle.speakerColor;
          ctx.fillText(cardStyle.speaker, innerX, y);
          if (cardStyle.time) {
            ctx.font = `400 10px ${FONT_SANS}`;
            ctx.fillStyle = '#94a3b8';
            const tw = ctx.measureText(cardStyle.time).width;
            ctx.fillText(cardStyle.time, boxX + boxW - 12 - tw, y + 1);
          }
          y += 22;
        }

        for (const it of slice) {
          if (it.kind === 'gap') {
            y += it.height;
          } else if (it.kind === 'hr') {
            ctx.strokeStyle = '#e5e7eb';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(innerX, y + 7);
            ctx.lineTo(innerX + innerW, y + 7);
            ctx.stroke();
            y += it.height;
          } else if (it.kind === 'heading') {
            y += 6;
            ctx.font = `700 ${it.sz}px ${FONT_SANS}`;
            ctx.fillStyle = '#0f172a';
            for (const hl of it.lines) {
              ctx.fillText(hl, innerX, y);
              y += it.lh;
            }
            if (it.level === 1) {
              ctx.strokeStyle = '#e5e7eb';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(innerX, y);
              ctx.lineTo(innerX + innerW, y);
              ctx.stroke();
            }
            y += 5;
          } else if (it.kind === 'text') {
            ctx.font = `400 ${baseFontSize}px ${FONT_SANS}`;
            ctx.fillStyle = '#1f2937';
            ctx.fillText(it.text, innerX, y + 2);
            y += it.height;
          } else if (it.kind === 'bullet') {
            ctx.font = `700 ${baseFontSize}px ${FONT_SANS}`;
            ctx.fillStyle = '#07c160';
            if (it.marker) ctx.fillText(it.marker, innerX + 2, y + 2);
            ctx.font = `400 ${baseFontSize}px ${FONT_SANS}`;
            ctx.fillStyle = '#1f2937';
            ctx.fillText(it.text, innerX + 14, y + 2);
            y += it.height;
          } else if (it.kind === 'ol') {
            ctx.font = `600 ${baseFontSize - 0.5}px ${FONT_SANS}`;
            ctx.fillStyle = '#475569';
            if (it.marker) ctx.fillText(it.marker, innerX, y + 2);
            ctx.font = `400 ${baseFontSize}px ${FONT_SANS}`;
            ctx.fillStyle = '#1f2937';
            ctx.fillText(it.text, innerX + 20, y + 2);
            y += it.height;
          } else if (it.kind === 'quote-line') {
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(innerX, y, innerW, it.height);
            ctx.fillStyle = '#07c160';
            ctx.fillRect(innerX, y, 3, it.height);
            ctx.font = `400 ${baseFontSize - 0.5}px ${FONT_SANS}`;
            ctx.fillStyle = '#475569';
            ctx.fillText(it.text, innerX + 11, y + 2);
            y += it.height;
          } else if (it.kind === 'code-lang') {
            ctx.fillStyle = '#eef2f6';
            ctx.fillRect(innerX, y, innerW, it.height);
            ctx.font = `600 9.5px ${FONT_SANS}`;
            ctx.fillStyle = '#64748b';
            ctx.fillText(it.lang, innerX + 9, y + 5);
            y += it.height;
          } else if (it.kind === 'code-line') {
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(innerX, y, innerW, it.height);
            const topPad = it.isFirst ? 6 : 0;
            ctx.font = `400 ${it.sz}px ${FONT_MONO}`;
            ctx.fillStyle = '#0f172a';
            ctx.fillText(it.text, innerX + 9, y + topPad + 2);
            y += it.height;
          } else if (it.kind === 'table-header') {
            drawTableRow(innerX, y, it.metric, 0);
            y += it.height;
          } else if (it.kind === 'table-row') {
            drawTableRow(innerX, y, it.metric, it.rowIndex);
            y += it.height;
          } else if (it.kind === 'image') {
            const imgX = innerX + (innerW - it.drawW) / 2;
            const imgY = y + 4;
            ctx.save();
            roundRectPath(ctx, imgX, imgY, it.drawW, it.drawH, 6);
            ctx.clip();
            ctx.drawImage(it.imgEl, imgX, imgY, it.drawW, it.drawH);
            ctx.restore();
            roundRectPath(ctx, imgX, imgY, it.drawW, it.drawH, 6);
            ctx.strokeStyle = '#e5e7eb';
            ctx.lineWidth = 0.9;
            ctx.stroke();
            y += it.height;
          }
        }

        cursorY += totalSegH;
        isFirstChunk = false;
        if (idx < items.length) {
          newPage();
        }
      }

      if (cardStyle) cursorY += 10;
    }

    if (mode === 'dialogue' && turns) {
      for (const turn of turns) {
        const colors = ROLE_COLORS[turn.role] || ROLE_COLORS.note;
        const blocks = parser.parseMarkdownToBlocks(turn.body || '');
        drawBlocks(blocks, marginX, contentW, {
          bg: colors.bg,
          border: colors.border,
          accent: colors.accent,
          speaker: turn.speaker,
          speakerColor: colors.speaker,
          time: turn.time
        });
      }
      if (extraImageBlocks.length > 0) {
        drawBlocks(extraImageBlocks, marginX, contentW, null);
      }
    } else {
      const combinedBlocks = [...docBlocks, ...extraImageBlocks];
      drawBlocks(combinedBlocks, marginX, contentW, null);
    }

    // 3. Draw page footers & build PDF
    const totalPages = canvases.length;
    const jpegPages = [];
    const previewDataUrls = [];

    for (let p = 0; p < totalPages; p++) {
      const c = canvases[p];
      const pCtx = c.getContext('2d');
      pCtx.font = `400 9.5px ${FONT_SANS}`;
      pCtx.fillStyle = '#94a3b8';
      const footerText = `第 ${p + 1} / ${totalPages} 页 · Paste2File`;
      const fw = pCtx.measureText(footerText).width;
      pCtx.fillText(footerText, (pageWidthPt - fw) / 2, pageHeightPt - 20);

      const dataUrl = c.toDataURL('image/jpeg', 0.9);
      previewDataUrls.push(dataUrl);
      const base64 = dataUrl.split(',')[1];
      jpegPages.push({
        pxWidth: c.width,
        pxHeight: c.height,
        jpegBytes: base64ToUint8Array(base64)
      });
    }

    const pdfBytes = buildPdfFromJpegPages(jpegPages, pageWidthPt, pageHeightPt);
    return {
      title,
      fileName,
      pageCount: totalPages,
      charCount,
      pdfBytes,
      blob: new Blob([pdfBytes], { type: 'application/pdf' }),
      previewDataUrls
    };
  }

  globalScope.Paste2FilePdfEngine = {
    renderTextToPdf
  };
})(typeof window !== 'undefined' ? window : globalThis);
