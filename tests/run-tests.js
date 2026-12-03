const { createHarness } = require('./harness');
const registerParserTests = require('./parser.test');
const registerSecurityTests = require('./security.test');
const registerExportTests = require('./export.test');
const registerStoreAndSystemTests = require('./store.test');

const harness = createHarness();

harness.suite('parser & analyzer', registerParserTests);
harness.suite('security & redaction', registerSecurityTests);
harness.suite('export & round-trip', registerExportTests);
harness.suite('store & platform', registerStoreAndSystemTests);

harness.runAll().catch((err) => {
  console.error('\nTest failure:', err);
  process.exit(1);
});
