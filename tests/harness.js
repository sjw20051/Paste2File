const fs = require('fs');
const os = require('os');
const path = require('path');

function createHarness() {
  const suites = [];

  function suite(name, registerFn) {
    const cases = [];
    registerFn((title, fn) => cases.push({ title, fn }));
    suites.push({ name, cases });
  }

  async function runAll() {
    let passed = 0;
    for (const group of suites) {
      console.log(`\n[${group.name}]`);
      for (const item of group.cases) {
        await item.fn();
        passed++;
        console.log(`  ✓ ${item.title}`);
      }
    }
    console.log(`\n${passed} tests passed.`);
  }

  return { suite, runAll };
}

async function withTempDir(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = {
  createHarness,
  withTempDir
};
