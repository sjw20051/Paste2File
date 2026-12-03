const {
  encodeUtf8,
  decodeUtf8,
  concatBytes,
  readUint16LE,
  readUint32LE,
  writeUint16LE,
  writeUint32LE
} = require('./bytes');

const DEFAULT_MAX_EXTRACT_BYTES = 20 * 1024 * 1024;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let c = 0xffffffff;
  for (let i = 0; i < arr.length; i += 1) {
    c = CRC32_TABLE[(c ^ arr[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return encodeUtf8(String(data));
}

// 打包标准 PKWARE ZIP：提供 options.deflate 时使用 Deflate(8)，否则使用无依赖 Store(0)
function buildZipBytes(entries, options = {}) {
  const deflate = typeof options.deflate === 'function' ? options.deflate : null;
  const method = deflate ? 8 : 0;
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.name);
    const dataBytes = toUint8Array(entry.data);
    const payloadBytes = deflate ? toUint8Array(deflate(dataBytes)) : dataBytes;
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30);
    writeUint32LE(localHeader, 0x04034b50, 0);
    writeUint16LE(localHeader, 20, 4);
    writeUint16LE(localHeader, 0x0800, 6); // UTF-8 filename flag
    writeUint16LE(localHeader, method, 8);
    writeUint16LE(localHeader, 0, 10);
    writeUint16LE(localHeader, 0, 12);
    writeUint32LE(localHeader, checksum, 14);
    writeUint32LE(localHeader, payloadBytes.length, 18);
    writeUint32LE(localHeader, dataBytes.length, 22);
    writeUint16LE(localHeader, nameBytes.length, 26);
    writeUint16LE(localHeader, 0, 28);

    localParts.push(localHeader, nameBytes, payloadBytes);

    const centralHeader = new Uint8Array(46);
    writeUint32LE(centralHeader, 0x02014b50, 0);
    writeUint16LE(centralHeader, 20, 4);
    writeUint16LE(centralHeader, 20, 6);
    writeUint16LE(centralHeader, 0x0800, 8);
    writeUint16LE(centralHeader, method, 10);
    writeUint16LE(centralHeader, 0, 12);
    writeUint16LE(centralHeader, 0, 14);
    writeUint32LE(centralHeader, checksum, 16);
    writeUint32LE(centralHeader, payloadBytes.length, 20);
    writeUint32LE(centralHeader, dataBytes.length, 24);
    writeUint16LE(centralHeader, nameBytes.length, 28);
    writeUint16LE(centralHeader, 0, 30);
    writeUint16LE(centralHeader, 0, 32);
    writeUint16LE(centralHeader, 0, 34);
    writeUint16LE(centralHeader, 0, 36);
    writeUint32LE(centralHeader, 0, 38);
    writeUint32LE(centralHeader, offset, 42);

    centralParts.push(centralHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + payloadBytes.length;
  }

  const centralDir = concatBytes(centralParts);
  const eocd = new Uint8Array(22);
  writeUint32LE(eocd, 0x06054b50, 0);
  writeUint16LE(eocd, 0, 4);
  writeUint16LE(eocd, 0, 6);
  writeUint16LE(eocd, entries.length, 8);
  writeUint16LE(eocd, entries.length, 10);
  writeUint32LE(eocd, centralDir.length, 12);
  writeUint32LE(eocd, offset, 16);
  writeUint16LE(eocd, 0, 20);

  return concatBytes([...localParts, centralDir, eocd]);
}

// 从 ZIP Central Directory 提取指定文本条目（支持 Store 与可选 inflate，限制解压体积防 ZIP 炸弹）
function extractZipEntry(rawBuffer, targetName, options = {}) {
  const maxOutputLength = Number(options.maxOutputLength) || DEFAULT_MAX_EXTRACT_BYTES;
  const inflate = typeof options.inflate === 'function' ? options.inflate : null;
  const bytes = rawBuffer instanceof Uint8Array
    ? rawBuffer
    : (rawBuffer instanceof ArrayBuffer ? new Uint8Array(rawBuffer) : null);

  if (!bytes || bytes.length < 22) {
    throw new Error('无效的 Word (.docx) 文件格式');
  }

  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= searchStart; i -= 1) {
    if (readUint32LE(bytes, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('无法定位 .docx 归档目录，文件可能已损坏');
  }

  const centralDirSize = readUint32LE(bytes, eocdOffset + 12);
  const centralDirOffset = readUint32LE(bytes, eocdOffset + 16);
  let pos = centralDirOffset;
  const end = Math.min(bytes.length, centralDirOffset + centralDirSize);

  while (pos + 46 <= end && readUint32LE(bytes, pos) === 0x02014b50) {
    const method = readUint16LE(bytes, pos + 10);
    const compSize = readUint32LE(bytes, pos + 20);
    const uncompSize = readUint32LE(bytes, pos + 24);
    const nameLen = readUint16LE(bytes, pos + 28);
    const extraLen = readUint16LE(bytes, pos + 30);
    const commentLen = readUint16LE(bytes, pos + 32);
    const localHeaderOffset = readUint32LE(bytes, pos + 42);
    const name = decodeUtf8(bytes.subarray(pos + 46, pos + 46 + nameLen));

    if (name === targetName) {
      if (uncompSize > maxOutputLength) {
        throw new Error('文档内部条目体积超出安全上限');
      }
      if (localHeaderOffset + 30 > bytes.length || readUint32LE(bytes, localHeaderOffset) !== 0x04034b50) {
        throw new Error('Word 内部条目偏移异常');
      }
      const lNameLen = readUint16LE(bytes, localHeaderOffset + 26);
      const lExtraLen = readUint16LE(bytes, localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > bytes.length) {
        throw new Error('Word 内部条目数据不完整');
      }
      const rawSlice = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        if (rawSlice.length > maxOutputLength) throw new Error('文档内部条目体积超出安全上限');
        return decodeUtf8(rawSlice);
      }
      if (method === 8) {
        if (!inflate) {
          throw new Error('当前环境不支持读取 Deflate 压缩的 .docx，请导出为 .txt/.md 或在桌面端打开');
        }
        try {
          return decodeUtf8(toUint8Array(inflate(rawSlice, { maxOutputLength })));
        } catch (err) {
          if (err && err.code === 'ERR_BUFFER_TOO_LARGE') {
            throw new Error('文档内部条目解压体积超出安全上限');
          }
          throw err;
        }
      }
      throw new Error(`不支持的压缩方式：${method}`);
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return '';
}

module.exports = {
  DEFAULT_MAX_EXTRACT_BYTES,
  crc32,
  buildZipBytes,
  extractZipEntry
};
