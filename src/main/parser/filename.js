const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

const MAX_TITLE_LENGTH = 22;

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatDateTime(date = new Date()) {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hour = pad2(date.getHours());
  const minute = pad2(date.getMinutes());
  return {
    full: `${year}-${month}-${day} ${hour}:${minute}`,
    stamp: `${month}${day}_${hour}${minute}`
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeTitleForFilename(rawLine) {
  if (!rawLine) return '';

  let cleaned = String(rawLine)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^[#>*\-•·|\s]+/, '')
    .replace(/^\d+[.)、]\s*/, '')
    .replace(/^`+|`+$/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 首行带发言人前缀时保留实际正文作为标题
  const prefixMatch = cleaned.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
  if (prefixMatch && prefixMatch[2].trim().length >= 3) {
    cleaned = prefixMatch[2].trim();
  }

  cleaned = cleaned.replace(/[。，,、；;！!？?.…\s]+$/g, '').replace(/^\.+/, '').trim();
  if (cleaned.length > MAX_TITLE_LENGTH) {
    cleaned = cleaned
      .slice(0, MAX_TITLE_LENGTH)
      .trim()
      .replace(/[。，,、；;！!？?.…\s]+$/g, '');
  }

  if (!cleaned || WINDOWS_RESERVED_NAMES.has(cleaned.toUpperCase())) {
    return '';
  }
  return cleaned;
}

function extractTitle(text, fallback = '长文文档') {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-_=*`~|:\s]{3,}$/.test(trimmed)) continue;
    if (/^.{1,20}\s+(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+)?\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) {
      continue;
    }
    const candidate = sanitizeTitleForFilename(trimmed);
    if (candidate.length >= 2) return candidate;
  }
  return fallback;
}

function buildSmartFilename(text, ext, now = new Date(), fallback = '长文文档') {
  const normalizedExt = String(ext || 'pdf').replace(/^\./, '').toLowerCase();
  const title = extractTitle(text, fallback);
  const { stamp } = formatDateTime(now);
  return {
    title,
    fileName: `${title}_${stamp}.${normalizedExt}`
  };
}

function formatTxtContent(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n');
  // 写入 UTF-8 BOM 和 CRLF 换行，防止 Windows 记事本或移动端预览误判为 GBK 导致中文乱码
  return `\uFEFF${normalized.replace(/\n/g, '\r\n')}`;
}

module.exports = {
  formatDateTime,
  escapeHtml,
  sanitizeTitleForFilename,
  extractTitle,
  buildSmartFilename,
  formatTxtContent
};
