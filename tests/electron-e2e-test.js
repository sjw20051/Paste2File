const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const { generatePdfFile } = require('../src/main/fileGenerator');
const { copyFileToClipboard, inspectMacPasteboard } = require('../src/main/platformBridge');

const SAMPLE_CHAT = `我：今天讨论一下周末出行的安排，大家先说一下时间、预算和想去的景点吧，免得在微信里一条条刷屏看不清。

AI：好的！我帮你把讨论要点整理成清晰的 3 个模块，方便大家直接对齐：

### 一、推荐行程方案
- **方案 A（轻松周边游）**：周六上午 9:00 出发，去郊区湖畔露营 + 徒步，周日下午 4:00 返程。
- **方案 B（城市文化慢游）**：上午逛博物馆特展，中午吃特色菜，下午找一家安静咖啡馆聊项目。

### 二、预算与分工建议
1. 交通拼车：人均约 60 元，由开车同学提前确认集合点。
2. 餐饮与零食：人均约 150 元，统一记账后 AA。

\`\`\`python
budget_per_person = 60 + 150
print(f"预计人均费用: {budget_per_person} 元")
\`\`\`

> 小提示：发成小文件后，群里所有人点开都能清爽阅读，不会再被超长聊天框刷屏！

我：太清楚了，直接发到微信群里让大家看！`;

app.on('window-all-closed', () => {
  // Keep alive until all E2E assertions finish
});

app.whenReady().then(async () => {
  const outDir = path.join(__dirname, 'tmp-e2e');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  try {
    const mobilePdf = await generatePdfFile(SAMPLE_CHAT, outDir, {
      pdfStyle: 'mobile',
      detectDialogue: true
    });
    const a4Pdf = await generatePdfFile(SAMPLE_CHAT, outDir, {
      pdfStyle: 'a4',
      detectDialogue: false
    });

    for (const item of [mobilePdf, a4Pdf]) {
      assert(fs.existsSync(item.filePath), `PDF missing: ${item.filePath}`);
      const buf = fs.readFileSync(item.filePath);
      assert(buf.slice(0, 5).toString('ascii') === '%PDF-', 'Invalid PDF header');
      assert(buf.length > 5000, `PDF unexpectedly tiny: ${buf.length} bytes`);
      console.log(`Generated ${item.pdfStyle} PDF: ${item.fileName} (${buf.length} bytes)`);
    }

    if (process.platform === 'darwin') {
      const clipRes = await copyFileToClipboard(mobilePdf.filePath);
      assert.strictEqual(clipRes.copied, true, 'Failed to copy PDF to macOS pasteboard');
      const pbInfo = await inspectMacPasteboard();
      assert(pbInfo.filePaths.some((p) => fs.realpathSync(p) === fs.realpathSync(mobilePdf.filePath)));
      console.log('Verified macOS pasteboard holds generated PDF file URL:', mobilePdf.fileName);
    }

    console.log('E2E_OUTPUT_PDF=' + mobilePdf.filePath);
    console.log('Electron E2E test PASSED!');
    app.exit(0);
  } catch (err) {
    console.error('Electron E2E test FAILED:', err);
    app.exit(1);
  }
});
