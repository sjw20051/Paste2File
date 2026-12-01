/**
 * 模块名称：系统托盘 / 顶部状态栏菜单控制模块
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：在系统菜单栏/托盘区提供后台常驻入口，支持一键转档、五大输出格式切换、
 *           排版主题切换、隐私脱敏与剪贴板守卫开关、最近记录重复制与主窗口呼出。
 */

const fs = require('fs');
const path = require('path');
const { Tray, Menu, nativeImage, shell } = require('electron');
const {
  APP_NAME,
  APP_SHORT_NAME,
  THEME_PRESETS,
  SHORTCUT_PRESETS,
  getPasteKeyLabel
} = require('./config');
const { formatBytes } = require('./converter');
const { copyFileToClipboard } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

const FORMAT_MENU_ITEMS = [
  { value: 'pdf', label: 'PDF 文档（矢量排版、表格与公式）' },
  { value: 'docx', label: 'Word (.docx)（原生可编辑文档）' },
  { value: 'png', label: '长图 PNG（高清无损长图，适合分享）' },
  { value: 'html', label: 'HTML 离线页（单文件流式阅读）' },
  { value: 'md', label: 'Markdown (.md)（富文本反向清洗）' },
  { value: 'txt', label: 'TXT 纯文本（体积最小，防乱码）' }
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
    const themeMenuItems = THEME_PRESETS.map((t) => ({ value: t.id, label: `${t.name}` }));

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
        label: 'PDF 页面版式',
        submenu: buildRadioSubmenu(PDF_STYLE_MENU_ITEMS, settings.pdfStyle, (pdfStyle) => applySetting({ pdfStyle }))
      },
      {
        label: '文档视觉主题',
        submenu: buildRadioSubmenu(themeMenuItems, settings.theme, (theme) => applySetting({ theme }))
      },
      { type: 'separator' },
      {
        label: '开启隐私敏感信息脱敏',
        type: 'checkbox',
        checked: Boolean(settings.redactEnabled),
        click: (menuItem) => applySetting({ redactEnabled: menuItem.checked })
      },
      {
        label: '开启剪贴板长文智能守卫',
        type: 'checkbox',
        checked: Boolean(settings.clipboardGuardEnabled),
        click: (menuItem) => applySetting({ clipboardGuardEnabled: menuItem.checked })
      },
      {
        label: '按快捷键后自动粘贴',
        type: 'checkbox',
        checked: Boolean(settings.autoPaste),
        click: (menuItem) => applySetting({ autoPaste: menuItem.checked })
      },
      { type: 'separator' },
      { label: '最近转换记录', submenu: buildRecentSubmenu(recentItems, converter, onToast) },
      { label: '打开秒贴工作台...', click: () => onShowWindow() },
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
