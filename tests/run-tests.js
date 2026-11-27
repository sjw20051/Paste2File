const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  buildSmartFilename,
  extractTitle,
  formatTxtContent,
  detectDialogueTurns,
  renderPdfHtml,
  renderRichPdfHtml,
  renderImagesPdfHtml,
  shouldUseRichHtml,
  sanitizeRichHtml,
  escapeHtml
} = require('../src/main/textParser');
const { Store } = require('../src/main/settings');
const { generateTxtFile, cleanupOldFiles } = require('../src/main/fileGenerator');
const {
  getWinScriptPath,
  copyFileToClipboard,
  inspectMacPasteboard
} = require('../src/main/platformBridge');

async function run() {
  const fixedDate = new Date(2026, 10, 27, 14, 35); // 2026-11-27 14:35
  let passed = 0;

  function test(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed += 1;
        console.log(`  ✓ ${name}`);
      });
  }

  console.log('Running Paste2File unit & platform tests...');

  await test('Smart filename extracts clean Chinese title and strips illegal characters', () => {
    const res = buildSmartFilename('### 关于不对称催化/方案:讨论?*<>|\n正文内容', 'pdf', fixedDate);
    assert.strictEqual(res.fileName, '关于不对称催化 方案 讨论_1127_1435.pdf');
    assert(!/[\\/:*?"<>|]/.test(res.fileName));
  });

  await test('Smart filename skips IM timestamp headers and uses actual message', () => {
    const res = buildSmartFilename('张三 2026-11-27 14:20\n周末郊游路线与预算确认', 'txt', fixedDate);
    assert.strictEqual(res.title, '周末郊游路线与预算确认');
    assert.strictEqual(res.fileName, '周末郊游路线与预算确认_1127_1435.txt');
  });

  await test('Smart filename handles Windows reserved names and blank text safely', () => {
    assert.strictEqual(extractTitle('CON'), '长文对话');
    assert.strictEqual(extractTitle('   \n---\n   '), '长文对话');
  });

  await test('TXT formatter uses UTF-8 BOM and CRLF for cross-platform WeChat readability', () => {
    const out = formatTxtContent('第一行\n第二行\r\n第三行');
    assert.strictEqual(out.charCodeAt(0), 0xfeff);
    assert.strictEqual(out.slice(1), '第一行\r\n第二行\r\n第三行');
  });

  await test('Dialogue parser recognizes multi-turn AI / Q&A conversations', () => {
    const sample = '我：如何设计实验？\n\nAI：可以分三步：\n1. 对照组\n2. 重复性\n\n我：明白！';
    const turns = detectDialogueTurns(sample);
    assert(Array.isArray(turns) && turns.length === 3);
    assert.strictEqual(turns[0].speaker, '我');
    assert.strictEqual(turns[1].speaker, 'AI');
    assert.strictEqual(turns[2].speaker, '我');
  });

  await test('Dialogue parser does NOT misclassify regular articles with one colon', () => {
    const article = '这是一篇普通文章。\n注意：请勿跳过安全检查。\n第三段继续说明细节。';
    assert.strictEqual(detectDialogueTurns(article), null);
  });

  await test('PDF HTML strictly escapes raw HTML/script tags and renders Markdown', () => {
    const text = '# 标题\n\n包含 **加粗** 和 `<script>alert(1)</script>`\n\n```js\nconst x = 1 < 2;\n```';
    const html = renderPdfHtml(text, { pdfStyle: 'mobile', detectDialogue: true, createdAt: fixedDate });
    assert(!html.includes('<script>alert(1)</script>'));
    assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert(html.includes('<strong>加粗</strong>'));
    assert(html.includes('class="code-wrap"'));
    assert.strictEqual(escapeHtml('<a>"b"</a>'), '&lt;a&gt;&quot;b&quot;&lt;/a&gt;');
  });

  await test('Markdown pipe tables and Excel TSV tables render into semantic HTML tables', () => {
    const md = '| 方案 | 预算 |\n| --- | ---: |\n| 方案A | 150元 |\n| 方案B | 180元 |';
    const html = renderPdfHtml(md, { pdfStyle: 'mobile', detectDialogue: false, createdAt: fixedDate });
    assert(html.includes('<table>'));
    assert(html.includes('<th>方案</th>') || html.includes('style="text-align:left">方案</th>'));
    assert(html.includes('style="text-align:right">150元</td>'));

    const tsv = '姓名\t得分\n张三\t95\n李四\t88';
    const tsvHtml = renderPdfHtml(tsv, { pdfStyle: 'a4', detectDialogue: false, createdAt: fixedDate });
    assert(tsvHtml.includes('<table>'));
    assert(tsvHtml.includes('张三'));
  });

  await test('Rich HTML sanitizer preserves tables/colspan/images and strips XSS scripts & chaotic styles', () => {
    const dirty = '<div><script>alert(1)</script><table style="width:2000px"><tr><th colspan="2" onclick="evil()">汇总</th></tr><tr><td><img src="data:image/png;base64,AAAA" onerror="evil()" /><img src="javascript:alert(1)" /></td><td>100</td></tr></table></div>';
    assert.strictEqual(shouldUseRichHtml(dirty, '汇总 100'), true);
    assert.strictEqual(shouldUseRichHtml('<span>我：你好\nAI：你好</span>', '我：你好\nAI：你好'), false);

    const clean = sanitizeRichHtml(dirty);
    assert(!clean.includes('<script'));
    assert(!clean.includes('onclick'));
    assert(!clean.includes('onerror'));
    assert(!clean.includes('javascript:'));
    assert(!clean.includes('width:2000px'));
    assert(clean.includes('colspan="2"'));
    assert(clean.includes('data:image/png;base64,AAAA'));

    const richDoc = renderRichPdfHtml(clean, { pdfStyle: 'mobile', plainText: '汇总报表', createdAt: fixedDate });
    assert(richDoc.includes('图文表格'));
    const imgDoc = renderImagesPdfHtml(['data:image/png;base64,AAAA'], { pdfStyle: 'mobile', createdAt: fixedDate });
    assert(imgDoc.includes('图片转 PDF'));
  });

  await test('Settings store persists updates and validates values', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-store-'));
    try {
      const store = new Store(tmpDir);
      assert.strictEqual(store.getSettings().format, 'pdf');
      store.updateSettings({ format: 'txt', pdfStyle: 'a4', cleanupDays: 30, formatInvalid: 'hack' });
      const reloaded = new Store(tmpDir);
      assert.strictEqual(reloaded.getSettings().format, 'txt');
      assert.strictEqual(reloaded.getSettings().pdfStyle, 'a4');
      assert.strictEqual(reloaded.getSettings().cleanupDays, 30);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('TXT file generation + deduplication + expired file cleanup work cleanly', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-gen-'));
    try {
      const f1 = await generateTxtFile('测试长文第一版\n内容 A', tmpDir, fixedDate);
      const f2 = await generateTxtFile('测试长文第一版\n内容 B', tmpDir, fixedDate);
      assert.notStrictEqual(f1.filePath, f2.filePath);
      assert(f2.fileName.includes('_2.txt'));
      const raw = fs.readFileSync(f1.filePath, 'utf8');
      assert.strictEqual(raw.charCodeAt(0), 0xfeff);

      // Backdate f1 by 10 days and verify cleanupDays=7 removes only f1
      const oldTime = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      fs.utimesSync(f1.filePath, oldTime, oldTime);
      const removed = cleanupOldFiles(tmpDir, 7);
      assert.strictEqual(removed, 1);
      assert(!fs.existsSync(f1.filePath));
      assert(fs.existsSync(f2.filePath));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('Windows PowerShell clipboard-paste script exists and contains CF_HDROP + SendInput', () => {
    const psPath = getWinScriptPath();
    assert(fs.existsSync(psPath));
    const script = fs.readFileSync(psPath, 'utf8');
    assert(script.includes('SetFileDropList'));
    assert(script.includes('SendInput'));
    assert(script.includes('FromBase64String'));
  });

  if (process.platform === 'darwin') {
    await test('macOS native helper copies file onto NSPasteboard with Finder-standard file URL', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste2file-mac-'));
      try {
        const f = await generateTxtFile('微信剪贴板实测文本\n确认文件对象写入剪贴板', tmpDir, fixedDate);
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
