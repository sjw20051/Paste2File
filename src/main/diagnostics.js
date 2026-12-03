const fs = require('fs');
const os = require('os');
const {
  APP_NAME,
  APP_SHORT_NAME,
  APP_VERSION,
  APP_DISPLAY_TITLE,
  APP_DEVELOPER_MODE
} = require('./config');
const { getMacHelperPath, getWinScriptPath } = require('./platform/bridge');
const { measureOutputDir } = require('./store');

function formatOsLabel() {
  const names = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
  return `${names[process.platform] || process.platform} (${os.release()})`;
}

function inspectNativeBridge() {
  if (process.platform === 'darwin') {
    const ready = fs.existsSync(getMacHelperPath());
    return {
      ready,
      engine: 'mac-helper (Swift)',
      detail: ready ? '已就绪（支持写入文件对象与模拟粘贴）' : '未找到可执行文件，已回退至系统 JXA 模式'
    };
  }
  if (process.platform === 'win32') {
    const ready = fs.existsSync(getWinScriptPath());
    return {
      ready,
      engine: 'clipboard-paste.ps1 (PowerShell STA)',
      detail: ready ? '已就绪（支持写入文件列表与 SendInput 粘贴）' : '桥接脚本缺失'
    };
  }
  return {
    ready: false,
    engine: '通用桌面环境',
    detail: '当前平台仅支持导出文件到本地目录'
  };
}

function collectDiagnostics({
  outputDir,
  registeredShortcut,
  shortcutLabel,
  shortcutError,
  accessibilityTrusted,
  clipboardGuardEnabled = false,
  stats
}) {
  const disk = measureOutputDir(outputDir);
  const nativeBridge = inspectNativeBridge();
  const outputWritable = fs.existsSync(outputDir);

  const checks = [
    {
      id: 'shortcut',
      label: '全局快捷键监听',
      ok: Boolean(registeredShortcut) && !shortcutError,
      detail: shortcutError || `已绑定 ${shortcutLabel}`
    },
    {
      id: 'bridge',
      label: '系统剪贴板桥接',
      ok: nativeBridge.ready,
      detail: `${nativeBridge.engine} · ${nativeBridge.detail}`
    },
    {
      id: 'accessibility',
      label: '自动粘贴权限',
      ok: Boolean(accessibilityTrusted),
      detail: accessibilityTrusted ? '已授权' : '未授权（当前仅写入剪贴板，需手动粘贴）'
    },
    {
      id: 'guard',
      label: '剪贴板长文提醒',
      ok: true,
      detail: clipboardGuardEnabled ? '已开启' : '未开启'
    },
    {
      id: 'storage',
      label: '本地输出目录',
      ok: outputWritable,
      detail: outputWritable ? `正常（现存 ${disk.fileCount} 个文件）` : '目录不存在'
    }
  ];

  return {
    identity: {
      appName: APP_NAME,
      shortName: APP_SHORT_NAME,
      version: APP_VERSION,
      displayTitle: APP_DISPLAY_TITLE,
      developerMode: APP_DEVELOPER_MODE
    },
    environment: {
      osLabel: formatOsLabel(),
      arch: process.arch,
      nodeVersion: process.versions.node || '-',
      electronVersion: process.versions.electron || '独立测试环境',
      chromeVersion: process.versions.chrome || '-'
    },
    outputDir,
    disk,
    stats,
    checks,
    capabilities: [
      '离线导出：PDF / Word (.docx) / 长图 PNG / HTML / Markdown / TXT',
      '本地脱敏：手机号、身份证号、邮箱、银行卡号（Luhn 校验）、密钥与自定义词表',
      '内容解析：多轮对话分段、待办列表、脚注、表格与离线数学/化学公式',
      '版式配置：横竖向 A4、页边距、页码、跨页表头、8 套纸张主题与平铺水印',
      '工作流：自动草稿保存、成稿直接修改、历史覆盖更新与多文件合并导出'
    ],
    checkedAt: new Date().toISOString()
  };
}

module.exports = {
  collectDiagnostics,
  inspectNativeBridge
};
