const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const SAMPLE_TEXT = `我：周末聚餐和活动方案太长了，直接发微信群太刷屏，帮我整理一下发成文件吧。

AI：没问题！已经为你梳理好清晰版本，群里点开文件一眼看完：

### 一、时间与地点
- **时间**：本周六 14:30 集合，18:00 聚餐
- **地点**：市中心创意园东门咖啡馆

### 二、活动流程
1. 下午先喝咖啡、聊聊近期近况与项目想法；
2. 傍晚步行 5 分钟到旁边的川菜馆聚餐；

\`\`\`python
total = 60 + 150
print("人均预算:", total)
\`\`\`

> 提示：手机网页版纯前端 100% 本地生成，不上传任何隐私数据！

我：太赞了，马上发群里！`;

app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const outDir = path.join(__dirname, 'tmp-pwa');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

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
      (() => {
        const pdf = window.Paste2FilePdfEngine.renderTextToPdf(${JSON.stringify(SAMPLE_TEXT)}, {
          pdfStyle: 'mobile',
          detectDialogue: true
        });
        const a4 = window.Paste2FilePdfEngine.renderTextToPdf(${JSON.stringify(SAMPLE_TEXT)}, {
          pdfStyle: 'a4',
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
          a4Name: a4.fileName,
          a4Pages: a4.pageCount,
          a4Base64: binToBase64(a4.pdfBytes)
        };
      })();
    `);

    const mobileBuf = Buffer.from(res.mobileBase64, 'base64');
    const a4Buf = Buffer.from(res.a4Base64, 'base64');

    assert(mobileBuf.slice(0, 5).toString('ascii') === '%PDF-', 'PWA mobile PDF header invalid');
    assert(a4Buf.slice(0, 5).toString('ascii') === '%PDF-', 'PWA A4 PDF header invalid');
    assert(mobileBuf.length > 10000, 'PWA mobile PDF unexpectedly tiny');
    assert(a4Buf.length > 10000, 'PWA A4 PDF unexpectedly tiny');

    const mobilePath = path.join(outDir, 'pwa-mobile-test.pdf');
    const a4Path = path.join(outDir, 'pwa-a4-test.pdf');
    fs.writeFileSync(mobilePath, mobileBuf);
    fs.writeFileSync(a4Path, a4Buf);

    console.log(`PWA mobile PDF OK: ${res.mobileName} (${res.mobilePages} pages, ${mobileBuf.length} bytes)`);
    console.log(`PWA A4 PDF OK: ${res.a4Name} (${res.a4Pages} pages, ${a4Buf.length} bytes)`);
    console.log('PWA E2E test PASSED!');
    app.exit(0);
  } catch (err) {
    console.error('PWA E2E test FAILED:', err);
    app.exit(1);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
});
