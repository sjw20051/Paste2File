const zlib = require('zlib');
const {
  DEFAULT_MAX_EXTRACT_BYTES,
  crc32,
  buildZipBytes,
  extractZipEntry: extractZipEntryCore
} = require('../../../packages/core/zip');

function buildZipBuffer(entries) {
  return Buffer.from(buildZipBytes(entries, {
    deflate: (data) => zlib.deflateRawSync(data, { level: 6 })
  }));
}

function extractZipEntry(buffer, targetName, options = {}) {
  return extractZipEntryCore(buffer, targetName, {
    ...options,
    inflate: (slice, opts) => zlib.inflateRawSync(slice, opts)
  });
}

module.exports = {
  DEFAULT_MAX_EXTRACT_BYTES,
  crc32,
  buildZipBuffer,
  extractZipEntry
};
