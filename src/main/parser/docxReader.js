const zlib = require('zlib');
const { extractDocxToMarkdown: extractDocxCore } = require('../../../packages/core/docxReader');
const { extractZipEntry } = require('../utils/zip');

function extractDocxToMarkdown(buffer, options = {}) {
  return extractDocxCore(buffer, {
    ...options,
    inflate: (slice, opts) => zlib.inflateRawSync(slice, opts)
  });
}

module.exports = {
  extractZipEntry,
  extractDocxToMarkdown
};
