// 纯 JS UTF-8 / Base64 / 字节操作工具（不依赖 Node Buffer 或浏览器 TextEncoder）

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64_CHARS.length; i += 1) {
    table[BASE64_CHARS.charCodeAt(i)] = i;
  }
  return table;
})();

function encodeUtf8(input) {
  const str = String(input || '');
  const out = [];
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code <= 0x7f) {
      out.push(code);
    } else if (code <= 0x7ff) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code <= 0xffff) {
      out.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

function decodeUtf8(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  const parts = [];
  let i = 0;
  while (i < arr.length) {
    const b0 = arr[i];
    if (b0 < 0x80) {
      parts.push(String.fromCharCode(b0));
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < arr.length) {
      const code = ((b0 & 0x1f) << 6) | (arr[i + 1] & 0x3f);
      parts.push(String.fromCharCode(code));
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < arr.length) {
      const code = ((b0 & 0x0f) << 12) | ((arr[i + 1] & 0x3f) << 6) | (arr[i + 2] & 0x3f);
      parts.push(String.fromCharCode(code));
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < arr.length) {
      const cp = ((b0 & 0x07) << 18) | ((arr[i + 1] & 0x3f) << 12) | ((arr[i + 2] & 0x3f) << 6) | (arr[i + 3] & 0x3f);
      if (cp <= 0x10ffff) {
        parts.push(String.fromCodePoint(cp));
      } else {
        parts.push('\ufffd');
      }
      i += 4;
    } else {
      parts.push('\ufffd');
      i += 1;
    }
  }
  return parts.join('');
}

function base64ToBytes(base64) {
  const clean = String(base64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  if (len === 0) return new Uint8Array(0);

  let pad = 0;
  if (clean[len - 1] === '=') pad += 1;
  if (clean[len - 2] === '=') pad += 1;

  const outLen = Math.max(0, Math.floor((len * 3) / 4) - pad);
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : -1;
    const v2 = c2 < 128 ? BASE64_LOOKUP[c2] : -1;
    const v3 = c3 < 128 ? BASE64_LOOKUP[c3] : -1;
    if (v0 < 0 || v1 < 0) break;

    const triple = (v0 << 18) | (v1 << 12) | ((v2 < 0 ? 0 : v2) << 6) | (v3 < 0 ? 0 : v3);
    if (outIdx < outLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (v2 >= 0 && outIdx < outLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (v3 >= 0 && outIdx < outLen) out[outIdx++] = triple & 0xff;
  }

  return out;
}

function concatBytes(arrays) {
  let total = 0;
  for (const arr of arrays) total += arr.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function readUint16LE(u8, off) {
  return u8[off] | (u8[off + 1] << 8);
}

function readUint32LE(u8, off) {
  return (u8[off] | (u8[off + 1] << 8) | (u8[off + 2] << 16) | (u8[off + 3] << 24)) >>> 0;
}

function readUint16BE(u8, off) {
  return (u8[off] << 8) | u8[off + 1];
}

function readUint32BE(u8, off) {
  return ((u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3]) >>> 0;
}

function writeUint16LE(u8, val, off) {
  u8[off] = val & 0xff;
  u8[off + 1] = (val >>> 8) & 0xff;
}

function writeUint32LE(u8, val, off) {
  u8[off] = val & 0xff;
  u8[off + 1] = (val >>> 8) & 0xff;
  u8[off + 2] = (val >>> 16) & 0xff;
  u8[off + 3] = (val >>> 24) & 0xff;
}

module.exports = {
  encodeUtf8,
  decodeUtf8,
  base64ToBytes,
  concatBytes,
  readUint16LE,
  readUint32LE,
  readUint16BE,
  readUint32BE,
  writeUint16LE,
  writeUint32LE
};
