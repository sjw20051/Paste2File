/**
 * 模块名称：剪贴板长文智能守卫服务
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：在用户自愿开启后，以低开销轮询方式感知剪贴板新增的长文本或网页富文本表格，
 *           通过内容指纹自动去重并规避软件自身写入，向用户推送非打扰式轻量转档提示。
 */

const crypto = require('crypto');

const DEFAULT_POLL_INTERVAL_MS = 1800;

function computeDigest(text, html) {
  return crypto
    .createHash('sha256')
    .update(String(text || ''))
    .update('\u0000')
    .update(String(html || '').slice(0, 4096))
    .digest('hex');
}

function createClipboardWatcher({
  readClipboard,
  getSettings,
  getShortcutLabel,
  onLongTextDetected
}) {
  let timer = null;
  let lastDigest = '';
  let pausedUntil = 0;

  function seedCurrentDigest() {
    try {
      const snap = readClipboard();
      lastDigest = computeDigest(snap.text, snap.html);
    } catch {
      lastDigest = '';
    }
  }

  function suppressNext(ms = 3200) {
    pausedUntil = Date.now() + ms;
    seedCurrentDigest();
  }

  function tick() {
    const settings = getSettings();
    if (!settings.clipboardGuardEnabled) return;
    if (Date.now() < pausedUntil) return;

    let snap;
    try {
      snap = readClipboard();
    } catch {
      return;
    }

    const digest = computeDigest(snap.text, snap.html);
    if (!digest || digest === lastDigest) return;
    lastDigest = digest;

    const charCount = String(snap.text || '').replace(/\s/g, '').length;
    const hasRichTable = /<table[\s>]/i.test(String(snap.html || ''));
    const threshold = Number(settings.clipboardGuardMinChars) || 400;

    if (charCount >= threshold || (hasRichTable && charCount >= 40)) {
      const shortcutLabel = getShortcutLabel(settings.shortcut);
      const kind = hasRichTable ? '富文本表格' : `约 ${charCount.toLocaleString('zh-CN')} 字长文`;
      onLongTextDetected({
        charCount,
        hasRichTable,
        kind,
        shortcutLabel,
        message: `检测到剪贴板新增${kind}，按 ${shortcutLabel} 可一键秒贴转档。`
      });
    }
  }

  function start() {
    if (timer) return;
    seedCurrentDigest();
    timer = setInterval(tick, DEFAULT_POLL_INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
  }

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  function syncWithSettings() {
    if (getSettings().clipboardGuardEnabled) {
      start();
    } else {
      stop();
    }
  }

  return {
    start,
    stop,
    syncWithSettings,
    suppressNext,
    tick
  };
}

module.exports = {
  createClipboardWatcher,
  computeDigest
};
