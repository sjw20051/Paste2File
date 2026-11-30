const dns = require('dns');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { fileURLToPath } = require('url');

const LOCAL_IMG_LIMIT_BYTES = 10 * 1024 * 1024;
const REMOTE_IMG_LIMIT_BYTES = 6 * 1024 * 1024;
const REMOTE_TIMEOUT_MS = 4500;
const MAX_EXTERNAL_IMAGES = 20;
const MAX_REDIRECT_HOPS = 3;

const EXT_TO_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml'
};

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isPrivateIp(address) {
  const raw = String(address || '').trim().toLowerCase();
  if (!raw) return true;
  if (net.isIPv4(raw)) return isPrivateIpv4(raw);
  if (!net.isIPv6(raw)) return true;

  if (raw === '::' || raw === '::1') return true;
  if (raw.startsWith('::ffff:')) {
    const mapped = raw.slice(7);
    if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
    return true;
  }
  if (/^(?:fc|fd|ff|fe[89ab])/.test(raw)) return true;
  return false;
}

async function isSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  if (net.isIP(host)) {
    return !isPrivateIp(host);
  }

  try {
    const records = await dns.promises.lookup(host, { all: true });
    return records.length > 0 && records.every((rec) => !isPrivateIp(rec.address));
  } catch {
    return false;
  }
}

function isValidImageBuffer(buf, mime) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/gif') {
    const header = buf.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (mime === 'image/bmp') {
    return buf[0] === 0x42 && buf[1] === 0x4d;
  }
  if (mime === 'image/svg+xml') {
    const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trim();
    return /^(?:<\?xml[\s\S]*?\?>\s*)?<svg[\s>]/i.test(head);
  }
  return false;
}

async function readLocalImage(fileUri) {
  try {
    const filePath = fileURLToPath(fileUri);
    const mime = EXT_TO_MIME[path.extname(filePath).toLowerCase()];
    if (!mime || !fs.existsSync(filePath)) return null;

    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > LOCAL_IMG_LIMIT_BYTES) return null;

    const raw = await fs.promises.readFile(filePath);
    if (!isValidImageBuffer(raw, mime)) return null;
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
    let currentUrl = url;
    let resp = null;

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      if (!(await isSafePublicUrl(currentUrl))) return null;
      resp = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
        }
      });

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc || hop === MAX_REDIRECT_HOPS) return null;
        currentUrl = new URL(loc, currentUrl).href;
        continue;
      }
      break;
    }

    if (!resp || !resp.ok) return null;
    const contentType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return null;

    const buffer = Buffer.from(await resp.arrayBuffer());
    if (buffer.length === 0 || buffer.length > REMOTE_IMG_LIMIT_BYTES) return null;
    if (Object.values(EXT_TO_MIME).includes(contentType) && !isValidImageBuffer(buffer, contentType)) {
      return null;
    }
    return `data:${contentType};base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveExternalImageSrc(src) {
  const trimmed = String(src || '').trim();
  if (!trimmed) return null;
  if (/^file:\/\//i.test(trimmed)) return readLocalImage(trimmed);
  if (/^https?:\/\//i.test(trimmed)) return fetchRemoteImage(trimmed);
  return null;
}

// 离线打印窗口禁用了外网脚本，提前把本地与外链图片转为 Data URI 确保渲染稳定
async function inlineExternalImages(sanitizedHtml) {
  const imgTagRe = /<img\b[^>]*\bsrc="([^"]+)"[^>]*\/?>/gi;
  const matches = [...sanitizedHtml.matchAll(imgTagRe)];
  if (matches.length === 0) return sanitizedHtml;

  // 原本已是 Data URI 的图片直接保留，不占用外链拉取配额
  const externalSources = [...new Set(
    matches
      .map((m) => m[1])
      .filter((rawSrc) => !/^data:image\//i.test(rawSrc.trim()))
  )].slice(0, MAX_EXTERNAL_IMAGES);

  if (externalSources.length === 0) return sanitizedHtml;

  const resolved = new Map();
  await Promise.all(
    externalSources.map(async (rawSrc) => {
      const decoded = rawSrc.replace(/&amp;/g, '&');
      resolved.set(rawSrc, await resolveExternalImageSrc(decoded));
    })
  );

  return sanitizedHtml.replace(imgTagRe, (tag, rawSrc) => {
    if (/^data:image\//i.test(rawSrc.trim())) return tag;
    const dataUrl = resolved.get(rawSrc);
    if (dataUrl) {
      return tag.replace(`src="${rawSrc}"`, `src="${dataUrl}"`);
    }
    return '<span class="img-missing">[外链图片受来源限制未能加载]</span>';
  });
}

module.exports = {
  inlineExternalImages,
  isPrivateIp,
  isValidImageBuffer
};
