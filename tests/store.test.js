const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { AppStore } = require('../src/main/store');
const { createClipboardWatcher } = require('../src/main/clipboardWatcher');
const { collectDiagnostics } = require('../src/main/diagnostics');
const { exportTxtFile } = require('../src/main/export/fileExporter');
const {
  getWinScriptPath,
  copyFileToClipboard,
  inspectMacPasteboard
} = require('../src/main/platform/bridge');
const { withTempDir } = require('./harness');

const FIXED_DATE = new Date(2026, 10, 27, 14, 35);

module.exports = function registerStoreAndSystemTests(test) {
  test('AppStore validates malformed settings on disk and persists partial updates', async () => {
    await withTempDir('paste2file-store-', async (tmpDir) => {
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify({ format: 'invalid', cleanupDays: 999, autoPaste: 'yes' }),
        'utf8'
      );
      const store = new AppStore(tmpDir);
      assert.strictEqual(store.getSettings().format, 'pdf');
      assert.strictEqual(store.getSettings().cleanupDays, 0);
      assert.strictEqual(store.getSettings().autoPaste, true);

      store.updateSettings({
        appearance: 'dark',
        format: 'docx',
        pdfStyle: 'a4',
        pdfOrientation: 'landscape',
        pdfMargin: 'narrow',
        pdfPageNumber: 'right',
        cleanupDays: 30,
        preserveRichFormat: false,
        redactEnabled: true,
        redactRules: { ipv4: true },
        clipboardGuardEnabled: true,
        clipboardGuardMinChars: 800
      });

      const reloaded = new AppStore(tmpDir).getSettings();
      assert.strictEqual(reloaded.appearance, 'dark');
      assert.strictEqual(reloaded.format, 'docx');
      assert.strictEqual(reloaded.pdfStyle, 'a4');
      assert.strictEqual(reloaded.pdfOrientation, 'landscape');
      assert.strictEqual(reloaded.pdfMargin, 'narrow');
      assert.strictEqual(reloaded.pdfPageNumber, 'right');
      assert.strictEqual(reloaded.cleanupDays, 30);
      assert.strictEqual(reloaded.preserveRichFormat, false);
      assert.strictEqual(reloaded.redactEnabled, true);
      assert.strictEqual(reloaded.redactRules.ipv4, true);
      assert.strictEqual(reloaded.clipboardGuardEnabled, true);
      assert.strictEqual(reloaded.clipboardGuardMinChars, 800);
    });
  });

  test('AppStore manages custom templates, history updates, stats, and custom output directories', async () => {
    await withTempDir('miaotie-store-crud-', async (tmpDir) => {
      const storeDir = path.join(tmpDir, 'appdata');
      const customOut = path.join(tmpDir, 'exports');
      fs.mkdirSync(customOut, { recursive: true });

      const store = new AppStore(storeDir);
      store.updateSettings({
        format: 'html',
        theme: 'academic',
        fontScale: 'large',
        lineHeight: 'relaxed',
        watermarkText: '个人归档'
      });
      const tpl = store.saveCustomTemplate({ name: '科研论文摘录', desc: '墨青大字版' });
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
        title: '初始标题',
        fileName: '长图示例.png',
        filePath: path.join(store.outputDir, '长图示例.png'),
        format: 'png',
        mode: 'markdown',
        charCount: 320,
        sizeBytes: 4096,
        createdAt: new Date().toISOString(),
        sourceSnapshot: { text: '回填原文内容', html: '', customFileName: '长图示例' }
      });
      assert.strictEqual(store.getStats().totalCount, 1);
      assert.strictEqual(store.getStats().totalChars, 320);
      assert.strictEqual(store.getStats().byFormat.png, 1);
      assert.strictEqual(store.getHistory()[0].sourceSnapshot.text, '回填原文内容');

      const patched = store.updateHistoryItem('rec_1', { title: '更新后标题', sizeBytes: 8192 });
      assert.strictEqual(patched.title, '更新后标题');
      assert.strictEqual(store.getHistory()[0].sizeBytes, 8192);

      assert(store.deleteHistoryItem('rec_1'));
      assert.strictEqual(store.getHistory().length, 0);

      store.updateSettings({ customOutputDir: customOut });
      assert.strictEqual(store.outputDir, customOut);
      store.updateSettings({ customOutputDir: '' });
      assert.strictEqual(store.outputDir, store.defaultOutputDir);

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
    });
  });

  test('clipboard watcher deduplicates repeated content and respects length thresholds', () => {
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

    watcher.tick();
    assert.strictEqual(alerts.length, 1);
  });

  test('platform clipboard bridge assets are present and valid', () => {
    const psPath = getWinScriptPath();
    assert(fs.existsSync(psPath));
    const script = fs.readFileSync(psPath, 'utf8');
    assert(script.includes('SetFileDropList'));
    assert(script.includes('SendInput'));
    assert(script.includes('FromBase64String'));
  });

  if (process.platform === 'darwin') {
    test('macOS native helper writes file URLs to NSPasteboard', async () => {
      await withTempDir('paste2file-mac-', async (tmpDir) => {
        const f = await exportTxtFile('剪贴板写入实测文本\n核验文件对象格式', tmpDir, FIXED_DATE);
        const res = await copyFileToClipboard(f.filePath);
        assert.strictEqual(res.copied, true);
        const info = await inspectMacPasteboard();
        assert(info && Array.isArray(info.filePaths));
        assert(info.filePaths.some((p) => fs.realpathSync(p) === fs.realpathSync(f.filePath)));
        assert(info.types.includes('public.file-url'));
      });
    });
  }
};
