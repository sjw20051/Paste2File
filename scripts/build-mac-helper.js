const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const swiftSource = path.join(rootDir, 'native', 'mac-helper.swift');
const binDir = path.join(rootDir, 'native', 'bin');
const outputBin = path.join(binDir, 'mac-helper');

if (process.platform !== 'darwin') {
  console.log('Non-macOS platform detected; skipping mac-helper compilation.');
  process.exit(0);
}

fs.mkdirSync(binDir, { recursive: true });

const x86Bin = path.join(binDir, 'mac-helper-x86_64');
const armBin = path.join(binDir, 'mac-helper-arm64');

function tryCompileTarget(target, outPath) {
  execFileSync(
    'swiftc',
    ['-O', '-target', target, swiftSource, '-o', outPath],
    { stdio: 'pipe' }
  );
}

let builtUniversal = false;
try {
  tryCompileTarget('x86_64-apple-macosx12.0', x86Bin);
  tryCompileTarget('arm64-apple-macosx12.0', armBin);
  execFileSync('lipo', ['-create', x86Bin, armBin, '-output', outputBin], { stdio: 'pipe' });
  fs.unlinkSync(x86Bin);
  fs.unlinkSync(armBin);
  builtUniversal = true;
  console.log('Built universal mac-helper (x86_64 + arm64):', outputBin);
} catch (universalErr) {
  if (fs.existsSync(x86Bin)) fs.unlinkSync(x86Bin);
  if (fs.existsSync(armBin)) fs.unlinkSync(armBin);
  console.log('Universal compile unavailable, compiling for host architecture...');
  execFileSync('swiftc', ['-O', swiftSource, '-o', outputBin], { stdio: 'inherit' });
  console.log('Built host mac-helper:', outputBin);
}

fs.chmodSync(outputBin, 0o755);
if (builtUniversal) {
  const fileInfo = execFileSync('file', [outputBin], { encoding: 'utf8' }).trim();
  console.log(fileInfo);
}
