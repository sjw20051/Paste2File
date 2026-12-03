const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'packages', 'core');
const destDir = path.join(rootDir, 'miniprogram', 'core');

fs.mkdirSync(destDir, { recursive: true });

const files = fs.readdirSync(srcDir).filter((name) => name.endsWith('.js')).sort();
for (const name of files) {
  fs.copyFileSync(path.join(srcDir, name), path.join(destDir, name));
}

// 清理目标目录中已移除的旧文件
for (const existing of fs.readdirSync(destDir)) {
  if (existing.endsWith('.js') && !files.includes(existing)) {
    fs.unlinkSync(path.join(destDir, existing));
  }
}

console.log(`Synced ${files.length} shared core modules to miniprogram/core/`);
