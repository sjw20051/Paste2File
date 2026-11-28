const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  buildSmartFilename,
  extractTitle,
  formatTxtContent,
  escapeHtml
} = require('../src/main/parser/filename');
const { detectDialogueTurns } = require('../src/main/parser/dialogue');
const { shouldUseRichHtml, sanitizeRichHtml } = require('../src/main/parser/htmlSanitizer');
const {
  buildTextDocumentHtml,
  buildRichDocumentHtml,
  buildImageDocumentHtml
} = require('../src/main/export/htmlBuilder');
const { AppStore } = require('../src/main/store');
const { exportTxtFile, cleanupOldFiles } = require('../src/main/export/fileExporter');
const {
  getWinScriptPath,
  copyFileToClipboard,
  inspectMacPasteboard
} = require('../src/main/platform/bridge');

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

  console.log('Running desktop unit & platform tests...');

  await test('智能文件名提取中文标题并清除跨平台非法字符', () => {
    const res = buildSmartFilename('### 关于研发例会/方案:对比?*<>|\n正文内容', 'pdf', fixedDate);
    assert.strictEqual(res.fileName, '关于研发例会 方案 对比_1127_1435.pdf');
    assert(!/[\\/:*?"<>|]/.test(res.fileName));
  });

  await test('智能文件名跳过聊天时间戳行并取正文首句', () => {
    const res = buildSmartFilename('陈晨 2026-11-27 14:20\n季度测试方案与预算确认', 'txt', fixedDate);
    assert.strictEqual(res.title, '季度测试方案与预算确认');
    assert.strictEqual(res.fileName, '季度测试方案与预算确认_1127_1435.txt');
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

  await test('对话解析器识别多轮问答且不误判普通正文', () => {
    const sample = '我：如何设计对照实验？\n\n助手：可以分三步：\n1. 基线\n2. 重复性\n\n我：明白';
    const turns = detectDialogueTurns(sample);
    assert(Array.isArray(turns) && turns.length === 3);
    assert.strictEqual(turns[0].speaker, '我');
    assert.strictEqual(turns[1].speaker, '助手');

    const article = '这是一篇普通文章。\n注意：请勿跳过安全检查。\n第三段继续说明细节。';
    assert.strictEqual(detectDialogueTurns(article), null);
  });

  await test('Markdown 渲染严格转义脚本标签并支持代码块', () => {
    const text = '# 标题\n\n包含 **加粗** 和 `<script>alert(1)</script>`\n\n```js\nconst x = 1 < 2;\n```';
    const html = buildTextDocumentHtml(text, { pdfStyle: 'mobile', detectDialogue: true, createdAt: fixedDate });
    assert(!html.includes('<script>alert(1)</script>'));
    assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert(html.includes('<strong>加粗</strong>'));
    assert(html.includes('class="code-wrap"'));
    assert.strictEqual(escapeHtml('<a>"b"</a>'), '&lt;a&gt;&quot;b&quot;&lt;/a&gt;');
  });

  await test('Markdown 管道表格与 Excel 制表符表格正确渲染为 HTML 表格', () => {
    const md = '| 方案 | 预算 |\n| --- | ---: |\n| 方案A | 1200元 |\n| 方案B | 1850元 |';
    const html = buildTextDocumentHtml(md, { pdfStyle: 'mobile', detectDialogue: false, createdAt: fixedDate });
    assert(html.includes('<table>'));
    assert(html.includes('style="text-align:right">1200元</td>'));

    const tsv = '姓名\t得分\n陈晨\t95\n林涛\t88';
    const tsvHtml = buildTextDocumentHtml(tsv, { pdfStyle: 'a4', detectDialogue: false, createdAt: fixedDate });
    assert(tsvHtml.includes('<table>'));
    assert(tsvHtml.includes('陈晨'));
  });

  await test('富文本净化器保留表格、合并单元格与图片并过滤脚本和异常样式', () => {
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
