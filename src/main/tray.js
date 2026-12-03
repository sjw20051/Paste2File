const fs = require('fs');
const path = require('path');
const { Tray, Menu, nativeImage, shell } = require('electron');
const {
  APP_NAME,
  APP_SHORT_NAME,
  THEME_PRESETS,
  SHORTCUT_PRESETS,
  getPasteKeyLabel,
  formatBytes
} = require('./config');
const { copyFileToClipboard } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

const FORMAT_MENU_ITEMS = [
  { value: 'pdf', label: 'PDF 文档' },
  { value: 'docx', label: 'Word (.docx)' },
  { value: 'png', label: '长图 PNG' },
  { value: 'html', label: 'HTML 离线页' },
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'txt', label: 'TXT 纯文本' }
];

const PDF_STYLE_MENU_ITEMS = [
  { value: 'mobile', label: '移动阅读版（窄幅）' },
  { value: 'a4', label: '标准 A4 版' }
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

function createTrayController({
  store,
  converter,
  onShowWindow,
  onQuit,
  onSettingsChanged,
  onStateChange,
  onToast
}) {
  let tray = null;

  async function applySetting(patch) {
    const prev = store.getSettings();
    const next = store.updateSettings(patch);
    if (typeof onSettingsChanged === 'function') onSettingsChanged(prev, next);
    await onStateChange();
  }

  function refresh() {
    if (!tray) return;
    const settings = store.getSettings();
    const shortcutLabel = resolveShortcutLabel(settings.shortcut);
    const recentItems = store.getHistory().slice(0, 5);
    const themeMenuItems = THEME_PRESETS.map((t) => ({ value: t.id, label: t.name }));

    const menu = Menu.buildFromTemplate([
      {
        label: `转换剪贴板内容 (${shortcutLabel})`,
        click: () => converter.convertClipboard({ fromHotkey: false, autoPaste: false })
      },
      { type: 'separator' },
      {
        label: '输出格式',
        submenu: buildRadioSubmenu(FORMAT_MENU_ITEMS, settings.format, (format) => applySetting({ format }))
      },
      {
        label: 'PDF 版式',
        submenu: buildRadioSubmenu(PDF_STYLE_MENU_ITEMS, settings.pdfStyle, (pdfStyle) => applySetting({ pdfStyle }))
      },
      {
        label: '排版主题',
        submenu: buildRadioSubmenu(themeMenuItems, settings.theme, (theme) => applySetting({ theme }))
      },
      { type: 'separator' },
      {
        label: '开启隐私脱敏',
        type: 'checkbox',
        checked: Boolean(settings.redactEnabled),
        click: (item) => applySetting({ redactEnabled: item.checked })
      },
      {
        label: '开启剪贴板长文提醒',
        type: 'checkbox',
        checked: Boolean(settings.clipboardGuardEnabled),
        click: (item) => applySetting({ clipboardGuardEnabled: item.checked })
      },
      {
        label: '按快捷键后自动粘贴',
        type: 'checkbox',
        checked: Boolean(settings.autoPaste),
        click: (item) => applySetting({ autoPaste: item.checked })
      },
      { type: 'separator' },
      { label: '最近记录', submenu: buildRecentSubmenu(recentItems, converter, onToast) },
      { label: '打开主窗口...', click: () => onShowWindow() },
      { label: '打开保存目录', click: () => shell.openPath(store.outputDir) },
      { type: 'separator' },
      { label: `退出${APP_SHORT_NAME}`, click: () => onQuit() }
    ]);

    tray.setContextMenu(menu);
    tray.setToolTip(`${APP_NAME}（${shortcutLabel}）`);
  }

  function init() {
    const icon = loadTrayIcon();
    tray = new Tray(icon);
    if (isMac && icon.isEmpty()) {
      tray.setTitle(APP_SHORT_NAME);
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
