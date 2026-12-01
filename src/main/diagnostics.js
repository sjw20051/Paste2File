/**
 * 模块名称：系统运行环境检测与健康诊断模块
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：采集软件版本、操作系统、运行时版本、原生剪贴板桥接可用性、快捷键状态、
 *           剪贴板长文守卫状态、辅助功能授权及本地输出目录空间占用，提供实时体检报告。
 */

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
  const map = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
  return `${map[process.platform] || process.platform} (${os.release()})`;
}

function inspectNativeBridge() {
  if (process.platform === 'darwin') {
    const binPath = getMacHelperPath();
    const ready = fs.existsSync(binPath);
    return {
      ready,
      engine: 'Swift 原生剪贴板助手 (mac-helper)',
      detail: ready ? '已就绪（原生写入文件对象并支持自动粘贴）' : '未编译，当前将回退至系统 JXA 脚本模式'
    };
  }
  if (process.platform === 'win32') {
    const psPath = getWinScriptPath();
    const ready = fs.existsSync(psPath);
    return {
      ready,
      engine: 'PowerShell STA 剪贴板桥接组件',
      detail: ready ? '已就绪（支持文件拖放列表写入与 SendInput 粘贴）' : '脚本文件缺失'
    };
  }
  return {
    ready: false,
    engine: '通用桌面环境',
    detail: '当前系统仅支持本地文件生成'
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
      detail: shortcutError || `已注册全局热键 ${shortcutLabel}`
    },
    {
      id: 'bridge',
      label: '跨平台原生剪贴板桥接',
      ok: nativeBridge.ready,
      detail: `${nativeBridge.engine} · ${nativeBridge.detail}`
    },
    {
      id: 'accessibility',
      label: '自动粘贴系统权限',
      ok: Boolean(accessibilityTrusted),
      detail: accessibilityTrusted ? '已授权，转档后可自动发送粘贴指令' : '未授权，当前为“生成并写入剪贴板后手动粘贴”模式'
    },
    {
      id: 'guard',
      label: '剪贴板长文智能守卫',
      ok: true,
      detail: clipboardGuardEnabled ? '已开启（后台低开销感知新增超长文本与表格）' : '未开启（可在系统设置中随时按需启用）'
    },
    {
      id: 'storage',
      label: '本地输出存储目录',
      ok: outputWritable,
      detail: outputWritable ? `目录正常（现存 ${disk.fileCount} 个文件）` : '目录尚未初始化'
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
      '六大格式纯原生零依赖导出：PDF / Word (.docx) / 高清长图 PNG / 离线 HTML / Markdown / TXT',
      '隐私与敏感信息一键脱敏（手机号、身份证、邮箱、银行卡、密钥与自定义词典）',
      '增强排版解析：多轮对话卡片、待办清单、高亮、脚注与离线数学/化学公式块',
      '精细页面控制（横竖向 A4、三档页边距、原生页码、跨页重复表头、八套实体出版级主题与水印）',
      '自动草稿防丢、自定义文件名、可拖拽分栏预览、历史一键回填及多文件批量合订本引擎'
    ],
    checkedAt: new Date().toISOString()
  };
}

module.exports = {
  collectDiagnostics,
  inspectNativeBridge
};
