const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const {
  buildSmartFilename,
  extractTitle,
  formatTxtContent,
  escapeHtml
} = require('../src/main/parser/filename');
const { detectDialogueTurns } = require('../src/main/parser/dialogue');
const { renderMarkdownBlocks } = require('../src/main/parser/markdown');
const { stripHtmlTags, shouldUseRichHtml, sanitizeRichHtml } = require('../src/main/parser/htmlSanitizer');
const {
  buildTextDocumentHtml,
  buildRichDocumentHtml,
  buildImageDocumentHtml
} = require('../src/main/export/htmlBuilder');
const {
  inlineExternalImages,
  isPrivateIp,
  isValidImageBuffer
} = require('../src/main/export/imageInliner');
const { AppStore } = require('../src/main/store');
const { isAllowedOutputFile } = require('../src/main/ipc');
const { exportTxtFile, cleanupOldFiles } = require('../src/main/export/fileExporter');
const {
  getWinScriptPath,
  copyFileToClipboard,
  inspectMacPasteboard
} = require('../src/main/platform/bridge');
const pwaParser = require('../docs/parser');
const golden = require('./fixtures/parser-golden.json');

async function run() {
  const fixedDate = new Date(2026, 10, 27, 14, 35);
  let passed = 0;

  function test(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed += 1;
        console.log(`  ✓ ${name}`);
      });
  }

  console.log('Running desktop, PWA & security unit tests...');

  await test('跨端黄金用例：桌面端与 PWA 智能文件名、对话检测、表格解析一致', () => {
    for (const c of golden.filenameCases) {
      assert.strictEqual(buildSmartFilename(c.input, c.ext, fixedDate).fileName, c.expectedFileName);
      assert.strictEqual(pwaParser.buildSmartFilename(c.input, c.ext, fixedDate).fileName, c.expectedFileName);
    }

    const dTurns = detectDialogueTurns(golden.dialogueCase.input);
    const pTurns = pwaParser.detectDialogueTurns(golden.dialogueCase.input);
    assert.strictEqual(dTurns.length, golden.dialogueCase.expectedTurns);
    assert.strictEqual(pTurns.length, golden.dialogueCase.expectedTurns);
    assert.strictEqual(dTurns[0].speaker, golden.dialogueCase.firstSpeaker);
    assert.strictEqual(pTurns[1].speaker, golden.dialogueCase.secondSpeaker);

    assert.strictEqual(detectDialogueTurns(golden.articleCase), null);
    assert.strictEqual(pwaParser.detectDialogueTurns(golden.articleCase), null);

    const pMdBlocks = pwaParser.parseMarkdownToBlocks(golden.markdownTableCase);
    assert.strictEqual(pMdBlocks.find((b) => b.type === 'table').rows.length, 2);
    const pTsvBlocks = pwaParser.parseMarkdownToBlocks(golden.tsvTableCase);
    assert.strictEqual(pTsvBlocks.find((b) => b.type === 'table').headers[0], '姓名');
  });

  await test('代码围栏带附加参数且行首三反引号行内代码不被误判为代码块', () => {
    const { input, expectedLang, expectedBody } = golden.codeFenceInfoCase;
    const desktopHtml = renderMarkdownBlocks(input);
    assert(desktopHtml.includes(`<div class="code-lang">${expectedLang}</div>`));
    assert(desktopHtml.includes('const x = 1 &lt; 2;'));

    const pwaBlocks = pwaParser.parseMarkdownToBlocks(input);
    assert.strictEqual(pwaBlocks.length, 1);
    assert.strictEqual(pwaBlocks[0].type, 'code');
    assert.strictEqual(pwaBlocks[0].lang, expectedLang);
    assert.strictEqual(pwaBlocks[0].text, expectedBody);

    const inlineTriple = '```foo``` 是行内代码\n下一段正常正文';
    const inlineDesktop = renderMarkdownBlocks(inlineTriple);
    assert(!inlineDesktop.includes('class="code-wrap"'));
    assert(inlineDesktop.includes('是行内代码'));
    assert(inlineDesktop.includes('下一段正常正文'));

    const inlinePwa = pwaParser.parseMarkdownToBlocks(inlineTriple);
    assert.strictEqual(inlinePwa.some((b) => b.type === 'code'), false);
    assert(inlinePwa.some((b) => b.type === 'paragraph' && b.lines.join('\n').includes('下一段正常正文')));

    const dialogueWithInline = '我：```foo``` 是行内代码\n\n助手：收到，继续说明。';
    assert.strictEqual(detectDialogueTurns(dialogueWithInline).length, 2);
    assert.strictEqual(pwaParser.detectDialogueTurns(dialogueWithInline).length, 2);
  });

  await test('智能文件名规避 Windows 保留名与空白文本', () => {
    assert.strictEqual(extractTitle('CON'), '长文文档');
    assert.strictEqual(extractTitle('   \n---\n   '), '长文文档');
  });

  await test('TXT 导出包含 UTF-8 BOM 与 CRLF 换行', () => {
    const out = formatTxtContent('第一行\n第二行\r\n第三行');
    assert.strictEqual(out.charCodeAt(0), 0xfeff);
    assert.strictEqual(out.slice(1), '第一行\r\n第二行\r\n第三行');
  });

  await test('Markdown 渲染严格转义脚本标签并支持代码块与表格', () => {
    const text = '# 标题\n\n包含 **加粗** 和 `<script>alert(1)</script>`\n\n```js\nconst x = 1 < 2;\n```';
    const html = buildTextDocumentHtml(text, { pdfStyle: 'mobile', detectDialogue: true, createdAt: fixedDate });
    assert(!html.includes('<script>alert(1)</script>'));
    assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert(html.includes('<strong>加粗</strong>'));
    assert(html.includes('class="code-wrap"'));
    assert.strictEqual(escapeHtml('<a>"b"</a>'), '&lt;a&gt;&quot;b&quot;&lt;/a&gt;');

    const tblHtml = buildTextDocumentHtml(golden.markdownTableCase, { pdfStyle: 'mobile', detectDialogue: false, createdAt: fixedDate });
    assert(tblHtml.includes('<table>'));
    assert(tblHtml.includes('style="text-align:right">1200元</td>'));
  });

  await test('富文本净化器保留表格、合并单元格与图片并正确处理转义尖括号', () => {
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

    const richDoc = buildRichDocumentHtml(clean, { pdfStyle: 'mobile', plainText: '汇总报表', createdAt: fixedDate });
    assert(richDoc.includes('图文表格'));
    const imgDoc = buildImageDocumentHtml(['data:image/png;base64,AAAA'], { pdfStyle: 'mobile', createdAt: fixedDate });
    assert(imgDoc.includes('图片转档'));
    const textWithImg = buildTextDocumentHtml('附带图片测试', {
      pdfStyle: 'mobile',
      extraImages: ['data:image/png;base64,BBBB', 'javascript:evil'],
      createdAt: fixedDate
    });
    assert(textWithImg.includes('data:image/png;base64,BBBB'));
    assert(!textWithImg.includes('javascript:evil'));
  });

  await test('图片内联器保留超过 20 张已内联 Data URI，并拦截私网 SSRF 与伪造本地文件', async () => {
    const manyDataImgs = Array.from({ length: 24 }, (_, idx) => `<img src="data:image/png;base64,IMG${idx}" />`).join('');
    const preserved = await inlineExternalImages(manyDataImgs);
    assert.strictEqual((preserved.match(/data:image\/png;base64,IMG/g) || []).length, 24);
    assert(!preserved.includes('img-missing'));

    assert.strictEqual(isPrivateIp('127.0.0.1'), true);
    assert.strictEqual(isPrivateIp('10.0.0.5'), true);
    assert.strictEqual(isPrivateIp('169.254.169.254'), true);
    assert.strictEqual(isPrivateIp('192.168.1.10'), true);
    assert.strictEqual(isPrivateIp('::1'), true);
    assert.strictEqual(isPrivateIp('0:0:0:0:0:0:0:1'), true);
    assert.strictEqual(isPrivateIp('0000::1'), true);
    assert.strictEqual(isPrivateIp('::ffff:127.0.0.1'), true);
    assert.strictEqual(isPrivateIp('::ffff:7f00:1'), true);
    assert.strictEqual(isPrivateIp('64:ff9b::127.0.0.1'), true);
    assert.strictEqual(isPrivateIp('fc00::1'), true);
    assert.strictEqual(isPrivateIp('fe80::1'), true);
    assert.strictEqual(isPrivateIp('2001:db8::1'), true);
    assert.strictEqual(isPrivateIp('8.8.8.8'), false);
    assert.strictEqual(isPrivateIp('2606:4700:4700::1111'), false);
    assert.strictEqual(isValidImageBuffer(Buffer.from('plain text'), 'image/png'), false);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-img-'));
    try {
      const secretTxt = path.join(tmpDir, 'secret.txt');
      const fakePng = path.join(tmpDir, 'fake.png');
      const realPng = path.join(__dirname, '..', 'assets', 'icon.png');
      fs.writeFileSync(secretTxt, 'TOP_SECRET_KEY', 'utf8');
      fs.writeFileSync(fakePng, 'NOT_A_REAL_PNG', 'utf8');

      const mixedHtml = [
        `<img src="${pathToFileURL(secretTxt).href}" />`,
        `<img src="${pathToFileURL(fakePng).href}" />`,
        `<img src="${pathToFileURL(realPng).href}" />`,
        `<img src="http://127.0.0.1:9/private.png" />`
      ].join('');

      const out = await inlineExternalImages(mixedHtml);
      assert(!out.includes(Buffer.from('TOP_SECRET_KEY').toString('base64')));
      assert(!out.includes(Buffer.from('NOT_A_REAL_PNG').toString('base64')));
      assert(out.includes('data:image/png;base64,'));
      assert.strictEqual((out.match(/img-missing/g) || []).length, 3);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('IPC 文件目录边界校验严格拒绝输出目录外路径与符号链接逃逸', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-ipc-'));
    try {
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
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  await test('设置存储持久化写入并校验磁盘与增量字段合法性', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-store-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify({ format: 'invalid', cleanupDays: 999, autoPaste: 'yes' }),
        'utf8'
      );
      const store = new AppStore(tmpDir);
      assert.strictEqual(store.getSettings().format, 'pdf');
      assert.strictEqual(store.getSettings().cleanupDays, 7);
      assert.strictEqual(store.getSettings().autoPaste, true);
      store.updateSettings({ format: 'txt', pdfStyle: 'a4', cleanupDays: 30, preserveRichFormat: false });
      const reloaded = new AppStore(tmpDir);
      assert.strictEqual(reloaded.getSettings().format, 'txt');
      assert.strictEqual(reloaded.getSettings().pdfStyle, 'a4');
      assert.strictEqual(reloaded.getSettings().cleanupDays, 30);
      assert.strictEqual(reloaded.getSettings().preserveRichFormat, false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('TXT 导出重名自动递增并按保留天数清理旧文件', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-gen-'));
    try {
      const f1 = await exportTxtFile('测试长文第一版\n内容 A', tmpDir, fixedDate);
      const f2 = await exportTxtFile('测试长文第一版\n内容 B', tmpDir, fixedDate);
      assert.notStrictEqual(f1.filePath, f2.filePath);
      assert(f2.fileName.includes('_2.txt'));
      assert.strictEqual(fs.readFileSync(f1.filePath, 'utf8').charCodeAt(0), 0xfeff);

      const expired = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      fs.utimesSync(f1.filePath, expired, expired);
      assert.strictEqual(cleanupOldFiles(tmpDir, 7), 1);
      assert(!fs.existsSync(f1.filePath));
      assert(fs.existsSync(f2.filePath));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('Windows 剪贴板与粘贴桥接脚本完整存在', () => {
    const psPath = getWinScriptPath();
    assert(fs.existsSync(psPath));
    const script = fs.readFileSync(psPath, 'utf8');
    assert(script.includes('SetFileDropList'));
    assert(script.includes('SendInput'));
    assert(script.includes('FromBase64String'));
  });

  if (process.platform === 'darwin') {
    await test('macOS 原生辅助程序将文件对象写入系统剪贴板', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-mac-'));
      try {
        const f = await exportTxtFile('剪贴板写入实测文本\n核验文件对象格式', tmpDir, fixedDate);
        const res = await copyFileToClipboard(f.filePath);
        assert.strictEqual(res.copied, true);
        const info = await inspectMacPasteboard();
        assert(info && Array.isArray(info.filePaths));
        assert(info.filePaths.some((p) => fs.realpathSync(p) === fs.realpathSync(f.filePath)));
        assert(info.types.includes('public.file-url'));
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  }

  console.log(`\nAll ${passed} tests passed!`);
}

run().catch((err) => {
  console.error('\nTest failed:', err);
  process.exit(1);
});
