const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

// --- Minimal pure-Node PNG encoder (RGBA) ---
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// --- SDF shape helpers (0..1 normalized space) ---
function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function blendPixel(dst, idx, r, g, b, a) {
  const srcA = Math.max(0, Math.min(1, a));
  if (srcA <= 0) return;
  const dstA = dst[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  dst[idx] = Math.round((r * srcA + dst[idx] * dstA * (1 - srcA)) / outA);
  dst[idx + 1] = Math.round((g * srcA + dst[idx + 1] * dstA * (1 - srcA)) / outA);
  dst[idx + 2] = Math.round((b * srcA + dst[idx + 2] * dstA * (1 - srcA)) / outA);
  dst[idx + 3] = Math.round(outA * 255);
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function renderAppIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.35 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size;
      const py = (y + 0.5) / size;
      const idx = (y * size + x) * 4;

      // 1. 苹果系统蓝渐变圆角矩形背景（深海蓝 #1D4ED8 -> 系统蓝 #0A84FF -> 晴空蓝 #38BDF8）
      const bgDist = sdRoundedBox(px, py, 0.5, 0.5, 0.435, 0.435, 0.125);
      const bgCov = Math.max(0, Math.min(1, 0.5 - bgDist / aa));
      if (bgCov > 0) {
        const t = Math.max(0, Math.min(1, px * 0.45 + py * 0.55));
        let r;
        let g;
        let b;
        if (t < 0.55) {
          const u = t / 0.55;
          r = Math.round(29 * (1 - u) + 10 * u);
          g = Math.round(78 * (1 - u) + 132 * u);
          b = Math.round(216 * (1 - u) + 255 * u);
        } else {
          const u = (t - 0.55) / 0.45;
          r = Math.round(10 * (1 - u) + 56 * u);
          g = Math.round(132 * (1 - u) + 189 * u);
          b = Math.round(255 * (1 - u) + 248 * u);
        }
        // 顶部柔和微高光，营造苹果原生玻璃质感
        const sheen = Math.max(0, 1 - py * 2.1) * 0.14;
        r = Math.min(255, Math.round(r + (255 - r) * sheen));
        g = Math.min(255, Math.round(g + (255 - g) * sheen));
        b = Math.min(255, Math.round(b + (255 - b) * sheen));
        blendPixel(buf, idx, r, g, b, bgCov);
      }

      // 2. 纯白折角纸页主体
      const docRight = 0.74;
      const docTop = 0.21;
      const foldSize = 0.15;
      const foldX = docRight - foldSize;
      const foldY = docTop + foldSize;

      const docDist = sdRoundedBox(px, py, 0.5, 0.5, 0.24, 0.29, 0.048);
      const diagDist = ((px - foldX) - (py - docTop)) / Math.SQRT2;
      const docWithFold = Math.max(docDist, diagDist);
      const docCov = Math.max(0, Math.min(1, 0.5 - docWithFold / aa));
      if (docCov > 0) {
        blendPixel(buf, idx, 255, 255, 255, docCov * 0.98);
      }

      // 3. 冰蓝折角内翻页
      const flapDist = Math.max(foldX - px, py - foldY, diagDist);
      const flapCov = Math.max(0, Math.min(1, 0.5 - flapDist / aa));
      if (flapCov > 0 && docWithFold <= aa) {
        blendPixel(buf, idx, 186, 224, 255, flapCov * 0.95);
      }

      // 4. 纸页内两条简洁系统蓝排文字线
      const lines = [
        { cy: 0.435, hw: 0.138, cx: 0.495 },
        { cy: 0.535, hw: 0.115, cx: 0.472 }
      ];
      for (const ln of lines) {
        const ld = sdRoundedBox(px, py, ln.cx, ln.cy, ln.hw, 0.023, 0.02);
        const lCov = Math.max(0, Math.min(1, 0.5 - ld / aa));
        if (lCov > 0) {
          blendPixel(buf, idx, 10, 122, 245, lCov);
        }
      }

      // 5. 右下角“闪电秒转”徽标（由两段折线构成锐利闪电感）
      const bolt1 = sdSegment(px, py, 0.625, 0.575, 0.568, 0.655) - 0.022;
      const bolt2 = sdSegment(px, py, 0.568, 0.655, 0.632, 0.655) - 0.019;
      const bolt3 = sdSegment(px, py, 0.632, 0.655, 0.580, 0.732) - 0.022;
      const boltDist = Math.min(bolt1, bolt2, bolt3);
      const boltCov = Math.max(0, Math.min(1, 0.5 - boltDist / aa));
      if (boltCov > 0) {
        blendPixel(buf, idx, 0, 112, 243, boltCov);
      }

      // 左侧第三条短行平衡视觉
      const shortLine = sdRoundedBox(px, py, 0.43, 0.635, 0.072, 0.023, 0.02);
      const shortCov = Math.max(0, Math.min(1, 0.5 - shortLine / aa));
      if (shortCov > 0) {
        blendPixel(buf, idx, 96, 165, 250, shortCov);
      }
    }
  }
  return buf;
}

function renderMacTrayTemplateRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.4 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size;
      const py = (y + 0.5) / size;
      const idx = (y * size + x) * 4;

      // Crisp rounded document outline
      const outer = sdRoundedBox(px, py, 0.5, 0.5, 0.33, 0.39, 0.075);
      const stroke = Math.abs(outer) - 0.042;
      const strokeCov = Math.max(0, Math.min(1, 0.5 - stroke / aa));

      // Three inner lines
      let lineCov = 0;
      const lines = [
        { cy: 0.37, hw: 0.17, cx: 0.5 },
        { cy: 0.51, hw: 0.17, cx: 0.5 },
        { cy: 0.65, hw: 0.11, cx: 0.44 }
      ];
      for (const ln of lines) {
        const ld = sdRoundedBox(px, py, ln.cx, ln.cy, ln.hw, 0.036, 0.03);
        lineCov = Math.max(lineCov, Math.max(0, Math.min(1, 0.5 - ld / aa)));
      }

      const cov = Math.max(strokeCov, lineCov);
      if (cov > 0) {
        // macOS template image uses pure black + alpha
        blendPixel(buf, idx, 0, 0, 0, cov);
      }
    }
  }
  return buf;
}

// --- Pure-Node multi-size Windows .ico (PNG-in-ICO, standard since Vista/Win7/10/11) ---
function buildIcoBuffer(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(pngEntries.length, 4);

  const dirBuffers = [];
  let offset = 6 + pngEntries.length * 16;

  for (const entry of pngEntries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(entry.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirBuffers.push(dir);
    offset += entry.png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...pngEntries.map((e) => e.png)]);
}

function generateAllIcons() {
  // 1. Main app icon PNG (512x512)
  const png512 = encodePng(512, 512, renderAppIconRgba(512));
  fs.writeFileSync(path.join(assetsDir, 'icon.png'), png512);

  // 2. Windows tray PNG (32x32)
  const png32 = encodePng(32, 32, renderAppIconRgba(32));
  fs.writeFileSync(path.join(assetsDir, 'tray-win.png'), png32);

  // 3. macOS menu bar Template icons (18x18 and 36x36 @2x)
  fs.writeFileSync(path.join(assetsDir, 'trayTemplate.png'), encodePng(18, 18, renderMacTrayTemplateRgba(18)));
  fs.writeFileSync(path.join(assetsDir, 'trayTemplate@2x.png'), encodePng(36, 36, renderMacTrayTemplateRgba(36)));

  // 4. Windows multi-size .ico (256, 48, 32, 16)
  const icoSizes = [256, 48, 32, 16];
  const icoEntries = icoSizes.map((s) => ({
    size: s,
    png: encodePng(s, s, renderAppIconRgba(s))
  }));
  fs.writeFileSync(path.join(assetsDir, 'icon.ico'), buildIcoBuffer(icoEntries));

  // 5. macOS .icns using iconutil (only on macOS)
  if (process.platform === 'darwin') {
    const iconsetDir = path.join(assetsDir, 'icon.iconset');
    fs.rmSync(iconsetDir, { recursive: true, force: true });
    fs.mkdirSync(iconsetDir, { recursive: true });
    const specs = [
      ['icon_16x16.png', 16],
      ['icon_16x16@2x.png', 32],
      ['icon_32x32.png', 32],
      ['icon_32x32@2x.png', 64],
      ['icon_128x128.png', 128],
      ['icon_128x128@2x.png', 256],
      ['icon_256x256.png', 256],
      ['icon_256x256@2x.png', 512],
      ['icon_512x512.png', 512]
    ];
    for (const [name, sz] of specs) {
      const png = sz === 512 ? png512 : encodePng(sz, sz, renderAppIconRgba(sz));
      fs.writeFileSync(path.join(iconsetDir, name), png);
    }
    execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', path.join(assetsDir, 'icon.icns')]);
    fs.rmSync(iconsetDir, { recursive: true, force: true });
  }

  console.log('Generated icons in:', assetsDir);
}

generateAllIcons();
