const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = function registerMiniProgramTests(test) {
  test('共享内核 packages/core 与 miniprogram/core 严格同步且零 Node 依赖', () => {
    const coreDir = path.join(__dirname, '..', 'packages', 'core');
    const mpCoreDir = path.join(__dirname, '..', 'miniprogram', 'core');
    const coreFiles = fs.readdirSync(coreDir).filter((f) => f.endsWith('.js')).sort();
    assert(coreFiles.length >= 13);

    for (const file of coreFiles) {
      const srcTxt = fs.readFileSync(path.join(coreDir, file), 'utf8');
      const mpTxt = fs.readFileSync(path.join(mpCoreDir, file), 'utf8');
      assert.strictEqual(mpTxt, srcTxt, `miniprogram/core/${file} 与 packages/core/${file} 不同步`);
      assert(!/require\(['"](?:fs|path|zlib|crypto|os|net|dns)['"]\)/.test(mpTxt), `${file} 不应依赖 Node 内置模块`);
      assert(!/\bBuffer\./.test(mpTxt), `${file} 不应直接引用 Node Buffer`);
    }
  });

  test('纯 JS 字节编码、Store-ZIP Word 双向读写与 PDF 1.4 打包器', () => {
    const { encodeUtf8, decodeUtf8, base64ToBytes } = require('../miniprogram/core/bytes');
    const sampleUtf8 = '秒贴小程序 🧪 ΔG‡ = -RT ln(K)';
    assert.strictEqual(decodeUtf8(encodeUtf8(sampleUtf8)), sampleUtf8);
    assert.strictEqual(decodeUtf8(base64ToBytes('SGVsbG8=')), 'Hello');

    const mpDocx = require('../miniprogram/core/docxBuilder');
    const mpReader = require('../miniprogram/core/docxReader');
    const builtDocx = mpDocx.buildDocxBuffer(
      { text: '# 小程序测试文档\n\n| 列A | 列B |\n| --- | --- |\n| 值1 | 值2 |' },
      { theme: 'swiss', detectDialogue: false }
    );
    assert(builtDocx.bytes instanceof Uint8Array);
    assert.strictEqual(builtDocx.bytes[0], 0x50);
    assert.strictEqual(builtDocx.bytes[1], 0x4b);
    const roundTripMd = mpReader.extractDocxToMarkdown(builtDocx.bytes);
    assert(roundTripMd.includes('小程序测试文档'));
    assert(roundTripMd.includes('值1'));

    const { buildPdfFromJpegPages, parseMarkdownBlocks } = require('../miniprogram/services/canvasExporter');
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdfBytes = buildPdfFromJpegPages([{ pxWidth: 400, pxHeight: 600, jpegBytes: fakeJpeg }], 390, 640);
    const pdfStr = decodeUtf8(pdfBytes);
    assert(pdfStr.startsWith('%PDF-1.4'));
    assert(pdfStr.includes('/Subtype /Image'));
    assert(pdfStr.includes('%%EOF'));

    const parsedBlocks = parseMarkdownBlocks('# 标题\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n- [x] 已完成\n\n$$\\Delta G = -RT\\ln K$$');
    assert(parsedBlocks.some((b) => b.type === 'heading'));
    assert(parsedBlocks.some((b) => b.type === 'table'));
    assert(parsedBlocks.some((b) => b.type === 'listItem' && b.text.includes('☑')));
    assert(parsedBlocks.some((b) => b.type === 'formula' && b.text.includes('Δ')));
  });

  test('小程序离线导出器：Word / MD / TXT 脱敏导出与聊天文件回导闭环', async () => {
    const tmpMpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-mp-'));
    const prevWx = global.wx;
    try {
      global.wx = {
        env: { USER_DATA_PATH: tmpMpDir },
        getFileSystemManager: () => ({
          accessSync: (p) => fs.accessSync(p),
          mkdirSync: (p, r) => fs.mkdirSync(p, { recursive: Boolean(r) }),
          writeFileSync: (p, data, enc) => {
            if (data instanceof ArrayBuffer) fs.writeFileSync(p, Buffer.from(data));
            else fs.writeFileSync(p, data, enc || 'utf8');
          },
          readFileSync: (p, enc) => {
            if (enc) return fs.readFileSync(p, enc);
            const b = fs.readFileSync(p);
            return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
          },
          statSync: (p) => fs.statSync(p),
          copyFileSync: (a, b) => fs.copyFileSync(a, b),
          unlinkSync: (p) => fs.unlinkSync(p)
        })
      };

      const mpExporter = require('../miniprogram/services/exporter');
      const mpSettings = { format: 'docx', theme: 'fresh', redactEnabled: true, detectDialogue: false };
      const docxRec = await mpExporter.exportDocument(
        { text: '# 客户清单\n\n联系电话：138-1234-5678' },
        mpSettings,
        null
      );
      assert.strictEqual(docxRec.format, 'docx');
      assert.strictEqual(docxRec.redactHitCount, 1);
      assert(fs.existsSync(docxRec.filePath));
      const imported = mpExporter.importLocalChatFile({ name: docxRec.fileName, path: docxRec.filePath });
      assert(imported.text.includes('138-••••-5678'));
      assert(!imported.text.includes('1234'));

      const mdRec = await mpExporter.exportDocument(
        { text: '# 笔记\n\n邮箱 testuser@example.com' },
        { ...mpSettings, format: 'md' },
        null
      );
      const mdOut = fs.readFileSync(mdRec.filePath, 'utf8');
      assert(mdOut.includes('te•••r@example.com'));

      const txtRec = await mpExporter.exportDocument(
        { text: '第一行\n第二行' },
        { ...mpSettings, format: 'txt', redactEnabled: false },
        null
      );
      const txtOut = fs.readFileSync(txtRec.filePath, 'utf8');
      assert(txtOut.startsWith('\uFEFF'));
      assert(txtOut.includes('第一行\r\n第二行'));
    } finally {
      global.wx = prevWx;
      fs.rmSync(tmpMpDir, { recursive: true, force: true });
    }
  });
};
