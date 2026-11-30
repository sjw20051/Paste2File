const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const SAMPLE_TEXT = `我：周末聚餐和活动方案太长了，顺便把两个方案的费用做个表格对比吧。

AI：没问题！已经为你梳理好清晰表格与流程：

### 一、费用对比表

| 对比项 | 方案 A（露营） | 方案 B（城市慢游） |
| --- | --- | --- |
| 时间 | 周六 09:00 | 周六 14:30 |
| 人均交通 | 60 元 | 20 元 |
| 人均餐饮 | 150 元 | 180 元 |

> 提示：手机网页版现在支持网格表格与图片合成 PDF！

我：太赞了！`;

app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const outDir = path.join(__dirname, 'tmp-pwa');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const iconDataUrl = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'docs', 'icon-192.png')).toString('base64');

  const win = new BrowserWindow({
    show: false,
    width: 420,
    height: 800,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false
    }
  });

  try {
    await win.loadFile(path.join(__dirname, '..', 'docs', 'index.html'));
    const res = await win.webContents.executeJavaScript(`
      (async () => {
        const pdf = await window.Paste2FilePdfEngine.renderTextToPdf(${JSON.stringify(SAMPLE_TEXT)}, {
          pdfStyle: 'mobile',
          detectDialogue: true,
          images: [${JSON.stringify(iconDataUrl)}]
        });
        const richHtml = '<h3>网页表格测试</h3><table><tr><th>项目</th><th>金额</th></tr><tr><td>交通</td><td>60元</td></tr><tr><td>餐饮</td><td>150元</td></tr></table>';
        const richPdf = await window.Paste2FilePdfEngine.renderTextToPdf('网页表格测试', {
          pdfStyle: 'mobile',
          preserveRichFormat: true,
          richHtml,
          images: [${JSON.stringify(iconDataUrl)}]
        });
        const longCell = '这是一段超长单元格说明文字用于触发跨页单行超页边界检查。'.repeat(45);
        const stressRows = Array.from({ length: 12 }, (_, idx) => '| 行' + (idx + 1) + ' | ' + (idx === 10 ? longCell : '常规内容说明') + ' |').join('\\n');
        const stressMd = '### 极端分页与围栏参数测试\\n\\n\`\`\`js title=demo.js\\nconst a = 1;\\n\`\`\`\\n\\n| 编号 | 详细说明 |\\n| --- | --- |\\n' + stressRows;
        const stressPdf = await window.Paste2FilePdfEngine.renderTextToPdf(stressMd, {
          pdfStyle: 'mobile',
          detectDialogue: false
        });
        const binToBase64 = (u8) => {
          let s = '';
          for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
          return btoa(s);
        };
        return {
          mobileName: pdf.fileName,
          mobilePages: pdf.pageCount,
          mobileBase64: binToBase64(pdf.pdfBytes),
          richName: richPdf.fileName,
          richPages: richPdf.pageCount,
          richBase64: binToBase64(richPdf.pdfBytes),
          stressPages: stressPdf.pageCount,
          stressBytes: stressPdf.pdfBytes.length
        };
      })();
    `);

    const mobileBuf = Buffer.from(res.mobileBase64, 'base64');
    const richBuf = Buffer.from(res.richBase64, 'base64');

    assert(mobileBuf.slice(0, 5).toString('ascii') === '%PDF-', 'PWA mobile PDF header invalid');
    assert(richBuf.slice(0, 5).toString('ascii') === '%PDF-', 'PWA rich PDF header invalid');
    assert(mobileBuf.length > 10000, 'PWA mobile PDF unexpectedly tiny');
    assert(richBuf.length > 10000, 'PWA rich PDF unexpectedly tiny');
    assert(res.stressPages >= 2 && res.stressPages < 20, 'Unexpected stress page count: ' + res.stressPages);
    assert(res.stressBytes > 10000, 'PWA stress PDF unexpectedly tiny');

    fs.writeFileSync(path.join(outDir, 'pwa-table-img.pdf'), mobileBuf);
    fs.writeFileSync(path.join(outDir, 'pwa-rich-html.pdf'), richBuf);

    console.log(`PWA table+img PDF OK: ${res.mobileName} (${res.mobilePages} pages, ${mobileBuf.length} bytes)`);
    console.log(`PWA rich HTML PDF OK: ${res.richName} (${res.richPages} pages, ${richBuf.length} bytes)`);
    console.log(`PWA stress table+fence PDF OK: (${res.stressPages} pages, ${res.stressBytes} bytes)`);
    console.log('PWA E2E test PASSED!');
    fs.rmSync(outDir, { recursive: true, force: true });
    app.exit(0);
  } catch (err) {
    console.error('PWA E2E test FAILED:', err);
    fs.rmSync(outDir, { recursive: true, force: true });
    app.exit(1);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
});
