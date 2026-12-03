const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const { exportPdfFile, exportDocxFile, exportPngFile } = require('../src/main/export/fileExporter');
const { copyFileToClipboard, inspectMacPasteboard } = require('../src/main/platform/bridge');

const SAMPLE_DIALOGUE = `陈晨 09:42
周四上午的研发例会纪要和两套测试方案的预算对比我已经汇总好了，转成文件方便大家查看。

林涛 09:45
收到，下面按模块列出对比表与安排：

### 一、方案预算对比

| 评估维度 | 方案 A（常规批次） | 方案 B（并行加速） |
| --- | --- | --- |
| 预计周期 | 5 个工作日 | 3 个工作日 |
| 耗材费用 | 1,200 元 | 1,850 元 |
| 复测余量 | 预留 1 次复核 | 预留 2 次复核 |

> 备注：网页表格、电子表格与图片均可原格式导出为 PDF。`;

app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const outDir = path.join(__dirname, 'tmp-e2e');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  try {
    const iconDataUrl =
      'data:image/png;base64,' +
      fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png')).toString('base64');

    const richHtml = `
      <h2>季度测试进度与预算表</h2>
      <p>以下内容保留<strong>合并单元格</strong>与<strong>内嵌图片</strong>：</p>
      <table>
        <tr><th colspan="3">2026 Q4 实验进度汇总</th></tr>
        <tr><th>项目</th><th>状态</th><th>预算</th></tr>
        <tr><td>反应条件筛选</td><td>已完成</td><td>¥12,000</td></tr>
        <tr><td>手性分析验证</td><td>进行中</td><td>¥8,500</td></tr>
      </table>
      <img src="${iconDataUrl}" alt="示意图" />
    `;

    const dialoguePdf = await exportPdfFile(
      { text: SAMPLE_DIALOGUE },
      outDir,
      { pdfStyle: 'mobile', detectDialogue: true }
    );
    const richPdf = await exportPdfFile(
      { text: '季度测试进度与预算表', html: richHtml },
      outDir,
      { pdfStyle: 'mobile', preserveRichFormat: true }
    );
    const imgPdf = await exportPdfFile(
      { images: [{ src: iconDataUrl, caption: '秒贴新图标示意' }] },
      outDir,
      { pdfStyle: 'mobile' }
    );
    const landscapePdf = await exportPdfFile(
      { text: SAMPLE_DIALOGUE },
      outDir,
      { pdfStyle: 'a4', pdfOrientation: 'landscape', pdfMargin: 'narrow', pdfPageNumber: 'right', theme: 'business' }
    );
    const wordDocx = await exportDocxFile(
      { text: SAMPLE_DIALOGUE, images: [{ src: iconDataUrl, caption: '内嵌示例图' }] },
      outDir,
      { theme: 'business', pdfOrientation: 'portrait', headerText: '端到端测试页眉', pdfPageNumber: 'center' }
    );
    const longPng = await exportPngFile(
      { text: SAMPLE_DIALOGUE },
      outDir,
      { pdfStyle: 'mobile', theme: 'fresh', detectDialogue: true, customFileName: '自定义长图测试' }
    );

    for (const item of [dialoguePdf, richPdf, imgPdf, landscapePdf]) {
      assert(fs.existsSync(item.filePath), `缺少 PDF 文件: ${item.filePath}`);
      const buf = fs.readFileSync(item.filePath);
      assert(buf.subarray(0, 5).toString('ascii') === '%PDF-', 'PDF 文件头不合法');
      assert(buf.length > 5000, `PDF 体积异常偏小: ${buf.length} bytes`);
      console.log(`已生成 [${item.mode}] PDF: ${item.fileName} (${buf.length} bytes)`);
    }

    assert(fs.existsSync(wordDocx.filePath), '缺少 DOCX 文件');
    const docxBuf = fs.readFileSync(wordDocx.filePath);
    assert(docxBuf[0] === 0x50 && docxBuf[1] === 0x4b, 'DOCX ZIP 文件头不合法');
    console.log(`已生成 [${wordDocx.mode}] DOCX: ${wordDocx.fileName} (${docxBuf.length} bytes)`);

    assert(fs.existsSync(longPng.filePath), '缺少 PNG 文件');
    assert.strictEqual(longPng.fileName, '自定义长图测试.png', '自定义 PNG 文件名不符');
    const pngBuf = fs.readFileSync(longPng.filePath);
    assert(
      pngBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      'PNG 文件头不合法'
    );
    const pngW = pngBuf.readUInt32BE(16);
    const pngH = pngBuf.readUInt32BE(20);
    assert(pngW >= 500 && pngH >= 300, `PNG 尺寸异常: ${pngW}x${pngH}`);
    console.log(`已生成 [${longPng.mode}] PNG: ${longPng.fileName} (${pngW}x${pngH}, ${pngBuf.length} bytes)`);

    if (process.platform === 'darwin') {
      const clipRes = await copyFileToClipboard(richPdf.filePath);
      assert.strictEqual(clipRes.copied, true);
      const info = await inspectMacPasteboard();
      assert(info.filePaths.some((p) => fs.realpathSync(p) === fs.realpathSync(richPdf.filePath)));
      console.log('已验证 macOS 剪贴板包含生成文件:', richPdf.fileName);
    }

    console.log('Electron 端到端测试通过！');
    fs.rmSync(outDir, { recursive: true, force: true });
    app.exit(0);
  } catch (err) {
    console.error('Electron 端到端测试失败:', err);
    fs.rmSync(outDir, { recursive: true, force: true });
    app.exit(1);
  }
});
