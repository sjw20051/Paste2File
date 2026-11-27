const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function runExecFile(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 15000, ...options }, (err, stdout, stderr) => {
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

function getNativeBaseDir() {
  try {
    const electron = require('electron');
    if (electron && electron.app && electron.app.isPackaged) {
      return path.join(process.resourcesPath, 'native');
    }
  } catch (_) {
    // Running outside Electron (e.g., Node unit tests)
  }
  return path.resolve(__dirname, '..', '..', 'native');
}

function getMacHelperPath() {
  return path.join(getNativeBaseDir(), 'bin', 'mac-helper');
}

function getWinScriptPath() {
  return path.join(getNativeBaseDir(), 'win', 'clipboard-paste.ps1');
}

function parseJsonLine(text, fallback) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return fallback;
  const lines = trimmed.split(/\r?\n/).reverse();
  for (const line of lines) {
    try {
      return JSON.parse(line);
    } catch (_) {
      // keep scanning
    }
  }
  return fallback;
}

async function runMacHelper(args) {
  const helperPath = getMacHelperPath();
  if (fs.existsSync(helperPath)) {
    const { stdout } = await runExecFile(helperPath, args);
    return parseJsonLine(stdout, { ok: false, copied: false, pasted: false, accessibility: false });
  }
  return null;
}

async function macJxaCopyFile(filePath) {
  const escaped = JSON.stringify(filePath);
  const script = `
    ObjC.import('AppKit');
    const pb = $.NSPasteboard.generalPasteboard;
    pb.clearContents;
    const url = $.NSURL.fileURLWithPath(${escaped});
    const ok = pb.writeObjects($.NSArray.arrayWithObject(url));
    JSON.stringify({ ok: Boolean(ok), copied: Boolean(ok), pasted: false, accessibility: false, reason: 'JXA_FALLBACK' });
  `;
  const { stdout } = await runExecFile('osascript', ['-l', 'JavaScript', '-e', script]);
  return parseJsonLine(stdout, { ok: false, copied: false, pasted: false, accessibility: false });
}

async function checkMacAccessibility() {
  if (process.platform !== 'darwin') return true;
  try {
    const res = await runMacHelper(['check-accessibility']);
    if (res) return Boolean(res.accessibility);
  } catch (_) {
    // Fall back to Electron API
  }
  try {
    const { systemPreferences } = require('electron');
    return systemPreferences.isTrustedAccessibilityClient(false);
  } catch (_) {
    return false;
  }
}

async function requestMacAccessibility() {
  if (process.platform !== 'darwin') return true;
  try {
    const res = await runMacHelper(['prompt-accessibility']);
    if (res) return Boolean(res.accessibility);
  } catch (_) {
    // Fall back to Electron API
  }
  try {
    const { systemPreferences } = require('electron');
    return systemPreferences.isTrustedAccessibilityClient(true);
  } catch (_) {
    return false;
  }
}

async function openMacAccessibilitySettings() {
  if (process.platform !== 'darwin') return;
  try {
    const { shell } = require('electron');
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
    );
  } catch (_) {
    await runExecFile('open', [
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
    ]);
  }
}

async function copyFileToClipboard(filePath) {
  if (process.platform === 'darwin') {
    const res = await runMacHelper(['copy-file', filePath]);
    if (res) return res;
    return macJxaCopyFile(filePath);
  }

  if (process.platform === 'win32') {
    const scriptPath = getWinScriptPath();
    const b64 = Buffer.from(filePath, 'utf8').toString('base64');
    const { stdout } = await runExecFile('powershell.exe', [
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
      'copy-file',
      '-FilePathBase64',
      b64
    ]);
    return parseJsonLine(stdout, { ok: false, copied: false, pasted: false, reason: 'PARSE_ERROR' });
  }

  return { ok: false, copied: false, pasted: false, reason: 'UNSUPPORTED_PLATFORM' };
}

async function copyFileAndPaste(filePath, { autoPaste = true } = {}) {
  if (!autoPaste) {
    return copyFileToClipboard(filePath);
  }

  if (process.platform === 'darwin') {
    const res = await runMacHelper(['copy-and-paste', filePath]);
    if (res) return res;
    return macJxaCopyFile(filePath);
  }

  if (process.platform === 'win32') {
    const scriptPath = getWinScriptPath();
    const b64 = Buffer.from(filePath, 'utf8').toString('base64');
    const { stdout } = await runExecFile('powershell.exe', [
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
      'copy-and-paste',
      '-FilePathBase64',
      b64
    ]);
    return parseJsonLine(stdout, { ok: false, copied: false, pasted: false, reason: 'PARSE_ERROR' });
  }

  return { ok: false, copied: false, pasted: false, reason: 'UNSUPPORTED_PLATFORM' };
}

async function inspectMacPasteboard() {
  if (process.platform !== 'darwin') return null;
  const helperPath = getMacHelperPath();
  if (!fs.existsSync(helperPath)) return null;
  const { stdout } = await runExecFile(helperPath, ['inspect-pasteboard']);
  return parseJsonLine(stdout, null);
}

module.exports = {
  getMacHelperPath,
  getWinScriptPath,
  checkMacAccessibility,
  requestMacAccessibility,
  openMacAccessibilitySettings,
  copyFileToClipboard,
  copyFileAndPaste,
  inspectMacPasteboard
};
