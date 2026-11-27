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
    const lines = [];
    let current = '';

    for (const ch of str) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function base64ToUint8Array(base64) {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  // Build a spec-compliant PDF 1.4 binary embedding JPEG pages (/DCTDecode)
  function buildPdfFromJpegPages(pages, pageWidthPt, pageHeightPt) {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [0]; // object 0
    let byteLen = 0;

    function pushBytes(arr) {
      chunks.push(arr);
      byteLen += arr.length;
    }

    function pushStr(str) {
      pushBytes(enc.encode(str));
    }

    // Header (with binary comment marker)
    pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

    const totalPages = pages.length;
    // Object layout:
    // 1: Catalog
    // 2: Pages
    // For each page i (0..N-1):
    //   pageObjId    = 3 + i * 3
    //   contentObjId = 4 + i * 3
    //   imageObjId   = 5 + i * 3
    const pageIds = [];
    for (let i = 0; i < totalPages; i++) {
      pageIds.push(3 + i * 3);
    }

    // Obj 1: Catalog
    offsets.push(byteLen);
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    // Obj 2: Pages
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

      // Page object
      offsets.push(byteLen);
      pushStr(
        `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
        `/Resources << /XObject << ${imgName} ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
      );

      // Content stream drawing the full-page JPEG image
      const drawCmd = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n${imgName} Do\nQ\n`;
      const drawBytes = enc.encode(drawCmd);
      offsets.push(byteLen);
      pushStr(`${contentObjId} 0 obj\n<< /Length ${drawBytes.length} >>\nstream\n`);
      pushBytes(drawBytes);
      pushStr('endstream\nendobj\n');

      // Image XObject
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

  function renderTextToPdf(rawText, options) {
    const parser = globalScope.Paste2FileParser;
    const opts = options || {};
    const pdfStyle = opts.pdfStyle === 'a4' ? 'a4' : 'mobile';
    const detectDialogue = opts.detectDialogue !== false;
    const now = opts.createdAt instanceof Date ? opts.createdAt : new Date();

    const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    const { title, fileName } = parser.buildSmartFilename(normalized, 'pdf', now);
    const { full: formattedTime } = parser.formatDateTime(now);
    const charCount = normalized.replace(/\s/g, '').length;
    const readMinutes = Math.max(1, Math.round(charCount / 400));

    const isMobile = pdfStyle === 'mobile';
    const pageWidthPt = isMobile ? 375 : 595.28;
    const pageHeightPt = isMobile ? 605 : 841.89;
    const dpr = isMobile ? 2.15 : 1.75; // crisp retina output with compact file size

    const marginX = isMobile ? 22 : 42;
    const marginTop = isMobile ? 22 : 38;
    const footerH = 26;
    const contentW = pageWidthPt - marginX * 2;
    const maxY = pageHeightPt - footerH - 12;

    const baseFontSize = isMobile ? 13 : 12;
    const baseLineH = isMobile ? 21.5 : 19.8;

    const canvases = [];
    let currentCanvas = null;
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
      currentCanvas = c;
      ctx = context;
      cursorY = marginTop;
    }

    function ensureSpace(neededHeight) {
      if (cursorY + neededHeight > maxY && cursorY > marginTop + 4) {
        newPage();
        return true;
      }
      return false;
    }

    newPage();

    // 1. Header Card
    const turns = detectDialogue ? parser.detectDialogueTurns(normalized) : null;
    const isDialogue = Boolean(turns && turns.length >= 2);

    ctx.font = `700 ${isMobile ? 16.5 : 18.5}px ${FONT_SANS}`;
    const titleLines = wrapLine(ctx, title, contentW - 28);
    const titleLineH = isMobile ? 22 : 25;
    const headerH = 14 + 22 + titleLines.length * titleLineH + 22 + 12;

    roundRectPath(ctx, marginX, cursorY, contentW, headerH, 10);
    const grad = ctx.createLinearGradient(marginX, cursorY, marginX + contentW, cursorY + headerH);
    grad.addColorStop(0, '#f3fbf7');
    grad.addColorStop(1, '#f8fafc');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#d9efe3';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Badge
    const badgeText = isDialogue ? '对话记录' : '长文阅读';
    ctx.font = `600 10px ${FONT_SANS}`;
    const badgeW = ctx.measureText(badgeText).width + 14;
    roundRectPath(ctx, marginX + 14, cursorY + 12, badgeW, 18, 9);
    ctx.fillStyle = '#dcfce7';
    ctx.fill();
    ctx.fillStyle = '#067a3c';
    ctx.fillText(badgeText, marginX + 21, cursorY + 15.5);

    // Title
    let ty = cursorY + 36;
    ctx.font = `700 ${isMobile ? 16.5 : 18.5}px ${FONT_SANS}`;
    ctx.fillStyle = '#111827';
    for (const line of titleLines) {
      ctx.fillText(line, marginX + 14, ty);
      ty += titleLineH;
    }

    // Meta line
    ctx.font = `400 10.5px ${FONT_SANS}`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(
      `生成时间：${formattedTime}   约 ${charCount.toLocaleString('zh-CN')} 字   预计阅读 ${readMinutes} 分钟`,
      marginX + 14,
      ty + 5
    );

    cursorY += headerH + 14;

    // 2. Helper to draw markdown blocks inside a given horizontal box (with automatic page splits)
    function drawBlocks(blocks, boxX, boxW, cardStyle) {
      // Optional cardStyle = { bg, border, accent, speaker, time }
      let cardStartY = cursorY;
      let drewCardHeader = false;

      function openCardSegment(includeHeader) {
        cardStartY = cursorY;
        if (cardStyle) {
          cursorY += 10;
          if (includeHeader && cardStyle.speaker) {
            ctx.font = `700 11.5px ${FONT_SANS}`;
            ctx.fillStyle = cardStyle.speakerColor;
            ctx.fillText(cardStyle.speaker, boxX + 13, cursorY);
            if (cardStyle.time) {
              ctx.font = `400 10px ${FONT_SANS}`;
              ctx.fillStyle = '#94a3b8';
              const tw = ctx.measureText(cardStyle.time).width;
              ctx.fillText(cardStyle.time, boxX + boxW - 12 - tw, cursorY + 1);
            }
            cursorY += 20;
            drewCardHeader = true;
          }
        }
      }

      // Because Canvas draws painter's order (background behind text), for card backgrounds
      // we pre-measure block rows into drawable visual items per page segment!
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
          for (let li = 0; li < blk.lines.length; li++) {
            const wrapped = wrapLine(ctx, blk.lines[li], innerW);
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
          qWrapped.forEach((wl, idx) => {
            items.push({
              kind: 'quote-line',
              text: wl,
              isFirst: idx === 0,
              isLast: idx === qWrapped.length - 1,
              height: baseLineH - 1
            });
          });
          items.push({ kind: 'gap', height: 7 });
        } else if (blk.type === 'code') {
          const codeSz = isMobile ? 10.8 : 10.2;
          const codeLh = 16.5;
          ctx.font = `400 ${codeSz}px ${FONT_MONO}`;
          if (blk.lang) {
            items.push({ kind: 'code-lang', lang: blk.lang.toUpperCase(), height: 20 });
          }
          const rawLines = blk.text.split('\n');
          const cWrapped = [];
          for (const rl of rawLines) {
            cWrapped.push(...wrapLine(ctx, rl || ' ', innerW - 18));
          }
          cWrapped.forEach((wl, idx) => {
            items.push({
              kind: 'code-line',
              text: wl,
              sz: codeSz,
              isFirst: idx === 0 && !blk.lang,
              isLast: idx === cWrapped.length - 1,
              height: codeLh + (idx === 0 && !blk.lang ? 6 : 0) + (idx === cWrapped.length - 1 ? 6 : 0)
            });
          });
          items.push({ kind: 'gap', height: 7 });
        }
      }

      // Trim trailing gap
      while (items.length && items[items.length - 1].kind === 'gap') {
        items.pop();
      }

      // Group items into page chunks so we can draw the card background cleanly behind each page slice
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
        while (idx < items.length) {
          const item = items[idx];
          if (slice.length > 0 && cursorY + sliceH + item.height + padBottom > maxY) {
            break;
          }
          slice.push(item);
          sliceH += item.height;
          idx += 1;
        }
        const totalSegH = sliceH + padBottom;

        // Paint card background first
        if (cardStyle) {
          roundRectPath(ctx, boxX, cursorY, boxW, totalSegH, 9);
          ctx.fillStyle = cardStyle.bg;
          ctx.fill();
          ctx.strokeStyle = cardStyle.border;
          ctx.lineWidth = 1;
          ctx.stroke();

          // Left accent stripe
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
          }
        }

        cursorY += totalSegH;
        isFirstChunk = false;
        if (idx < items.length) {
          newPage();
        }
      }

      if (cardStyle) {
        cursorY += 10;
      }
      // Keep variables referenced cleanly
      void cardStartY;
      void drewCardHeader;
      void openCardSegment;
    }

    if (isDialogue) {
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
    } else {
      const blocks = parser.parseMarkdownToBlocks(normalized);
      drawBlocks(blocks, marginX, contentW, null);
    }

    // 3. Draw page footers & export JPEG pages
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
