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

const ALLOWED_MIMES = new Set(Object.values(EXT_TO_MIME));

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

function parseIpv6Groups(rawAddress) {
  const raw = rawAddress.split('%')[0];
  let expanded = raw;
  const lastColon = raw.lastIndexOf(':');
  if (lastColon !== -1 && raw.slice(lastColon + 1).includes('.')) {
    const v4 = raw.slice(lastColon + 1).split('.').map(Number);
    if (v4.length !== 4 || v4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    expanded = `${raw.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = expanded.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 0)) {
    return null;
  }

  const allHex = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (allHex.length !== 8) return null;
  const groups = allHex.map((h) => (/^[0-9a-f]{1,4}$/i.test(h) ? parseInt(h, 16) : -1));
  return groups.some((n) => n < 0) ? null : groups;
}

const ipv4FromWords = (hi, lo) => `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;

function isPrivateIp(address) {
  const raw = String(address || '').trim().toLowerCase();
  if (!raw) return true;
  if (net.isIPv4(raw)) return isPrivateIpv4(raw);
  if (!net.isIPv6(raw)) return true;

  const g = parseIpv6Groups(raw);
  if (!g) return true;

  const zeroPrefix = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
  // ::, ::1, and IPv4-compatible ::a.b.c.d
  if (zeroPrefix && g[5] === 0) {
    if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    return isPrivateIpv4(ipv4FromWords(g[6], g[7]));
  }
  // IPv4-mapped ::ffff:a.b.c.d
  if (zeroPrefix && g[5] === 0xffff) {
    return isPrivateIpv4(ipv4FromWords(g[6], g[7]));
  }
  // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b && ((g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) || g[2] === 0x0001)) {
    return true;
  }
  // ULA fc00::/7, link/site-local fe80::/10 & fec0::/10, multicast ff00::/8, doc 2001:db8::/32
  if ((g[0] & 0xfe00) === 0xfc00) return true;
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;
  if ((g[0] & 0xff00) === 0xff00) return true;
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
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
  if (net.isIP(host)) return !isPrivateIp(host);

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
    const head = buf.subarray(0, 6).toString('ascii');
    return head === 'GIF87a' || head === 'GIF89a';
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

async function readStreamCapped(resp, maxBytes, controller) {
  const declared = Number(resp.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    controller.abort();
    return null;
  }

  if (!resp.body || typeof resp.body.getReader !== 'function') {
    const buf = Buffer.from(await resp.arrayBuffer());
    return buf.length > 0 && buf.length <= maxBytes ? buf : null;
  }

  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        controller.abort();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return total > 0 ? Buffer.concat(chunks, total) : null;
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

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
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
    if (!ALLOWED_MIMES.has(contentType)) return null;

    const buffer = await readStreamCapped(resp, REMOTE_IMG_LIMIT_BYTES, controller);
    if (!buffer || !isValidImageBuffer(buffer, contentType)) return null;
    return `data:${contentType};base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function resolveImageSource(src) {
  const trimmed = String(src || '').trim();
  if (!trimmed) return null;
  if (/^file:\/\//i.test(trimmed)) return readLocalImage(trimmed);
  if (/^https?:\/\//i.test(trimmed)) return fetchRemoteImage(trimmed);
  return null;
}

// Offscreen print windows run with network/JS disabled, so external images are pre-inlined as Data URIs
async function inlineExternalImages(sanitizedHtml) {
  const imgTagRe = /<img\b[^>]*\bsrc="([^"]+)"[^>]*\/?>/gi;
  const matches = [...sanitizedHtml.matchAll(imgTagRe)];
  if (matches.length === 0) return sanitizedHtml;

  const externalUrls = [...new Set(
    matches
      .map((m) => m[1])
      .filter((src) => !/^data:image\//i.test(src.trim()))
  )].slice(0, MAX_EXTERNAL_IMAGES);

  if (externalUrls.length === 0) return sanitizedHtml;

  const cache = new Map();
  await Promise.all(
    externalUrls.map(async (rawSrc) => {
      cache.set(rawSrc, await resolveImageSource(rawSrc.replace(/&amp;/g, '&')));
    })
  );

  return sanitizedHtml.replace(imgTagRe, (tag, rawSrc) => {
    if (/^data:image\//i.test(rawSrc.trim())) return tag;
    const dataUrl = cache.get(rawSrc);
    if (dataUrl) return tag.replace(`src="${rawSrc}"`, `src="${dataUrl}"`);
    return '<span class="img-missing">[外链图片受来源限制未能加载]</span>';
  });
}

module.exports = {
  inlineExternalImages,
  isPrivateIp,
  isValidImageBuffer
};
