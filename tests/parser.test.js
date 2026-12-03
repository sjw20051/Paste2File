const assert = require('assert');
const {
  buildSmartFilename,
  buildConfiguredFilename,
  sanitizeCustomFilename,
  extractTitle,
  escapeHtml
} = require('../src/main/parser/filename');
const { detectDialogueTurns } = require('../src/main/parser/dialogue');
const { renderMarkdownBlocks } = require('../src/main/parser/markdown');
const { analyzeContent } = require('../src/main/parser/analyzer');
const { buildTextDocumentHtml } = require('../src/main/export/htmlBuilder');
const pwaParser = require('../docs/parser');
const golden = require('./fixtures/parser-golden.json');

const FIXED_DATE = new Date(2026, 10, 27, 14, 35);

module.exports = function registerParserTests(test) {
  test('desktop and PWA parsers match golden filename, dialogue, and table fixtures', () => {
    for (const c of golden.filenameCases) {
      assert.strictEqual(buildSmartFilename(c.input, c.ext, FIXED_DATE).fileName, c.expectedFileName);
      assert.strictEqual(pwaParser.buildSmartFilename(c.input, c.ext, FIXED_DATE).fileName, c.expectedFileName);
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

  test('fenced code blocks parse info strings without misclassifying inline triple backticks', () => {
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

  test('filename patterns and custom filenames strip illegal chars and Windows reserved names', () => {
    assert.strictEqual(extractTitle('CON'), '长文文档');
    assert.strictEqual(extractTitle('   \n---\n   '), '长文文档');
    assert.strictEqual(sanitizeCustomFilename('  2026_总结:终稿.pdf '), '2026_总结 终稿');
    assert.strictEqual(sanitizeCustomFilename('CON'), '');

    const customRes = buildConfiguredFilename('无关正文', 'png', { customFileName: '我的长图.png' }, FIXED_DATE);
    assert.strictEqual(customRes.fileName, '我的长图.png');
    assert.strictEqual(customRes.title, '我的长图');

    const byDate = buildConfiguredFilename('# 项目纪要\n正文', 'pdf', { filenamePattern: 'date_title' }, FIXED_DATE);
    assert.strictEqual(byDate.fileName, '20261127_项目纪要.pdf');

    const byPrefix = buildConfiguredFilename('# 项目纪要\n正文', 'html', {
      filenamePattern: 'prefix_title',
      filenamePrefix: '秒贴'
    }, FIXED_DATE);
    assert.strictEqual(byPrefix.fileName, '秒贴_项目纪要_1127_1435.html');
  });

  test('markdown renderer escapes script tags and formats tables, tasks, highlights, and footnotes', () => {
    const raw = '# 标题\n\n包含 **加粗** 和 `<script>alert(1)</script>`\n\n```js\nconst x = 1 < 2;\n```';
    const docHtml = buildTextDocumentHtml(raw, { pdfStyle: 'mobile', detectDialogue: true, createdAt: FIXED_DATE });
    assert(!docHtml.includes('<script>alert(1)</script>'));
    assert(docHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert(docHtml.includes('<strong>加粗</strong>'));
    assert(docHtml.includes('class="code-wrap"'));
    assert.strictEqual(escapeHtml('<a>"b"</a>'), '&lt;a&gt;&quot;b&quot;&lt;/a&gt;');

    const tblHtml = buildTextDocumentHtml(golden.markdownTableCase, { pdfStyle: 'mobile', detectDialogue: false, createdAt: FIXED_DATE });
    assert(tblHtml.includes('<table>'));
    assert(tblHtml.includes('style="text-align:right">1200元</td>'));

    const extended = [
      '- [x] 已完成事项',
      '- [ ] 待办事项',
      '正文包含 ==荧光高亮==、~~删除文字~~、H~2~O 与 ΔΔG^‡^，引用脚注[^1]。',
      '',
      '$$\\Delta G = \\frac{a}{b} + \\sqrt{x^2 + y^2}$$',
      '',
      '[^1]: 这是离线脚注说明。'
    ].join('\n');
    const extHtml = renderMarkdownBlocks(extended);
    assert(extHtml.includes('class="task-list"'));
    assert(extHtml.includes('task-done'));
    assert(extHtml.includes('<mark>荧光高亮</mark>'));
    assert(extHtml.includes('<del>删除文字</del>'));
    assert(extHtml.includes('H<sub>2</sub>O'));
    assert(extHtml.includes('ΔΔG<sup>‡</sup>'));
    assert(extHtml.includes('class="math-block"'));
    assert(extHtml.includes('class="math-frac"'));
    assert(extHtml.includes('class="math-sqrt"'));
    assert(extHtml.includes('class="footnotes"'));
    assert(extHtml.includes('这是离线脚注说明。'));
  });

  test('offline formula parser handles nested fractions, \\ce{} chemical notation, and pipes inside math cells', () => {
    const chemMd = [
      '$$\\Delta\\Delta G^\\ddagger = -RT \\ln\\left(\\frac{k_R}{k_S}\\right)$$',
      '$$\\frac{\\Delta G^{\\ddagger}}{RT} \\quad \\ce{Fe^3+ + 3OH- -> Fe(OH)3}$$',
      '反应条件：\\(\\ce{H2O} \\xrightarrow{THF, 0^\\circ C} \\ce{CO2}\\)',
      '',
      '| 指标 | 表达式 |',
      '| --- | --- |',
      '| 偏差 | $|\\Delta\\Delta G|$ |'
    ].join('\n');
    const html = renderMarkdownBlocks(chemMd);
    assert(!html.includes('\\ln'));
    assert(!html.includes('\\left'));
    assert(!html.includes('\\frac'));
    assert(!html.includes('\\ce'));
    assert(html.includes('math-frac') && html.includes('math-arrow'));
    assert(html.includes('Fe<sup>3+</sup>'));
    assert(html.includes('H<sub>2</sub>O'));
    assert(html.includes('<td><span class="math-inline">|ΔΔ G|</span></td>') || html.includes('|ΔΔ'));
  });

  test('content analyzer classifies empty input, chat turns, and structured markdown', () => {
    const empty = analyzeContent({ text: '   ' });
    assert.strictEqual(empty.isEmpty, true);
    assert.strictEqual(empty.estimatedPages, 0);

    const chatStats = analyzeContent({ text: golden.dialogueCase.input }, { detectDialogue: true, pdfStyle: 'mobile' });
    assert.strictEqual(chatStats.mode, 'dialogue');
    assert.strictEqual(chatStats.dialogueTurns, golden.dialogueCase.expectedTurns);
    assert(chatStats.speakers.length >= 2);
    assert(chatStats.estimatedPages >= 1);

    const report = '# 一级标题\n\n## 第一节\n正文内容\n\n## 第二节\n```js\nconst a = 1;\n```\n\n| 列A | 列B |\n| --- | --- |\n| 1 | 2 |';
    const mdStats = analyzeContent({ text: report }, { detectDialogue: false, pdfStyle: 'a4' });
    assert.strictEqual(mdStats.mode, 'markdown');
    assert.strictEqual(mdStats.headingCount, 3);
    assert.strictEqual(mdStats.codeBlockCount, 1);
    assert.strictEqual(mdStats.tableCount, 1);
  });
};
