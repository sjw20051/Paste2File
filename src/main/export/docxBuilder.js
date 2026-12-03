const zlib = require('zlib');
const { buildDocxBuffer: buildDocxCore } = require('../../../packages/core/docxBuilder');
const { buildZipBuffer } = require('../utils/zip');

function buildDocxBuffer(payload = {}, options = {}) {
  const res = buildDocxCore(payload, {
    ...options,
    deflate: (data) => zlib.deflateRawSync(data, { level: 6 })
  });
  return {
    title: res.title,
    mode: res.mode,
    buffer: Buffer.from(res.bytes)
  };
}

module.exports = {
  buildDocxBuffer,
  buildZipBuffer
};
