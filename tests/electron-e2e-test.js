const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const { generatePdfFile } = require('../src/main/fileGenerator');
const { copyFileToClipboard, inspectMacPasteboard } = require('../src/main/platformBridge');

const SAMPLE_CHAT_WITH_TABLE = `我：今天讨论一下周末出行的安排，顺便把两个方案的费用列个对比表吧。

AI：好的！我帮你整理成清晰的表格，方便群里所有人直接看明白：

### 一、两个出行方案对比

| 对比项 | 方案 A（湖畔露营） | 方案 B（城市慢游） |
| --- | --- | --- |
| 出发时间 | 周六 09:00 | 周六 10:30 |
| 人均交通 | 60 元（拼车） | 20 元（地铁） |
| 人均餐饮 | 150 元（烧烤） | 180 元（川菜+咖啡） |

> 提示：Markdown 表格和网页/Word/Excel 富文本表格都能自动保留网格边框！

我：太清楚了，马上发群里！`;

app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const outDir = path.join(__dirname, 'tmp-e2e');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  try {
    const iconDataUrl = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png')).toString('base64');
    const richHtmlSample = `
      <h2>季度实验与预算汇总表</h2>
      <p>以下内容从网页/Excel 复制，包含<strong>合并单元格</strong>与<strong>内嵌图片</strong>：</p>
      <table>
        <tr><th colspan="3">2026 Q4 实验项目进度</th></tr>
        <tr><th>项目</th><th>状态</th><th>预算</th></tr>
        <tr><td>反应筛选 A</td><td>已完成</td><td>¥12,000</td></tr>
        <tr><td>手性 HPLC 验证</td><td>进行中</td><td>¥8,500</td></tr>
      </table>
      <p>附带示意图：</p>
      <img src="${iconDataUrl}" alt="示意图" />
    `;

    const mobilePdf = await generatePdfFile(SAMPLE_CHAT_WITH_TABLE, outDir, {
      pdfStyle: 'mobile',
      detectDialogue: true
    });
    const richPdf = await generatePdfFile('季度实验与预算汇总表', outDir, {
      pdfStyle: 'mobile',
      preserveRichFormat: true,
      html: richHtmlSample
    });
    const pureImgPdf = await generatePdfFile('', outDir, {
      pdfStyle: 'mobile',
      images: [iconDataUrl]
    });

    for (const item of [mobilePdf, richPdf, pureImgPdf]) {
      assert(fs.existsSync(item.filePath), `PDF missing: ${item.filePath}`);
      const buf = fs.readFileSync(item.filePath);
      assert(buf.slice(0, 5).toString('ascii') === '%PDF-', 'Invalid PDF header');
      assert(buf.length > 5000, `PDF unexpectedly tiny: ${buf.length} bytes`);
      console.log(`Generated [${item.mode}] PDF: ${item.fileName} (${buf.length} bytes)`);
    }

    if (process.platform === 'darwin') {
      const clipRes = await copyFileToClipboard(richPdf.filePath);
      assert.strictEqual(clipRes.copied, true, 'Failed to copy PDF to macOS pasteboard');
      const pbInfo = await inspectMacPasteboard();
      assert(pbInfo.filePaths.some((p) => fs.realpathSync(p) === fs.realpathSync(richPdf.filePath)));
      console.log('Verified macOS pasteboard holds rich table+image PDF:', richPdf.fileName);
    }

    console.log('E2E_RICH_PDF=' + richPdf.filePath);
    console.log('Electron E2E test PASSED!');
    app.exit(0);
  } catch (err) {
    console.error('Electron E2E test FAILED:', err);
    app.exit(1);
  }
});
