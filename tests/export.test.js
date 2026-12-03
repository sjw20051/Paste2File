const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { formatTxtContent } = require('../src/main/parser/filename');
const { htmlToMarkdown, buildMarkdownDocument } = require('../src/main/parser/htmlToMarkdown');
const { extractZipEntry, extractDocxToMarkdown } = require('../src/main/parser/docxReader');
const {
  buildTextDocumentHtml,
  buildPreviewHtml,
  buildWatermarkLayer,
  injectDocumentToc
} = require('../src/main/export/htmlBuilder');
const { buildDocxBuffer } = require('../src/main/export/docxBuilder');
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
const { withTempDir } = require('./harness');

const FIXED_DATE = new Date(2026, 10, 27, 14, 35);

module.exports = function registerExportTests(test) {
  test('TXT export writes UTF-8 BOM + CRLF, increments duplicate names, and cleans expired files', async () => {
    const formatted = formatTxtContent('第一行\n第二行\r\n第三行');
    assert.strictEqual(formatted.charCodeAt(0), 0xfeff);
    assert.strictEqual(formatted.slice(1), '第一行\r\n第二行\r\n第三行');

    await withTempDir('paste2file-txt-', async (tmpDir) => {
      const f1 = await exportTxtFile('测试长文第一版\n内容 A', tmpDir, FIXED_DATE);
      const f2 = await exportTxtFile('测试长文第一版\n内容 B', tmpDir, FIXED_DATE);
      assert.notStrictEqual(f1.filePath, f2.filePath);
      assert(f2.fileName.includes('_2.txt'));
      assert.strictEqual(fs.readFileSync(f1.filePath, 'utf8').charCodeAt(0), 0xfeff);

      const expired = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      fs.utimesSync(f1.filePath, expired, expired);
      assert.strictEqual(cleanupOldFiles(tmpDir, 7), 1);
      assert(!fs.existsSync(f1.filePath));
      assert(fs.existsSync(f2.filePath));
    });
  });

  test('HTML document builder applies themes, auto TOC, watermarks, header deduplication, and metadata overrides', () => {
    const watermark = buildWatermarkLayer('<script>内部资料</script>');
    assert(watermark.includes('watermark-layer'));
    assert(!watermark.includes('<script>'));

    const reportHtml = buildTextDocumentHtml('# 总纲\n\n## 第一章 背景\n内容一\n\n## 第二章 方案\n内容二', {
      pdfStyle: 'a4',
      theme: 'business',
      fontScale: 'large',
      lineHeight: 'relaxed',
      includeToc: true,
      showDocMeta: true,
      headerText: '秒贴测试页眉',
      watermarkText: '仅供内部参考',
      createdAt: FIXED_DATE
    });
    assert(reportHtml.includes('class="doc-toc"'));
    assert(reportHtml.includes('内容目录（共 2 节）'));
    assert(reportHtml.includes('秒贴测试页眉'));
    assert(reportHtml.includes('正式公文'));
    assert(reportHtml.includes('watermark-layer'));

    assert.strictEqual(injectDocumentToc('<h2>唯一标题</h2><p>正文</p>', true).tocHtml, '');

    for (const [id, expectedName, expectedPaper] of [
      ['editorial', '象牙出版物', '#FAF8F4'],
      ['swiss', '瑞士网格', '#FFFFFF'],
      ['warmpaper', '暖杏手账', '#FDF8F0'],
      ['technical', '极简工程', '#FAFAFC'],
      ['academic', '墨玉书卷', '#F9FBFA']
    ]) {
      const cleanPreview = buildPreviewHtml({ text: '# 主题验测\n正文' }, { format: 'pdf', theme: id });
      assert(!cleanPreview.includes(expectedName));
      assert(!cleanPreview.includes('class="doc-meta"'));
      assert(cleanPreview.includes(`data-doc-theme="${id}"`));
      assert(cleanPreview.includes(`--paper-bg: ${expectedPaper}`));
      assert(cleanPreview.includes('<footer class="doc-footer-stamp"><span>秒贴</span></footer>'));

      const metaPreview = buildPreviewHtml({ text: '# 主题验测\n正文' }, { format: 'pdf', theme: id, showDocMeta: true });
      assert(metaPreview.includes(expectedName));
    }

    const customPreview = buildPreviewHtml(
      {
        text: '# 原标题\n原正文',
        editedHtml: '<div class="doc-body"><p>修改后正文</p></div>',
        docOverrides: {
          customTitle: '自定义终稿标题',
          subtitle: '整理：技术组',
          showMeta: false,
          showFooter: false
        }
      },
      { format: 'pdf', theme: 'editorial' }
    );
    assert(customPreview.includes('自定义终稿标题'));
    assert(customPreview.includes('整理：技术组'));
    assert(customPreview.includes('修改后正文'));
    assert(!customPreview.includes('class="doc-meta"'));
    assert(!customPreview.includes('class="doc-footer-stamp"'));

    const longTitleText = '# 关于 2026 年度不对称催化研究进展与跨底物泛化性能评估的完整总结报告\n\n## 第一节\n正文内容';
    const pdfMarkup = buildTextDocumentHtml(longTitleText, {
      pdfStyle: 'a4',
      headerText: '内部评审页眉',
      isPdfExport: true,
      createdAt: FIXED_DATE
    });
    assert(pdfMarkup.includes('关于 2026 年度不对称催化研究进展与跨底物泛化性能评估的完整总结报告'));
    assert(!pdfMarkup.includes('class="md-h1"'));
    assert(!pdfMarkup.includes('class="doc-custom-header"'));
  });

  test('DOCX builder writes native OOXML headings, headers, page fields, formulas, and round-trips via docxReader', async () => {
    const iconData = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png')).toString('base64');
    const withMedia = buildDocxBuffer(
      {
        text: '# Word 导出测试\n\n- [x] 验证原生 OOXML\n\n| 列A | 列B |\n| --- | --- |\n| 1 | 2 |',
        images: [{ src: iconData, caption: '测试图注' }]
      },
      { theme: 'business', pdfOrientation: 'landscape', pdfMargin: 'narrow' }
    );
    assert(Buffer.isBuffer(withMedia.buffer));
    assert.strictEqual(withMedia.buffer[0], 0x50);
    assert.strictEqual(withMedia.buffer[1], 0x4b);
    assert(withMedia.buffer.length > 3000);

    const academicDocx = buildDocxBuffer(
      {
        text: [
          '# 实验与公式汇报',
          '',
          '## 一、手性控制',
          '主体采用 *(R)*-构型与 H~2~O 配体，**核心结论**如 $\\Delta\\Delta G^\\ddagger = -RT \\ln(k_R/k_S)$ 所示[^ref1]。',
          '',
          '```python',
          'print("ok")',
          '```',
          '',
          '[^ref1]: 测试脚注说明。'
        ].join('\n')
      },
      { headerText: '内部评审专用', pdfPageNumber: 'right', theme: 'academic' }
    );

    const docXml = extractZipEntry(academicDocx.buffer, 'word/document.xml');
    const stylesXml = extractZipEntry(academicDocx.buffer, 'word/styles.xml');
    const footerXml = extractZipEntry(academicDocx.buffer, 'word/footer1.xml');
    const headerXml = extractZipEntry(academicDocx.buffer, 'word/header1.xml');

    assert(docXml.includes('w:pStyle w:val="Heading2"'));
    assert(stylesXml.includes('w:styleId="Heading1"') && stylesXml.includes('w:outlineLvl'));
    assert(docXml.includes('w:vertAlign w:val="superscript"'));
    assert(docXml.includes('注释与脚注'));
    assert(docXml.includes('测试脚注说明'));
    assert(docXml.includes('PYTHON'));
    assert(footerXml.includes('PAGE') && footerXml.includes('NUMPAGES'));
    assert(headerXml.includes('内部评审专用'));

    const restoredMd = extractDocxToMarkdown(academicDocx.buffer);
    assert(restoredMd.includes('*(R)*') || restoredMd.includes('*R*'));
    assert(restoredMd.includes('H~2~O'));
    assert(restoredMd.includes('**核心结论**'));

    await withTempDir('miaotie-docx-import-', async (tmpDir) => {
      const saved = await exportDocxFile(
        { text: '# 实验结论\n\n- [x] 已验证\n\n| 指标 | 结果 |\n| --- | --- |\n| 产率 | 96% |' },
        tmpDir,
        { theme: 'academic' },
        FIXED_DATE
      );
      const imported = await readLocalDocumentFile(saved.filePath);
      assert.strictEqual(imported.ext, '.docx');
      assert(imported.text.includes('实验结论'));
      assert(imported.text.includes('| 指标 | 结果 |'));
      assert(imported.text.includes('| 产率 | 96% |'));
      assert(imported.text.includes('- [x] 已验证'));
    });
  });

  test('HTML-to-Markdown, standalone HTML, batch queue, merged anthology, and overwrite bounds work end to end', async () => {
    const rich = '<h2>实验结果</h2><table><tr><th>指标</th><th>数值</th></tr><tr><td>收率</td><td><strong>95%</strong></td></tr></table>';
    const md = htmlToMarkdown(rich);
    assert(md.includes('## 实验结果'));
    assert(md.includes('| 指标 | 数值 |'));
    assert(md.includes('**95%**'));

    const mdDoc = buildMarkdownDocument({ text: '', html: rich, images: [{ src: 'data:image/png;base64,AAAA', caption: '谱图 A' }] });
    assert(mdDoc.content.includes('谱图 A'));

    await withTempDir('miaotie-export-', async (tmpDir) => {
      const inDir = path.join(tmpDir, 'in');
      const outDir = path.join(tmpDir, 'out');
      fs.mkdirSync(inDir, { recursive: true });

      const singleHtml = await exportHtmlFile(
        { text: '# 单文件导出\n\n正文测试' },
        outDir,
        { theme: 'minimal', pdfStyle: 'a4', includeToc: false },
        FIXED_DATE
      );
      const singleHtmlBody = fs.readFileSync(singleHtml.filePath, 'utf8').split('<body')[1] || '';
      assert(singleHtmlBody.includes('<footer class="doc-footer-stamp"><span>秒贴</span></footer>'));
      assert(!singleHtmlBody.includes('生成时间：'));

      const mdSaved = await exportMarkdownFile({ text: '', html: rich }, outDir, {}, FIXED_DATE);
      assert(fs.existsSync(mdSaved.filePath));

      const mdFile = path.join(inDir, '第一章_方案.md');
      const htmlFile = path.join(inDir, '第二章_表格.html');
      const badFile = path.join(inDir, 'binary.exe');
      fs.writeFileSync(mdFile, '方案正文内容，联系人 13911112222', 'utf8');
      fs.writeFileSync(htmlFile, '<table><tr><th>指标</th><th>数值</th></tr><tr><td>耗时</td><td>12ms</td></tr></table>', 'utf8');
      fs.writeFileSync(badFile, 'MZ_FAKE', 'utf8');

      const events = [];
      const batchSummary = await exportBatchFiles(
        [mdFile, htmlFile, badFile],
        outDir,
        { format: 'html', theme: 'business', pdfStyle: 'a4', preserveRichFormat: true },
        (ev) => events.push(ev)
      );
      assert.strictEqual(batchSummary.total, 3);
      assert.strictEqual(batchSummary.succeeded, 2);
      assert.strictEqual(batchSummary.failed, 1);
      assert(events.some((e) => e.status === 'processing'));
      assert(events.some((e) => e.status === 'done'));
      assert(events.some((e) => e.status === 'error'));

      const merged = await exportMergedBatch(
        [mdFile, htmlFile],
        outDir,
        { format: 'html', theme: 'academic', redactEnabled: true },
        { mergeTitle: '年度研发合订本' }
      );
      assert.strictEqual(merged.mergeMode, true);
      assert.strictEqual(merged.succeeded, 2);
      const mergedHtml = fs.readFileSync(merged.mergedFile.filePath, 'utf8');
      assert(mergedHtml.includes('年度研发合订本'));
      assert(mergedHtml.includes('第 1 章 · 第一章_方案'));
      assert(mergedHtml.includes('139••••2222'));
      assert(!mergedHtml.includes('13911112222'));

      // In-place overwrite inside outputDir succeeds; out-of-bounds target falls back to a fresh file
      const initial = await exportContent(
        { text: '# 初始文档', customFileName: '覆盖测试' },
        outDir,
        { format: 'html', theme: 'editorial' },
        FIXED_DATE
      );
      const updated = await exportContent(
        {
          text: '# 初始文档',
          editedHtml: '<div class="doc-body"><p>二次改稿终稿内容</p></div>',
          overwriteFilePath: initial.filePath,
          docOverrides: { customTitle: '覆盖后新标题' }
        },
        outDir,
        { format: 'html', theme: 'swiss' },
        FIXED_DATE
      );
      assert.strictEqual(updated.overwritten, true);
      assert.strictEqual(updated.filePath, initial.filePath);
      const updatedHtml = fs.readFileSync(initial.filePath, 'utf8');
      assert(updatedHtml.includes('覆盖后新标题'));
      assert(updatedHtml.includes('二次改稿终稿内容'));

      const outsidePath = path.join(os.tmpdir(), 'outside_probe.html');
      const fallback = await exportContent(
        { text: '边界测试', overwriteFilePath: outsidePath },
        outDir,
        { format: 'html' },
        FIXED_DATE
      );
      assert.strictEqual(fallback.overwritten, false);
      assert.strictEqual(path.dirname(fallback.filePath), outDir);
      assert(!fs.existsSync(outsidePath));
    });
  });
};
