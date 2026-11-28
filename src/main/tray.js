const fs = require('fs');
const path = require('path');
const { Tray, Menu, nativeImage, shell } = require('electron');
const { APP_NAME, SHORTCUT_PRESETS, getPasteKeyLabel } = require('./config');
const { formatBytes } = require('./converter');
const { copyFileToClipboard } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

const FORMAT_MENU_ITEMS = [
  { value: 'pdf', label: 'PDF 文档（保留表格与图片排版）' },
  { value: 'txt', label: 'TXT 纯文本（体积最小，方便复制）' }
];

const PDF_STYLE_MENU_ITEMS = [
  { value: 'mobile', label: '移动阅读版（大字号，适合手机端查看）' },
  { value: 'a4', label: '标准 A4 版（适合宽表格与打印）' }
];

function resolveShortcutLabel(shortcutValue) {
  const match = SHORTCUT_PRESETS.find((item) => item.value === shortcutValue);
  if (!match) return shortcutValue;
  return isMac ? match.macLabel : match.winLabel;
}

function loadTrayIcon() {
  const assetsDir = path.join(__dirname, '..', '..', 'assets');
  const primary = path.join(assetsDir, isMac ? 'trayTemplate.png' : 'tray-win.png');
  if (fs.existsSync(primary)) {
    const img = nativeImage.createFromPath(primary);
    if (isMac) img.setTemplateImage(true);
    return img;
  }

  const fallback = path.join(assetsDir, 'icon.png');
  if (fs.existsSync(fallback)) {
    const img = nativeImage.createFromPath(fallback).resize({ width: 18, height: 18 });
    if (isMac) img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createEmpty();
}

function buildRadioSubmenu(items, currentValue, onSelect) {
  return items.map((item) => ({
    label: item.label,
    type: 'radio',
    checked: currentValue === item.value,
    click: () => onSelect(item.value)
  }));
}

function buildRecentSubmenu(recentItems, converter, onToast) {
  if (recentItems.length === 0) {
    return [{ label: '暂无转换记录', enabled: false }];
  }

  const pasteKey = getPasteKeyLabel();
  return recentItems.map((item) => ({
    label: `${item.format.toUpperCase()} · ${item.fileName} (${formatBytes(item.sizeBytes)})`,
    enabled: item.exists,
    click: async () => {
      const res = await copyFileToClipboard(item.filePath);
      if (res.copied) {
        converter.notify('已重新复制文件', `${item.fileName}，按 ${pasteKey} 粘贴发送`);
        onToast('success', `已重新复制 ${item.fileName} 到剪贴板`);
      }
    }
  }));
}

function createTrayController({ store, converter, onShowWindow, onQuit, onStateChange, onToast }) {
  let tray = null;

  async function applySetting(patch) {
    store.updateSettings(patch);
    await onStateChange();
  }

  function refresh() {
    if (!tray) return;
    const settings = store.getSettings();
    const shortcutLabel = resolveShortcutLabel(settings.shortcut);
    const recentItems = store.getHistory().slice(0, 5);

    const menu = Menu.buildFromTemplate([
      {
        label: `立即转换剪贴板内容 (${shortcutLabel})`,
        click: () => converter.convertClipboard({ fromHotkey: false, autoPaste: false })
      },
      { type: 'separator' },
      {
        label: '输出文件格式',
        submenu: buildRadioSubmenu(FORMAT_MENU_ITEMS, settings.format, (format) => applySetting({ format }))
      },
      {
        label: 'PDF 排版样式',
        submenu: buildRadioSubmenu(PDF_STYLE_MENU_ITEMS, settings.pdfStyle, (pdfStyle) => applySetting({ pdfStyle }))
      },
      {
        label: '智能保留富文本表格与图片',
        type: 'checkbox',
        checked: settings.preserveRichFormat,
        click: (menuItem) => applySetting({ preserveRichFormat: menuItem.checked })
      },
      {
        label: '按快捷键后自动粘贴到当前窗口',
        type: 'checkbox',
        checked: settings.autoPaste,
        click: (menuItem) => applySetting({ autoPaste: menuItem.checked })
      },
      { type: 'separator' },
      { label: '最近转换记录', submenu: buildRecentSubmenu(recentItems, converter, onToast) },
      { label: '打开主界面与设置...', click: () => onShowWindow() },
      { label: '打开文件保存目录', click: () => shell.openPath(store.outputDir) },
      { type: 'separator' },
      { label: `退出${APP_NAME}`, click: () => onQuit() }
    ]);

    tray.setContextMenu(menu);
    tray.setToolTip(`${APP_NAME}（${shortcutLabel}）`);
  }

  function init() {
    const icon = loadTrayIcon();
    tray = new Tray(icon);
    if (isMac && icon.isEmpty()) {
      tray.setTitle('转档');
    }
    refresh();

    if (!isMac) {
      tray.on('double-click', () => onShowWindow());
    }
  }

  return { init, refresh };
}

module.exports = {
  createTrayController,
  resolveShortcutLabel
};
