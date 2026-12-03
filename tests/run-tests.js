const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const {
  buildSmartFilename,
  buildConfiguredFilename,
  sanitizeCustomFilename,
  extractTitle,
  formatTxtContent,
  escapeHtml
} = require('../src/main/parser/filename');
const { detectDialogueTurns } = require('../src/main/parser/dialogue');
const { renderMarkdownBlocks } = require('../src/main/parser/markdown');
const { stripHtmlTags, shouldUseRichHtml, sanitizeRichHtml, sanitizeEditedDocumentHtml } = require('../src/main/parser/htmlSanitizer');
const { htmlToMarkdown, buildMarkdownDocument } = require('../src/main/parser/htmlToMarkdown');
const { extractZipEntry, extractDocxToMarkdown } = require('../src/main/parser/docxReader');
const { redactText, redactHtml, redactPayload } = require('../src/main/parser/redactor');
const { analyzeContent } = require('../src/main/parser/analyzer');
const {
  buildTextDocumentHtml,
  buildRichDocumentHtml,
  buildImageDocumentHtml,
  buildPreviewHtml,
  buildWatermarkLayer,
  injectDocumentToc
} = require('../src/main/export/htmlBuilder');
const { buildDocxBuffer } = require('../src/main/export/docxBuilder');
const {
  inlineExternalImages,
  isPrivateIp,
  isValidImageBuffer
} = require('../src/main/export/imageInliner');
const { AppStore } = require('../src/main/store');
const { createClipboardWatcher } = require('../src/main/clipboardWatcher');
const { collectDiagnostics } = require('../src/main/diagnostics');
const { isAllowedOutputFile } = require('../src/main/ipc');
const {
  exportTxtFile,
  exportMarkdownFile,
  exportDocxFile,
  exportHtmlFile,
  exportContent,
  readLocalDocumentFile,
  exportBatchFiles,
  exportMergedBatch,
  cleanupOldFiles
} = require('../src/main/export/fileExporter');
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

    const richDocDefault = buildRichDocumentHtml(clean, { pdfStyle: 'a4', theme: 'warmpaper', plainText: '汇总报表', createdAt: fixedDate });
    assert(!richDocDefault.includes('图文表格'));
    assert(!richDocDefault.includes('生成时间：'));
    assert(!richDocDefault.includes('已保留原表格结构'));
    assert(!richDocDefault.includes('含内嵌图片'));
    assert(!richDocDefault.includes('暖杏手账 · A4 版式'));
    const richDocWithMeta = buildRichDocumentHtml(clean, {
      pdfStyle: 'a4',
      theme: 'warmpaper',
      plainText: '汇总报表',
      createdAt: fixedDate,
      docOverrides: { showMeta: true }
    });
    assert(richDocWithMeta.includes('图文表格'));
    assert(richDocWithMeta.includes('生成时间：'));
    assert(richDocWithMeta.includes('已保留原表格结构'));
    assert(richDocWithMeta.includes('含内嵌图片'));
    assert(richDocWithMeta.includes('暖杏手账 · A4 版式'));
    const imgDoc = buildImageDocumentHtml(['data:image/png;base64,AAAA'], {
      pdfStyle: 'mobile',
      createdAt: fixedDate,
      docOverrides: { showMeta: true }
    });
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
      assert.strictEqual(store.getSettings().cleanupDays, 0);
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

  await test('内容结构分析引擎准确识别对话、结构化长文与空输入并估算页数', () => {
    const empty = analyzeContent({ text: '   ' });
    assert.strictEqual(empty.isEmpty, true);
    assert.strictEqual(empty.estimatedPages, 0);

    const dialogueStats = analyzeContent({ text: golden.dialogueCase.input }, { detectDialogue: true, pdfStyle: 'mobile' });
    assert.strictEqual(dialogueStats.mode, 'dialogue');
    assert.strictEqual(dialogueStats.dialogueTurns, golden.dialogueCase.expectedTurns);
    assert(dialogueStats.speakers.length >= 2);
    assert(dialogueStats.estimatedPages >= 1);

    const reportText = '# 一级标题\n\n## 第一节\n正文内容\n\n## 第二节\n```js\nconst a = 1;\n```\n\n| 列A | 列B |\n| --- | --- |\n| 1 | 2 |';
    const mdStats = analyzeContent({ text: reportText }, { detectDialogue: false, pdfStyle: 'a4' });
    assert.strictEqual(mdStats.mode, 'markdown');
    assert.strictEqual(mdStats.headingCount, 3);
    assert.strictEqual(mdStats.codeBlockCount, 1);
    assert.strictEqual(mdStats.tableCount, 1);
  });

  await test('多模板命名规则、八套实体出版主题、自动目录、安全水印与实时预览正常工作', () => {
    const fDate = buildConfiguredFilename('# 项目纪要\n正文', 'pdf', { filenamePattern: 'date_title' }, fixedDate);
    assert.strictEqual(fDate.fileName, '20261127_项目纪要.pdf');

    const fPrefix = buildConfiguredFilename('# 项目纪要\n正文', 'html', {
      filenamePattern: 'prefix_title',
      filenamePrefix: '秒贴'
    }, fixedDate);
    assert.strictEqual(fPrefix.fileName, '秒贴_项目纪要_1127_1435.html');

    const watermark = buildWatermarkLayer('<script>内部资料</script>');
    assert(watermark.includes('watermark-layer'));
    assert(!watermark.includes('<script>'));

    const reportHtml = buildTextDocumentHtml('# 总纲\n\n## 第一章 背景\n内容一\n\n## 第二章 方案\n内容二', {
      pdfStyle: 'a4',
      theme: 'business',
      fontScale: 'large',
      lineHeight: 'relaxed',
      includeToc: true,
      headerText: '秒贴测试页眉',
      watermarkText: '仅供内部参考',
      createdAt: fixedDate
    });
    assert(reportHtml.includes('class="doc-toc"'));
    assert(reportHtml.includes('内容目录（共 2 节）'));
    assert(reportHtml.includes('秒贴测试页眉'));
    assert(reportHtml.includes('data-doc-theme="business"'));
    assert(reportHtml.includes('watermark-layer'));

    const singleHeading = injectDocumentToc('<h2>唯一标题</h2><p>正文</p>', true);
    assert.strictEqual(singleHeading.tocHtml, '');

    const preview = buildPreviewHtml({ text: '# 预览标题\n\n测试正文' }, { format: 'pdf', theme: 'academic' });
    assert(!preview.includes('墨玉书卷'));
    assert(preview.includes('data-doc-theme="academic"'));
    assert(preview.includes('预览标题'));

    for (const [id, expectedName, expectedPaper] of [
      ['editorial', '象牙出版物', '#FAF8F4'],
      ['swiss', '瑞士网格', '#FFFFFF'],
      ['warmpaper', '暖杏手账', '#FDF8F0'],
      ['technical', '极简工程', '#FAFAFC']
    ]) {
      const pClean = buildPreviewHtml({ text: '# 主题验测\n正文' }, { format: 'pdf', theme: id });
      assert(!pClean.includes(expectedName), `默认纯净模式下不应输出主题名：${expectedName}`);
      assert(pClean.includes(`data-doc-theme="${id}"`), `缺少主题属性：${id}`);
      assert(pClean.includes(`--paper-bg: ${expectedPaper}`), `缺少纸张底色：${expectedPaper}`);

      const pMeta = buildPreviewHtml({ text: '# 主题验测\n正文' }, { format: 'pdf', theme: id, showDocMeta: true });
      assert(pMeta.includes(expectedName), `开启附加信息后缺少主题名：${expectedName}`);
    }
  });

  await test('独立 HTML 导出与多文件批量转档调度（含进度回调与非法扩展名容错）', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-batch-'));
    try {
      const inDir = path.join(tmpDir, 'in');
      const outDir = path.join(tmpDir, 'out');
      fs.mkdirSync(inDir, { recursive: true });

      const mdFile = path.join(inDir, 'note.md');
      const htmlFile = path.join(inDir, 'table.html');
      const badFile = path.join(inDir, 'binary.exe');
      fs.writeFileSync(mdFile, '# 批量测试文档\n\n## 第一节\n正文内容一\n\n## 第二节\n正文内容二', 'utf8');
      fs.writeFileSync(htmlFile, '<table><tr><th>指标</th><th>数值</th></tr><tr><td>耗时</td><td>12ms</td></tr></table>', 'utf8');
      fs.writeFileSync(badFile, 'MZ_FAKE', 'utf8');

      const singleHtml = await exportHtmlFile(
        { text: '# 单文件导出\n\n正文测试' },
        outDir,
        { theme: 'minimal', pdfStyle: 'a4', includeToc: false },
        fixedDate
      );
      assert(fs.existsSync(singleHtml.filePath));
      const singleHtmlContent = fs.readFileSync(singleHtml.filePath, 'utf8');
      const singleHtmlBody = singleHtmlContent.split('<body')[1] || '';
      assert(singleHtmlBody.includes('<footer class="doc-footer-stamp"><span>秒贴</span></footer>'));
      assert(!singleHtmlBody.includes('秒贴长文智能转档软件'));
      assert(!singleHtmlBody.includes('生成时间：'));

      const events = [];
      const summary = await exportBatchFiles(
        [mdFile, htmlFile, badFile],
        outDir,
        { format: 'html', theme: 'business', pdfStyle: 'a4', preserveRichFormat: true },
        (ev) => events.push(ev)
      );
      assert.strictEqual(summary.total, 3);
      assert.strictEqual(summary.succeeded, 2);
      assert.strictEqual(summary.failed, 1);
      assert(events.some((e) => e.status === 'processing'));
      assert(events.some((e) => e.status === 'done'));
      assert(events.some((e) => e.status === 'error'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('模板库管理、历史单条删除、统计汇总与系统诊断报告', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-store-ext-'));
    try {
      const store = new AppStore(tmpDir);
      store.updateSettings({
        format: 'html',
        theme: 'academic',
        fontScale: 'large',
        lineHeight: 'relaxed',
        watermarkText: '个人归档'
      });
      const tpl = store.saveCustomTemplate({ name: '科研论文摘录', desc: '墨青学术大字版' });
      assert(store.getTemplates().some((t) => t.id === tpl.id));

      store.resetSettings();
      assert.strictEqual(store.getSettings().format, 'pdf');
      assert.strictEqual(store.getSettings().theme, 'fresh');

      store.applyTemplate(tpl.id);
      assert.strictEqual(store.getSettings().format, 'html');
      assert.strictEqual(store.getSettings().theme, 'academic');
      assert.strictEqual(store.getSettings().watermarkText, '个人归档');

      assert.strictEqual(store.deleteCustomTemplate(tpl.id), true);
      assert(!store.getTemplates().some((t) => t.id === tpl.id));

      store.addHistory({
        id: 'rec_1',
        title: '测试一',
        fileName: '测试一.html',
        filePath: path.join(store.outputDir, '测试一.html'),
        format: 'html',
        mode: 'markdown',
        charCount: 320,
        sizeBytes: 4096,
        createdAt: new Date().toISOString()
      });
      assert.strictEqual(store.getStats().totalCount, 1);
      assert.strictEqual(store.getStats().totalChars, 320);
      assert.strictEqual(store.getStats().byFormat.html, 1);
      assert(store.deleteHistoryItem('rec_1'));
      assert.strictEqual(store.getHistory().length, 0);

      const diag = collectDiagnostics({
        outputDir: store.outputDir,
        registeredShortcut: 'CommandOrControl+Shift+V',
        shortcutLabel: '⌘ + ⇧ + V',
        shortcutError: null,
        accessibilityTrusted: true,
        stats: store.getStats()
      });
      assert.strictEqual(diag.identity.appName, '秒贴长文智能转档软件');
      assert.strictEqual(diag.identity.shortName, '秒贴');
      assert.strictEqual(diag.identity.version, 'V1.0');
      assert.strictEqual(diag.checks.length, 5);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('隐私脱敏引擎准确打码手机/身份证/邮箱/密钥与自定义词典且不破坏 HTML 标签', () => {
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
  });

  await test('增强 Markdown 解析：待办清单、高亮、删除线、脚注与离线数学/化学公式', () => {
    const md = [
      '- [x] 已完成事项',
      '- [ ] 待办事项',
      '正文包含 ==荧光高亮==、~~删除文字~~、H~2~O 与 ΔΔG^‡^，引用脚注[^1]。',
      '',
      '$$\\Delta G = \\frac{a}{b} + \\sqrt{x^2 + y^2}$$',
      '',
      '[^1]: 这是离线脚注说明。'
    ].join('\n');
    const html = renderMarkdownBlocks(md);
    assert(html.includes('class="task-list"'));
    assert(html.includes('task-done'));
    assert(html.includes('<mark>荧光高亮</mark>'));
    assert(html.includes('<del>删除文字</del>'));
    assert(html.includes('H<sub>2</sub>O'));
    assert(html.includes('ΔΔG<sup>‡</sup>'));
    assert(html.includes('class="math-block"'));
    assert(html.includes('class="math-frac"'));
    assert(html.includes('class="math-sqrt"'));
    assert(html.includes('class="footnotes"'));
    assert(html.includes('这是离线脚注说明。'));
  });

  await test('HTML 转 Markdown 反向清洗、纯原生 Word (.docx) 引擎与合订本合并导出', async () => {
    const rich = '<h2>实验结果</h2><table><tr><th>指标</th><th>数值</th></tr><tr><td>收率</td><td><strong>95%</strong></td></tr></table>';
    const md = htmlToMarkdown(rich);
    assert(md.includes('## 实验结果'));
    assert(md.includes('| 指标 | 数值 |'));
    assert(md.includes('**95%**'));

    const mdDoc = buildMarkdownDocument({ text: '', html: rich, images: [{ src: 'data:image/png;base64,AAAA', caption: '谱图 A' }] });
    assert(mdDoc.content.includes('谱图 A'));

    const iconData = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png')).toString('base64');
    const docxBuilt = buildDocxBuffer(
      {
        text: '# Word 导出测试\n\n- [x] 验证原生 OOXML\n\n| 列A | 列B |\n| --- | --- |\n| 1 | 2 |',
        images: [{ src: iconData, caption: '秒贴徽标图' }]
      },
      { theme: 'business', pdfOrientation: 'landscape', pdfMargin: 'narrow' }
    );
    assert(Buffer.isBuffer(docxBuilt.buffer));
    assert.strictEqual(docxBuilt.buffer[0], 0x50); // 'P'
    assert.strictEqual(docxBuilt.buffer[1], 0x4b); // 'K'
    assert(docxBuilt.buffer.length > 3000);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-merge-'));
    try {
      const inDir = path.join(tmpDir, 'in');
      const outDir = path.join(tmpDir, 'out');
      fs.mkdirSync(inDir, { recursive: true });
      const f1 = path.join(inDir, '第一章_方案.md');
      const f2 = path.join(inDir, '第二章_结果.txt');
      fs.writeFileSync(f1, '方案正文内容，联系人 13911112222', 'utf8');
      fs.writeFileSync(f2, '实验结果汇总内容', 'utf8');

      const mdSaved = await exportMarkdownFile({ text: '', html: rich }, outDir, {}, fixedDate);
      assert(fs.existsSync(mdSaved.filePath));
      const docxSaved = await exportDocxFile({ text: '# 测试\n正文' }, outDir, {}, fixedDate);
      assert(fs.existsSync(docxSaved.filePath));

      const merged = await exportMergedBatch(
        [f1, f2],
        outDir,
        { format: 'html', theme: 'academic', redactEnabled: true },
        { mergeTitle: '年度研发合订本' }
      );
      assert.strictEqual(merged.mergeMode, true);
      assert.strictEqual(merged.succeeded, 2);
      assert(merged.mergedFile && fs.existsSync(merged.mergedFile.filePath));
      const mergedHtml = fs.readFileSync(merged.mergedFile.filePath, 'utf8');
      assert(mergedHtml.includes('年度研发合订本'));
      assert(mergedHtml.includes('第 1 章 · 第一章_方案'));
      assert(mergedHtml.includes('第 2 章 · 第二章_结果'));
      assert(mergedHtml.includes('139••••2222'));
      assert(!mergedHtml.includes('13911112222'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('剪贴板长文智能守卫去重与阈值触发以及新设置项持久化', () => {
    let currentClip = { text: '短文', html: '' };
    const alerts = [];
    const watcher = createClipboardWatcher({
      readClipboard: () => currentClip,
      getSettings: () => ({ clipboardGuardEnabled: true, clipboardGuardMinChars: 200, shortcut: 'CommandOrControl+Shift+V' }),
      getShortcutLabel: () => '⌘ + ⇧ + V',
      onLongTextDetected: (ev) => alerts.push(ev)
    });
    watcher.tick();
    assert.strictEqual(alerts.length, 0);

    currentClip = { text: '长文本测试'.repeat(60), html: '' };
    watcher.tick();
    assert.strictEqual(alerts.length, 1);
    // 相同内容不重复提醒
    watcher.tick();
    assert.strictEqual(alerts.length, 1);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-pref-'));
    try {
      const store = new AppStore(tmpDir);
      store.updateSettings({
        appearance: 'dark',
        format: 'docx',
        pdfOrientation: 'landscape',
        pdfMargin: 'narrow',
        pdfPageNumber: 'right',
        redactEnabled: true,
        redactRules: { ipv4: true },
        clipboardGuardEnabled: true,
        clipboardGuardMinChars: 800
      });
      const reloaded = new AppStore(tmpDir).getSettings();
      assert.strictEqual(reloaded.appearance, 'dark');
      assert.strictEqual(reloaded.format, 'docx');
      assert.strictEqual(reloaded.pdfOrientation, 'landscape');
      assert.strictEqual(reloaded.pdfMargin, 'narrow');
      assert.strictEqual(reloaded.pdfPageNumber, 'right');
      assert.strictEqual(reloaded.redactEnabled, true);
      assert.strictEqual(reloaded.redactRules.ipv4, true);
      assert.strictEqual(reloaded.clipboardGuardEnabled, true);
      assert.strictEqual(reloaded.clipboardGuardMinChars, 800);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('自定义文件名校验、Word 原生页眉页脚/公式/脚注与长图 PNG 设置持久化', () => {
    const zlib = require('zlib');
    assert.strictEqual(sanitizeCustomFilename('  2026_总结:终稿.pdf '), '2026_总结 终稿');
    assert.strictEqual(sanitizeCustomFilename('CON'), '');
    const customRes = buildConfiguredFilename('无关正文', 'png', { customFileName: '我的长图.png' }, fixedDate);
    assert.strictEqual(customRes.fileName, '我的长图.png');
    assert.strictEqual(customRes.title, '我的长图');

    const docxText = [
      '# 实验与公式汇报',
      '',
      '关键指标 $\\Delta\\Delta G^\\ddagger = -RT \\ln(k_R/k_S)$ 参见文献[^ref1]。',
      '',
      '```python',
      'print("ok")',
      '```',
      '',
      '[^ref1]: 测试脚注说明。'
    ].join('\n');
    const built = buildDocxBuffer(
      { text: docxText },
      { headerText: '内部评审专用', pdfPageNumber: 'right', theme: 'academic' }
    );
    const zipStr = built.buffer.toString('latin1');
    assert(zipStr.includes('word/header1.xml'), '缺少 Word 原生页眉部件');
    assert(zipStr.includes('word/footer1.xml'), '缺少 Word 原生页脚部件');

    // 从 ZIP 中解压并检查 document.xml 与 footer1.xml 关键 XML 结构
    const extractEntry = (buf, targetName) => {
      let off = 0;
      while (off + 30 < buf.length && buf.readUInt32LE(off) === 0x04034b50) {
        const compSize = buf.readUInt32LE(off + 18);
        const nameLen = buf.readUInt16LE(off + 26);
        const extraLen = buf.readUInt16LE(off + 28);
        const name = buf.slice(off + 30, off + 30 + nameLen).toString('utf8');
        const dataStart = off + 30 + nameLen + extraLen;
        const compressed = buf.slice(dataStart, dataStart + compSize);
        if (name === targetName) return zlib.inflateRawSync(compressed).toString('utf8');
        off = dataStart + compSize;
      }
      return '';
    };

    const docXml = extractEntry(built.buffer, 'word/document.xml');
    const footerXml = extractEntry(built.buffer, 'word/footer1.xml');
    const headerXml = extractEntry(built.buffer, 'word/header1.xml');
    assert(docXml.includes('w:vertAlign w:val="superscript"'), '公式上标未写入 Word');
    assert(docXml.includes('注释与脚注'), '缺少脚注尾注区块');
    assert(docXml.includes('测试脚注说明'), '脚注内容缺失');
    assert(docXml.includes('PYTHON'), '代码块语言头缺失');
    assert(footerXml.includes('PAGE') && footerXml.includes('NUMPAGES'), 'Word 动态页码域缺失');
    assert(headerXml.includes('内部评审专用'), 'Word 页眉文字缺失');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-png-store-'));
    try {
      const store = new AppStore(tmpDir);
      store.updateSettings({ format: 'png' });
      assert.strictEqual(new AppStore(tmpDir).getSettings().format, 'png');
      store.addHistory({
        id: 'h_png_1',
        title: '长图示例',
        fileName: '长图示例.png',
        filePath: path.join(store.outputDir, '长图示例.png'),
        format: 'png',
        charCount: 120,
        sizeBytes: 4096,
        createdAt: new Date().toISOString(),
        sourceSnapshot: { text: '回填原文内容', html: '', customFileName: '长图示例' }
      });
      const stats = store.getStats();
      assert.strictEqual(stats.byFormat.png, 1);
      const history = store.getHistory();
      assert.strictEqual(history[0].sourceSnapshot.text, '回填原文内容');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('成稿可视化精修净化、单篇元信息定制、原地覆盖更新与 Word (.docx) 反向导入', async () => {
    // 1. 精修 HTML 安全净化：保留安全排版类名与高亮，剥离 script / onerror / contenteditable
    const dirtyEdited = '<div class="doc-body" contenteditable="true"><p>修改后正文 <span style="background-color:#fef08a">重点高亮</span></p><script>alert(1)</script><img src="data:image/png;base64,AAAA" onerror="evil()" /></div>';
    const cleanEdited = sanitizeEditedDocumentHtml(dirtyEdited);
    assert(cleanEdited.includes('class="doc-body"'));
    assert(cleanEdited.includes('<mark>重点高亮</mark>'));
    assert(!cleanEdited.includes('contenteditable'));
    assert(!cleanEdited.includes('<script'));
    assert(!cleanEdited.includes('onerror'));

    // 2. 单篇元信息定制：默认纯净版面 + 保留「秒贴」落款 + 一键开启附加信息
    const previewDefault = buildPreviewHtml(
      { text: '# 默认纯净文档\n正文内容' },
      { format: 'pdf', pdfStyle: 'a4', theme: 'warmpaper' }
    );
    assert(!previewDefault.includes('class="doc-meta"'));
    assert(!previewDefault.includes('class="doc-badge-row"'));
    assert(previewDefault.includes('<footer class="doc-footer-stamp"><span>秒贴</span></footer>'));

    const previewCustom = buildPreviewHtml(
      {
        text: '# 原标题\n原正文',
        editedHtml: cleanEdited,
        docOverrides: {
          customTitle: '自定义精修终稿标题',
          subtitle: '作者：林涛 · 终审稿',
          showMeta: false,
          showFooter: false
        }
      },
      { format: 'pdf', theme: 'editorial' }
    );
    assert(previewCustom.includes('自定义精修终稿标题'));
    assert(previewCustom.includes('作者：林涛 · 终审稿'));
    assert(previewCustom.includes('修改后正文'));
    assert(!previewCustom.includes('class="doc-meta"'));
    assert(!previewCustom.includes('class="doc-footer-stamp"'));

    const previewWithMeta = buildPreviewHtml(
      {
        text: '# 开启附加信息文档\n正文内容',
        docOverrides: { showMeta: true }
      },
      { format: 'pdf', pdfStyle: 'a4', theme: 'warmpaper' }
    );
    assert(previewWithMeta.includes('class="doc-meta"'));
    assert(previewWithMeta.includes('暖杏手账 · A4 版式'));
    assert(previewWithMeta.includes('<span>秒贴</span><span>主题：暖杏手账</span>'));

    // 3. 原地覆盖更新与目录边界保护 + Word (.docx) 导出再反向导入闭环
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-edit-'));
    try {
      const first = await exportContent(
        { text: '# 初始文档\n\n| 列1 | 列2 |\n| --- | --- |\n| A | B |', customFileName: '覆盖测试' },
        tmpDir,
        { format: 'html', theme: 'editorial' },
        fixedDate
      );
      assert(fs.existsSync(first.filePath));
      const updated = await exportContent(
        {
          text: '# 初始文档',
          editedHtml: '<div class="doc-body"><p>这是二次精修覆盖后的全新终稿内容</p></div>',
          overwriteFilePath: first.filePath,
          docOverrides: { customTitle: '覆盖后新标题', subtitle: '版本 V2' }
        },
        tmpDir,
        { format: 'html', theme: 'swiss' },
        fixedDate
      );
      assert.strictEqual(updated.overwritten, true);
      assert.strictEqual(updated.filePath, first.filePath);
      const updatedHtml = fs.readFileSync(first.filePath, 'utf8');
      assert(updatedHtml.includes('覆盖后新标题'));
      assert(updatedHtml.includes('这是二次精修覆盖后的全新终稿内容'));

      // 越界覆盖路径必须被拒绝，自动退回在 tmpDir 内新建文件
      const outsidePath = path.join(os.tmpdir(), 'outside_evil.html');
      const safeFallback = await exportContent(
        { text: '安全边界测试', overwriteFilePath: outsidePath },
        tmpDir,
        { format: 'html' },
        fixedDate
      );
      assert.strictEqual(safeFallback.overwritten, false);
      assert.strictEqual(path.dirname(safeFallback.filePath), tmpDir);
      assert(!fs.existsSync(outsidePath));

      // Word (.docx) 导出后再由零依赖 docxReader 反向导入回工作台
      const docxRes = await exportDocxFile(
        { text: '# 实验结论\n\n- [x] 已验证\n\n| 指标 | 结果 |\n| --- | --- |\n| 产率 | 96% |' },
        tmpDir,
        { theme: 'academic' },
        fixedDate
      );
      const imported = await readLocalDocumentFile(docxRes.filePath);
      assert.strictEqual(imported.ext, '.docx');
      assert(imported.text.includes('实验结论'));
      assert(imported.text.includes('| 指标 | 结果 |'));
      assert(imported.text.includes('| 产率 | 96% |'));
      assert(imported.text.includes('- [x] 已验证'));

      // 历史记录原地更新方法测试
      const store = new AppStore(path.join(tmpDir, 'store'));
      store.addHistory({ id: 'rec_1', title: '旧标题', fileName: 'a.html', filePath: first.filePath, format: 'html', sizeBytes: 100 });
      const patched = store.updateHistoryItem('rec_1', { title: '新标题', sizeBytes: 256 });
      assert.strictEqual(patched.title, '新标题');
      assert.strictEqual(store.getHistory()[0].sizeBytes, 256);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('全面打磨回归：精修脱敏、Luhn防误伤、公式化学式、标题去重、Word大纲与自定义目录', async () => {
    // 1. 精修终稿脱敏与预览同步 + 银行卡 Luhn 防误伤 + 带分隔手机号匹配
    const redPrev = buildPreviewHtml(
      {
        text: '原文',
        editedHtml: '<div class="doc-body"><p>联系 138-1234-5678，订单号 1234567890123456，项目 极光核心。</p></div>'
      },
      { format: 'pdf', redactEnabled: true, customRedactTerms: '极光核心=>【某项目】' }
    );
    assert(redPrev.includes('138-••••-5678'), '带短横线手机号应脱敏');
    assert(redPrev.includes('1234567890123456'), '非 Luhn 订单号不应误伤');
    assert(redPrev.includes('【某项目】'), '精修终稿预览应应用自定义脱敏词典');
    assert(!redPrev.includes('极光核心'));

    // 2. 长标题不腰斩 + 首行 H1 去重 + PDF 正文不重复印页眉
    const longTitleText = '# 关于 2026 年度不对称催化研究进展与跨底物泛化性能评估的完整总结报告\n\n## 第一节\n正文内容';
    const cleanPdfMarkup = buildTextDocumentHtml(longTitleText, {
      pdfStyle: 'a4',
      headerText: '内部评审页眉',
      isPdfExport: true,
      createdAt: fixedDate
    });
    assert(cleanPdfMarkup.includes('关于 2026 年度不对称催化研究进展与跨底物泛化性能评估的完整总结报告'));
    assert(!cleanPdfMarkup.includes('class="md-h1"'), '与版头重合的首行 H1 不应在正文重复出现');
    assert(!cleanPdfMarkup.includes('class="doc-custom-header"'), 'PDF 模式正文顶部不应重复渲染页眉');

    // 3. 升级版离线数学/化学公式引擎 + 表格内绝对值不拆列
    const chemMd = [
      '$$\\Delta\\Delta G^\\ddagger = -RT \\ln\\left(\\frac{k_R}{k_S}\\right)$$',
      '$$\\frac{\\Delta G^{\\ddagger}}{RT} \\quad \\ce{Fe^3+ + 3OH- -> Fe(OH)3}$$',
      '反应条件：\\(\\ce{H2O} \\xrightarrow{THF, 0^\\circ C} \\ce{CO2}\\)',
      '',
      '| 指标 | 表达式 |',
      '| --- | --- |',
      '| 偏差 | $|\\Delta\\Delta G|$ |'
    ].join('\n');
    const chemHtml = renderMarkdownBlocks(chemMd);
    assert(!chemHtml.includes('\\ln'), '不应残留 \\ln');
    assert(!chemHtml.includes('\\left'), '不应残留 \\left');
    assert(!chemHtml.includes('\\frac'), '嵌套花括号分数应完整解析');
    assert(!chemHtml.includes('\\ce'), '化学式 \\ce{} 应完整解析');
    assert(chemHtml.includes('math-frac') && chemHtml.includes('math-arrow'));
    assert(chemHtml.includes('Fe<sup>3+</sup>') || chemHtml.includes('Fe<sup>3+</sup>'));
    assert(chemHtml.includes('H<sub>2</sub>O'));
    assert(chemHtml.includes('<td><span class="math-inline">|ΔΔ G|</span></td>') || chemHtml.includes('|ΔΔ'));

    // 4. Word 原生 Heading1-4 大纲样式 + 反向导入保留斜体/上下标 + 自定义输出目录
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miaotie-polish-'));
    try {
      const docxBuilt = buildDocxBuffer(
        { text: '# 反应机理总览\n\n## 一、手性控制\n主体采用 *(R)*-构型与 H~2~O 配体，**核心结论**显著。' },
        { theme: 'academic', pdfOrientation: 'landscape' }
      );
      const docXml = extractZipEntry(docxBuilt.buffer, 'word/document.xml');
      const stylesXml = extractZipEntry(docxBuilt.buffer, 'word/styles.xml');
      assert(docXml.includes('w:pStyle w:val="Heading2"'), 'Word 标题应挂载原生 Heading2 样式');
      assert(stylesXml.includes('w:styleId="Heading1"') && stylesXml.includes('w:outlineLvl'), 'styles.xml 应包含大纲级别');

      const mdRestored = extractDocxToMarkdown(docxBuilt.buffer);
      assert(mdRestored.includes('*(R)*') || mdRestored.includes('*R*'), 'Word 反向导入应保留手性斜体');
      assert(mdRestored.includes('H~2~O'), 'Word 反向导入应保留化学下标');
      assert(mdRestored.includes('**核心结论**'), 'Word 反向导入应保留加粗');

      const customDir = path.join(tmpDir, 'my-desktop-exports');
      fs.mkdirSync(customDir, { recursive: true });
      const store = new AppStore(path.join(tmpDir, 'appdata'));
      assert.strictEqual(store.getSettings().cleanupDays, 0);
      store.updateSettings({ customOutputDir: customDir });
      assert.strictEqual(store.outputDir, customDir);
      store.updateSettings({ customOutputDir: '' });
      assert.strictEqual(store.outputDir, store.defaultOutputDir);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('ZIP 工具支持正常读写并拦截超限解压（防 ZIP 炸弹）', () => {
    const { buildZipBuffer, extractZipEntry } = require('../src/main/utils/zip');
    const payload = 'A'.repeat(4096);
    const zipBuf = buildZipBuffer([{ name: 'word/document.xml', data: payload }]);
    assert.strictEqual(extractZipEntry(zipBuf, 'word/document.xml'), payload);

    assert.throws(
      () => extractZipEntry(zipBuf, 'word/document.xml', { maxOutputLength: 512 }),
      /安全上限/
    );

    // 即使恶意篡改 Central Directory 里的未压缩大小字段为较小值，inflate 仍应触发硬上限拦截
    const spoofed = Buffer.from(zipBuf);
    const cdOffset = spoofed.readUInt32LE(spoofed.length - 6);
    spoofed.writeUInt32LE(100, cdOffset + 24);
    assert.throws(
      () => extractZipEntry(spoofed, 'word/document.xml', { maxOutputLength: 512 }),
      /安全上限/
    );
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
