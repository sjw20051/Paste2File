/**
 * 模块名称：跨平台原生剪贴板文件写入与自动粘贴桥接器
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：统一封装 macOS 原生 Swift 助手/JXA 回退与 Windows PowerShell STA 脚本调用，
 *           实现系统级文件对象写入剪贴板、辅助功能授权检测及模拟粘贴指令发送。
 */

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ACCESSIBILITY_PREFS_URI =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';

function execFileAsync(command, args, timeout = 15000) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function resolveNativeDir() {
  if (process.versions.electron) {
    const { app } = require('electron');
    if (app && app.isPackaged) {
      return path.join(process.resourcesPath, 'native');
    }
  }
  return path.resolve(__dirname, '..', '..', '..', 'native');
}

function getMacHelperPath() {
  return path.join(resolveNativeDir(), 'bin', 'mac-helper');
}

function getWinScriptPath() {
  return path.join(resolveNativeDir(), 'win', 'clipboard-paste.ps1');
}

function extractLastJson(output, fallback) {
  const lines = String(output || '').trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    if (!line.startsWith('{')) continue;
    try {
      return JSON.parse(line);
    } catch {
      continue;
    }
  }
  return fallback;
}

async function invokeMacHelper(args) {
  const binPath = getMacHelperPath();
  if (!fs.existsSync(binPath)) return null;
  const { stdout } = await execFileAsync(binPath, args);
  return extractLastJson(stdout, { ok: false, copied: false, pasted: false, accessibility: false });
}

async function copyFileViaJxa(filePath) {
  const literal = JSON.stringify(filePath);
  const script = [
    "ObjC.import('AppKit');",
    'const pb = $.NSPasteboard.generalPasteboard;',
    'pb.clearContents;',
    `const ok = pb.writeObjects($.NSArray.arrayWithObject($.NSURL.fileURLWithPath(${literal})));`,
    'JSON.stringify({ ok: Boolean(ok), copied: Boolean(ok), pasted: false, accessibility: false, reason: "JXA_FALLBACK" });'
  ].join(' ');

  const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', script]);
  return extractLastJson(stdout, { ok: false, copied: false, pasted: false, accessibility: false });
}

async function invokeWinBridge(action, filePath) {
  const scriptPath = getWinScriptPath();
  // Windows 命令行对中文和空格转义容易受代码页影响，统一通过 UTF-8 Base64 传路径
  const encodedPath = Buffer.from(filePath, 'utf8').toString('base64');
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-STA',
    '-ExecutionPolicy',
    'Bypass',
    '-WindowStyle',
    'Hidden',
    '-File',
    scriptPath,
    '-Action',
    action,
    '-FilePathBase64',
    encodedPath
  ];
  const { stdout } = await execFileAsync('powershell.exe', args);
  return extractLastJson(stdout, { ok: false, copied: false, pasted: false, reason: 'PARSE_ERROR' });
}

async function runFileBridge(action, filePath) {
  if (process.platform === 'darwin') {
    const res = await invokeMacHelper([action, filePath]);
    return res || copyFileViaJxa(filePath);
  }
  if (process.platform === 'win32') {
    return invokeWinBridge(action, filePath);
  }
  return { ok: false, copied: false, pasted: false, reason: 'UNSUPPORTED_PLATFORM' };
}

async function checkMacAccessibility() {
  if (process.platform !== 'darwin') return true;
  try {
    const res = await invokeMacHelper(['check-accessibility']);
    if (res) return Boolean(res.accessibility);
  } catch (err) {
    console.warn('[bridge] mac-helper 权限检测失败，回退至 Electron 接口:', err.message);
  }

  if (!process.versions.electron) return false;
  try {
    const { systemPreferences } = require('electron');
    return systemPreferences.isTrustedAccessibilityClient(false);
  } catch {
    return false;
  }
}

async function openMacAccessibilitySettings() {
  if (process.platform !== 'darwin') return;
  try {
    const { shell } = require('electron');
    await shell.openExternal(ACCESSIBILITY_PREFS_URI);
  } catch {
    await execFileAsync('open', [ACCESSIBILITY_PREFS_URI]);
  }
}

async function copyFileToClipboard(filePath) {
  return runFileBridge('copy-file', filePath);
}

async function copyFileAndPaste(filePath, { autoPaste = true } = {}) {
  return runFileBridge(autoPaste ? 'copy-and-paste' : 'copy-file', filePath);
}

async function inspectMacPasteboard() {
  if (process.platform !== 'darwin') return null;
  const binPath = getMacHelperPath();
  if (!fs.existsSync(binPath)) return null;
  const { stdout } = await execFileAsync(binPath, ['inspect-pasteboard']);
  return extractLastJson(stdout, null);
}

module.exports = {
  getMacHelperPath,
  getWinScriptPath,
  checkMacAccessibility,
  openMacAccessibilitySettings,
  copyFileToClipboard,
  copyFileAndPaste,
  inspectMacPasteboard
};
