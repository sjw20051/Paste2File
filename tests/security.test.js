const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const {
  stripHtmlTags,
  shouldUseRichHtml,
  sanitizeRichHtml,
  sanitizeEditedDocumentHtml
} = require('../src/main/parser/htmlSanitizer');
const {
  buildRichDocumentHtml,
  buildImageDocumentHtml,
  buildTextDocumentHtml,
  buildPreviewHtml
} = require('../src/main/export/htmlBuilder');
const {
  inlineExternalImages,
  isPrivateIp,
  isValidImageBuffer
} = require('../src/main/export/imageInliner');
const { isAllowedOutputFile } = require('../src/main/ipc');
const { redactText, redactHtml, redactPayload } = require('../src/main/parser/redactor');
const { withTempDir } = require('./harness');

const FIXED_DATE = new Date(2026, 10, 27, 14, 35);

module.exports = function registerSecurityTests(test) {
  test('rich HTML sanitizer strips scripts/handlers while keeping table spans and safe images', () => {
    const dirty = '<div><script>alert(1)</script><table style="width:2000px"><tr><th colspan="2" align="center" style="text-align:right" onclick="evil()">汇总</th></tr><tr><td><img src="data:image/png;base64,AAAA" onerror="evil()" /><img src="javascript:alert(1)" /></td><td>100</td></tr></table></div>';
    assert.strictEqual(shouldUseRichHtml(dirty, '汇总 100'), true);
    assert.strictEqual(shouldUseRichHtml('<span>我：你好\n助手：你好</span>', '我：你好\n助手：你好'), false);

    const clean = sanitizeRichHtml(dirty);
    assert(!clean.includes('<script'));
    assert(!clean.includes('onclick'));
    assert(!clean.includes('onerror'));
    assert(!clean.includes('javascript:'));
    assert(!clean.includes('width:2000px'));
    assert(clean.includes('colspan="2"'));
    assert.strictEqual((clean.match(/style="text-align:/g) || []).length, 1);
    assert(clean.includes('data:image/png;base64,AAAA'));
    assert.strictEqual(stripHtmlTags('<td>List&lt;String&gt; &amp;lt;</td>').trim(), 'List<String> &lt;');

    const richDefault = buildRichDocumentHtml(clean, { pdfStyle: 'a4', theme: 'warmpaper', plainText: '汇总报表', createdAt: FIXED_DATE });
    assert(!richDefault.includes('图文表格'));
    assert(!richDefault.includes('生成时间：'));

    const richWithMeta = buildRichDocumentHtml(clean, {
      pdfStyle: 'a4',
      theme: 'warmpaper',
      plainText: '汇总报表',
      createdAt: FIXED_DATE,
      docOverrides: { showMeta: true }
    });
    assert(richWithMeta.includes('图文表格'));
    assert(richWithMeta.includes('生成时间：'));
    assert(richWithMeta.includes('暖杏手账 · A4 版式'));

    const imgDoc = buildImageDocumentHtml(['data:image/png;base64,AAAA'], {
      pdfStyle: 'mobile',
      createdAt: FIXED_DATE,
      docOverrides: { showMeta: true }
    });
    assert(imgDoc.includes('图片转档'));

    const textWithImg = buildTextDocumentHtml('附带图片测试', {
      pdfStyle: 'mobile',
      extraImages: ['data:image/png;base64,BBBB', 'javascript:evil'],
      createdAt: FIXED_DATE
    });
    assert(textWithImg.includes('data:image/png;base64,BBBB'));
    assert(!textWithImg.includes('javascript:evil'));
  });

  test('edited document HTML sanitizer preserves layout classes and converts inline highlight spans', () => {
    const dirtyEdited = '<div class="doc-body" contenteditable="true"><p>修改后正文 <span style="background-color:#fef08a">重点高亮</span></p><script>alert(1)</script><img src="data:image/png;base64,AAAA" onerror="evil()" /></div>';
    const cleanEdited = sanitizeEditedDocumentHtml(dirtyEdited);
    assert(cleanEdited.includes('class="doc-body"'));
    assert(cleanEdited.includes('<mark>重点高亮</mark>'));
    assert(!cleanEdited.includes('contenteditable'));
    assert(!cleanEdited.includes('<script'));
    assert(!cleanEdited.includes('onerror'));
  });

  test('image inliner blocks private IPv4/IPv6/NAT64 SSRF and verifies file magic bytes', async () => {
    const manyDataImgs = Array.from({ length: 24 }, (_, idx) => `<img src="data:image/png;base64,IMG${idx}" />`).join('');
    const preserved = await inlineExternalImages(manyDataImgs);
    assert.strictEqual((preserved.match(/data:image\/png;base64,IMG/g) || []).length, 24);
    assert(!preserved.includes('img-missing'));

    for (const addr of [
      '127.0.0.1', '10.0.0.5', '169.254.169.254', '192.168.1.10',
      '::1', '0:0:0:0:0:0:0:1', '0000::1', '::ffff:127.0.0.1',
      '::ffff:7f00:1', '64:ff9b::127.0.0.1', 'fc00::1', 'fe80::1', '2001:db8::1'
    ]) {
      assert.strictEqual(isPrivateIp(addr), true, `expected private IP: ${addr}`);
    }
    assert.strictEqual(isPrivateIp('8.8.8.8'), false);
    assert.strictEqual(isPrivateIp('2606:4700:4700::1111'), false);
    assert.strictEqual(isValidImageBuffer(Buffer.from('plain text'), 'image/png'), false);

    await withTempDir('paste2file-img-', async (tmpDir) => {
      const secretTxt = path.join(tmpDir, 'secret.txt');
      const fakePng = path.join(tmpDir, 'fake.png');
      const realPng = path.join(__dirname, '..', 'assets', 'icon.png');
      fs.writeFileSync(secretTxt, 'TOP_SECRET_KEY', 'utf8');
      fs.writeFileSync(fakePng, 'NOT_A_REAL_PNG', 'utf8');

      const mixedHtml = [
        `<img src="${pathToFileURL(secretTxt).href}" />`,
        `<img src="${pathToFileURL(fakePng).href}" />`,
        `<img src="${pathToFileURL(realPng).href}" />`,
        '<img src="http://127.0.0.1:9/private.png" />'
      ].join('');

      const out = await inlineExternalImages(mixedHtml);
      assert(!out.includes(Buffer.from('TOP_SECRET_KEY').toString('base64')));
      assert(!out.includes(Buffer.from('NOT_A_REAL_PNG').toString('base64')));
      assert(out.includes('data:image/png;base64,'));
      assert.strictEqual((out.match(/img-missing/g) || []).length, 3);
    });
  });

  test('IPC file guard rejects paths outside outputDir, subdirectories, and symlink escapes', async () => {
    await withTempDir('paste2file-ipc-', async (tmpRoot) => {
      const outputDir = path.join(tmpRoot, 'generated');
      const tmpSubDir = path.join(outputDir, '.tmp');
      fs.mkdirSync(tmpSubDir, { recursive: true });
      const insideFile = path.join(outputDir, 'ok.pdf');
      const tmpRenderFile = path.join(tmpSubDir, 'render.html');
      const outsideFile = path.join(tmpRoot, 'secret.txt');
      fs.writeFileSync(insideFile, 'ok');
      fs.writeFileSync(tmpRenderFile, '<html></html>');
      fs.writeFileSync(outsideFile, 'secret');

      assert.strictEqual(isAllowedOutputFile(insideFile, outputDir), true);
      assert.strictEqual(isAllowedOutputFile(tmpRenderFile, outputDir), false);
      assert.strictEqual(isAllowedOutputFile(outsideFile, outputDir), false);
      assert.strictEqual(isAllowedOutputFile(path.join(outputDir, '..', 'secret.txt'), outputDir), false);
      assert.strictEqual(isAllowedOutputFile(outputDir, outputDir), false);

      if (process.platform !== 'win32') {
        const linkPath = path.join(outputDir, 'escape.pdf');
        fs.symlinkSync(outsideFile, linkPath);
        assert.strictEqual(isAllowedOutputFile(linkPath, outputDir), false);
      }
    });
  });

  test('redactor masks PII, preserves HTML attributes, and validates Luhn on bank card numbers', () => {
    const sample = '电话 13812345678，身份证 620102199901011234，邮箱 testuser@demo.cn，密钥 sk-abc1234567890defghij，代号 内部项目X';
    const res = redactText(sample, {
      redactRules: { phone: true, idCard: true, email: true, secretKey: true, bankCard: true, ipv4: false },
      customRedactTerms: '内部项目X=>【某项目】'
    });
    assert(res.text.includes('138••••5678'));
    assert(res.text.includes('6201••••••••••1234'));
    assert(res.text.includes('te•••r@demo.cn'));
    assert(res.text.includes('[已脱敏密钥]'));
    assert(res.text.includes('【某项目】'));
    assert.strictEqual(res.hitCount, 5);

    const htmlIn = '<p data-phone="13812345678">联系：13812345678</p><img src="data:image/png;base64,13812345678AAAA" />';
    const htmlOut = redactHtml(htmlIn, {});
    assert(htmlOut.html.includes('data-phone="13812345678"'));
    assert(htmlOut.html.includes('data:image/png;base64,13812345678AAAA'));
    assert(htmlOut.html.includes('联系：138••••5678'));

    const off = redactPayload({ text: sample }, { redactEnabled: false });
    assert.strictEqual(off.applied, false);
    assert.strictEqual(off.payload.text, sample);

    const preview = buildPreviewHtml(
      {
        text: '原文',
        editedHtml: '<div class="doc-body"><p>联系 138-1234-5678，订单号 1234567890123456，项目 极光核心。</p></div>'
      },
      { format: 'pdf', redactEnabled: true, customRedactTerms: '极光核心=>【某项目】' }
    );
    assert(preview.includes('138-••••-5678'));
    assert(preview.includes('1234567890123456'));
    assert(preview.includes('【某项目】'));
    assert(!preview.includes('极光核心'));
  });

  test('ZIP reader enforces maxOutputLength against spoofed or oversized entries', () => {
    const { buildZipBuffer, extractZipEntry } = require('../src/main/utils/zip');
    const payload = 'A'.repeat(4096);
    const zipBuf = buildZipBuffer([{ name: 'word/document.xml', data: payload }]);
    assert.strictEqual(extractZipEntry(zipBuf, 'word/document.xml'), payload);

    assert.throws(
      () => extractZipEntry(zipBuf, 'word/document.xml', { maxOutputLength: 512 }),
      /安全上限/
    );

    const spoofed = Buffer.from(zipBuf);
    const cdOffset = spoofed.readUInt32LE(spoofed.length - 6);
    spoofed.writeUInt32LE(100, cdOffset + 24);
    assert.throws(
      () => extractZipEntry(spoofed, 'word/document.xml', { maxOutputLength: 512 }),
      /安全上限/
    );
  });
};
