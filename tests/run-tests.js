const { createHarness } = require('./harness');
const registerParserTests = require('./parser.test');
const registerSecurityTests = require('./security.test');
const registerExportTests = require('./export.test');
const registerStoreAndSystemTests = require('./store.test');
const registerMiniProgramTests = require('./miniprogram.test');

const harness = createHarness();

harness.suite('解析与结构统计', registerParserTests);
harness.suite('安全边界与脱敏', registerSecurityTests);
harness.suite('导出与双向读写', registerExportTests);
harness.suite('存储与平台桥接', registerStoreAndSystemTests);
harness.suite('微信小程序离线内核', registerMiniProgramTests);

harness.runAll().catch((err) => {
  console.error('\n测试失败:', err);
  process.exit(1);
});
