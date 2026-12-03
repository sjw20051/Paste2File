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

function parseTrailingJson(output, fallback) {
  const lines = String(output || '').trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.startsWith('{')) continue;
    try {
      return JSON.parse(line);
    } catch {}
  }
  return fallback;
}

async function invokeMacHelper(args) {
  const binPath = getMacHelperPath();
  if (!fs.existsSync(binPath)) return null;
  const { stdout } = await execFileAsync(binPath, args);
  return parseTrailingJson(stdout, { ok: false, copied: false, pasted: false, accessibility: false });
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
  return parseTrailingJson(stdout, { ok: false, copied: false, pasted: false, accessibility: false });
}

async function invokeWinBridge(action, filePath) {
  // Pass file paths as UTF-8 Base64 so CJK characters and spaces survive Windows console codepages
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
    getWinScriptPath(),
    '-Action',
    action,
    '-FilePathBase64',
    encodedPath
  ];
  const { stdout } = await execFileAsync('powershell.exe', args);
  return parseTrailingJson(stdout, { ok: false, copied: false, pasted: false, reason: 'PARSE_ERROR' });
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
    console.warn('[bridge] mac-helper accessibility check failed, falling back to Electron:', err.message);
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

function copyFileToClipboard(filePath) {
  return runFileBridge('copy-file', filePath);
}

function copyFileAndPaste(filePath, { autoPaste = true } = {}) {
  return runFileBridge(autoPaste ? 'copy-and-paste' : 'copy-file', filePath);
}

async function inspectMacPasteboard() {
  if (process.platform !== 'darwin') return null;
  const binPath = getMacHelperPath();
  if (!fs.existsSync(binPath)) return null;
  const { stdout } = await execFileAsync(binPath, ['inspect-pasteboard']);
  return parseTrailingJson(stdout, null);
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
