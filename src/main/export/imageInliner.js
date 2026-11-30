/**
 * 模块名称：外部图片安全离线内联器（含 SSRF 与文件魔数校验）
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：将富文本中的本地或远程图片安全转为 Base64 Data URI 离线嵌入，拦截内网 IPv4/IPv6 地址、
 *           限制单图体积与重定向跳数，并校验图片二进制头防止伪造文件读取。
 */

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

const ALLOWED_IMAGE_MIMES = new Set(Object.values(EXT_TO_MIME));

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
    const v4Parts = raw.slice(lastColon + 1).split('.').map(Number);
    if (v4Parts.length !== 4 || v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((v4Parts[0] << 8) | v4Parts[1]).toString(16);
    const lo = ((v4Parts[2] << 8) | v4Parts[3]).toString(16);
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

function ipv4FromGroups(hi, lo) {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isPrivateIp(address) {
  const raw = String(address || '').trim().toLowerCase();
  if (!raw) return true;
  if (net.isIPv4(raw)) return isPrivateIpv4(raw);
  if (!net.isIPv6(raw)) return true;

  const g = parseIpv6Groups(raw);
  if (!g) return true;

  const allPrefixZero = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
  // :: / ::1 / IPv4-compatible ::a.b.c.d
  if (allPrefixZero && g[5] === 0) {
    if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    return isPrivateIpv4(ipv4FromGroups(g[6], g[7]));
  }
  // IPv4-mapped ::ffff:a.b.c.d
  if (allPrefixZero && g[5] === 0xffff) {
    return isPrivateIpv4(ipv4FromGroups(g[6], g[7]));
  }
  // NAT64 well-known 64:ff9b::/96 & local-use 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b && ((g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) || g[2] === 0x0001)) {
    return true;
  }
  // Unique-local fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8, doc 2001:db8::/32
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

async function readResponseWithLimit(resp, maxBytes, controller) {
  const declaredLen = Number(resp.headers.get('content-length'));
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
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
    if (!ALLOWED_IMAGE_MIMES.has(contentType)) return null;

    const buffer = await readResponseWithLimit(resp, REMOTE_IMG_LIMIT_BYTES, controller);
    if (!buffer || !isValidImageBuffer(buffer, contentType)) return null;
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
