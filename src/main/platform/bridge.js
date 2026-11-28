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
  try {
    const electron = require('electron');
    if (electron && electron.app && electron.app.isPackaged) {
      return path.join(process.resourcesPath, 'native');
    }
  } catch {
    // 独立 Node 环境下（如单元测试）直接读取源码目录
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

async function checkMacAccessibility() {
  if (process.platform !== 'darwin') return true;
  try {
    const res = await invokeMacHelper(['check-accessibility']);
    if (res) return Boolean(res.accessibility);
  } catch {
    // 退回 Electron API 查询
  }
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
  if (process.platform === 'darwin') {
    const res = await invokeMacHelper(['copy-file', filePath]);
    return res || copyFileViaJxa(filePath);
  }
  if (process.platform === 'win32') {
    return invokeWinBridge('copy-file', filePath);
  }
  return { ok: false, copied: false, pasted: false, reason: 'UNSUPPORTED_PLATFORM' };
}

async function copyFileAndPaste(filePath, { autoPaste = true } = {}) {
  if (!autoPaste) {
    return copyFileToClipboard(filePath);
  }
  if (process.platform === 'darwin') {
    const res = await invokeMacHelper(['copy-and-paste', filePath]);
    return res || copyFileViaJxa(filePath);
  }
  if (process.platform === 'win32') {
    return invokeWinBridge('copy-and-paste', filePath);
  }
  return { ok: false, copied: false, pasted: false, reason: 'UNSUPPORTED_PLATFORM' };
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
