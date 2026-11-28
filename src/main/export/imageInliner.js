const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const LOCAL_IMG_LIMIT_BYTES = 10 * 1024 * 1024;
const REMOTE_IMG_LIMIT_BYTES = 6 * 1024 * 1024;
const REMOTE_TIMEOUT_MS = 4500;
const MAX_INLINE_IMAGES = 20;

const EXT_TO_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml'
};

async function readLocalImage(fileUri) {
  try {
    const filePath = fileURLToPath(fileUri);
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > LOCAL_IMG_LIMIT_BYTES) return null;

    const mime = EXT_TO_MIME[path.extname(filePath).toLowerCase()] || 'image/png';
    const raw = await fs.promises.readFile(filePath);
    return `data:${mime};base64,${raw.toString('base64')}`;
  } catch {
    return null;
  }
}

async function fetchRemoteImage(url) {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
      }
    });
    if (!resp.ok) return null;

    const contentType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return null;

    const buffer = Buffer.from(await resp.arrayBuffer());
    if (buffer.length === 0 || buffer.length > REMOTE_IMG_LIMIT_BYTES) return null;
    return `data:${contentType};base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveImageSrc(src) {
  const trimmed = String(src || '').trim();
  if (!trimmed) return null;
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (/^file:\/\//i.test(trimmed)) return readLocalImage(trimmed);
  if (/^https?:\/\//i.test(trimmed)) return fetchRemoteImage(trimmed);
  return null;
}

// 离线打印窗口禁用了外网脚本，提前把本地与外链图片转为 Data URI 确保渲染稳定
async function inlineExternalImages(sanitizedHtml) {
  const imgTagRe = /<img\b[^>]*\bsrc="([^"]+)"[^>]*\/?>/gi;
  const matches = [...sanitizedHtml.matchAll(imgTagRe)];
  if (matches.length === 0) return sanitizedHtml;

  const uniqueSources = [...new Set(matches.map((m) => m[1]))].slice(0, MAX_INLINE_IMAGES);
  const resolved = new Map();

  await Promise.all(
    uniqueSources.map(async (rawSrc) => {
      const decoded = rawSrc.replace(/&amp;/g, '&');
      resolved.set(rawSrc, await resolveImageSrc(decoded));
    })
  );

  return sanitizedHtml.replace(imgTagRe, (tag, rawSrc) => {
    const dataUrl = resolved.get(rawSrc);
    if (dataUrl) {
      return tag.replace(`src="${rawSrc}"`, `src="${dataUrl}"`);
    }
    return '<span class="img-missing">[外链图片受来源限制未能加载]</span>';
  });
}

module.exports = { inlineExternalImages };
