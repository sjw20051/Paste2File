const fs = require('fs');
const path = require('path');
const { Tray, Menu, nativeImage, shell } = require('electron');
const { APP_NAME, SHORTCUT_PRESETS } = require('./config');
const { formatBytes } = require('./converter');
const { copyFileToClipboard } = require('./platform/bridge');

const isMac = process.platform === 'darwin';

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

class TrayController {
  constructor({ store, converter, onShowWindow, onQuit, onStateChange, onToast }) {
    this.store = store;
    this.converter = converter;
    this.onShowWindow = onShowWindow;
    this.onQuit = onQuit;
    this.onStateChange = onStateChange;
    this.onToast = onToast;
    this.tray = null;
  }

  init() {
    const icon = loadTrayIcon();
    this.tray = new Tray(icon);
    if (isMac && icon.isEmpty()) {
      this.tray.setTitle('转档');
    }
    this.refresh();

    if (!isMac) {
      this.tray.on('double-click', () => this.onShowWindow());
    }
  }

  refresh() {
    if (!this.tray) return;
    const settings = this.store.getSettings();
    const shortcutLabel = resolveShortcutLabel(settings.shortcut);
    const recentItems = this.store.getHistory().slice(0, 5);
    const pasteKey = isMac ? 'Command + V' : 'Ctrl + V';

    const recentSubmenu = recentItems.length > 0
      ? recentItems.map((item) => ({
          label: `${item.format.toUpperCase()} · ${item.fileName} (${formatBytes(item.sizeBytes)})`,
          enabled: item.exists,
          click: async () => {
            const res = await copyFileToClipboard(item.filePath);
            if (res.copied) {
              this.converter.notify('已重新复制文件', `${item.fileName}，按 ${pasteKey} 粘贴发送`);
              this.onToast('success', `已重新复制 ${item.fileName} 到剪贴板`);
            }
          }
        }))
      : [{ label: '暂无转换记录', enabled: false }];

    const menu = Menu.buildFromTemplate([
      {
        label: `立即转换剪贴板内容 (${shortcutLabel})`,
        click: () => this.converter.convertClipboard({ fromHotkey: false, autoPaste: false })
      },
      { type: 'separator' },
      {
        label: '输出文件格式',
        submenu: [
          {
            label: 'PDF 文档（保留表格与图片排版）',
            type: 'radio',
            checked: settings.format === 'pdf',
            click: async () => {
              this.store.updateSettings({ format: 'pdf' });
              await this.onStateChange();
            }
          },
          {
            label: 'TXT 纯文本（体积最小，方便复制）',
            type: 'radio',
            checked: settings.format === 'txt',
            click: async () => {
              this.store.updateSettings({ format: 'txt' });
              await this.onStateChange();
            }
          }
        ]
      },
      {
        label: 'PDF 排版样式',
        submenu: [
          {
            label: '移动阅读版（大字号，适合手机端查看）',
            type: 'radio',
            checked: settings.pdfStyle === 'mobile',
            click: async () => {
              this.store.updateSettings({ pdfStyle: 'mobile' });
              await this.onStateChange();
            }
          },
          {
            label: '标准 A4 版（适合宽表格与打印）',
            type: 'radio',
            checked: settings.pdfStyle === 'a4',
            click: async () => {
              this.store.updateSettings({ pdfStyle: 'a4' });
              await this.onStateChange();
            }
          }
        ]
      },
      {
        label: '智能保留富文本表格与图片',
        type: 'checkbox',
        checked: settings.preserveRichFormat,
        click: async (menuItem) => {
          this.store.updateSettings({ preserveRichFormat: menuItem.checked });
          await this.onStateChange();
        }
      },
      {
        label: '按快捷键后自动粘贴到当前窗口',
        type: 'checkbox',
        checked: settings.autoPaste,
        click: async (menuItem) => {
          this.store.updateSettings({ autoPaste: menuItem.checked });
          await this.onStateChange();
        }
      },
      { type: 'separator' },
      {
        label: '最近转换记录',
        submenu: recentSubmenu
      },
      {
        label: '打开主界面与设置...',
        click: () => this.onShowWindow()
      },
      {
        label: '打开文件保存目录',
        click: () => shell.openPath(this.store.outputDir)
      },
      { type: 'separator' },
      {
        label: `退出${APP_NAME}`,
        click: () => this.onQuit()
      }
    ]);

    this.tray.setContextMenu(menu);
    this.tray.setToolTip(`${APP_NAME}（${shortcutLabel}）`);
  }
}

module.exports = {
  TrayController,
  resolveShortcutLabel
};
