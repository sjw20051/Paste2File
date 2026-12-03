const WINDOWS_RESERVED = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

const MAX_FILE_TITLE_LEN = 22;
const MAX_DISPLAY_TITLE_LEN = 80;
const CHAT_HEADER_LINE_RE = /^.{1,20}\s+(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+)?\d{1,2}:\d{2}(?::\d{2})?$/;

const pad2 = (n) => String(n).padStart(2, '0');

function formatDateTime(date = new Date()) {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  return {
    full: `${y}-${m}-${d} ${hh}:${mm}`,
    stamp: `${m}${d}_${hh}${mm}`,
    dateCompact: `${y}${m}${d}`
  };
}

function escapeHtml(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripMarkdownMarkers(raw) {
  return String(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^[#>*\-•·|\s]+/, '')
    .replace(/^\d+[.)、]\s*/, '')
    .replace(/^`+|`+$/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1');
}

function stripSpeakerPrefix(str) {
  const m = str.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
  return m && m[2].trim().length >= 3 ? m[2].trim() : str;
}

function sanitizeTitleForFilename(rawLine) {
  if (!rawLine) return '';

  let cleaned = stripMarkdownMarkers(rawLine)
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  cleaned = stripSpeakerPrefix(cleaned)
    .replace(/[。，,、；;！!？?.…\s]+$/g, '')
    .replace(/^\.+/, '')
    .trim();

  if (cleaned.length > MAX_FILE_TITLE_LEN) {
    cleaned = cleaned
      .slice(0, MAX_FILE_TITLE_LEN)
      .trim()
      .replace(/[。，,、；;！!？?.…\s]+$/g, '');
  }

  if (!cleaned || WINDOWS_RESERVED.has(cleaned.toUpperCase())) return '';
  return cleaned;
}

function sanitizeDisplayTitle(rawLine) {
  if (!rawLine) return '';
  const explicitHeading = /^\s*#{1,4}\s+/.test(String(rawLine));
  let cleaned = stripSpeakerPrefix(
    stripMarkdownMarkers(rawLine)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );

  // Plain paragraphs without `#` shouldn't pull a multi-sentence block into the document title
  if (!explicitHeading && cleaned.length > 34) {
    const firstSentence = cleaned.match(/^(.{6,48}?)[。！？!?](?:\s|$|.)/);
    if (firstSentence && firstSentence[1]) {
      cleaned = firstSentence[1].trim();
    }
  }

  cleaned = cleaned.replace(/[。，,、；;！!？?.…\s]+$/g, '').trim();
  if (cleaned.length > MAX_DISPLAY_TITLE_LEN) {
    cleaned = `${cleaned.slice(0, MAX_DISPLAY_TITLE_LEN).trim()}…`;
  }
  return cleaned;
}

function pickFirstCandidateLine(text, sanitizer, fallback) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (/^[-_=*`~|:\s]{3,}$/.test(trimmed)) continue;
    if (CHAT_HEADER_LINE_RE.test(trimmed)) continue;
    const candidate = sanitizer(trimmed);
    if (candidate.length >= 2) return candidate;
  }
  return fallback;
}

function extractTitle(text, fallback = '长文文档') {
  return pickFirstCandidateLine(text, sanitizeTitleForFilename, fallback);
}

function extractDisplayTitle(text, fallback = '长文文档') {
  return pickFirstCandidateLine(text, sanitizeDisplayTitle, fallback);
}

// Drop leading `# Heading` if it already matches the rendered document header title
function stripLeadingMatchingHeading(markdownText, displayTitle) {
  const normalized = String(markdownText || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const firstIdx = lines.findIndex((ln) => ln.trim().length > 0);
  if (firstIdx === -1) return normalized;

  const h1 = lines[firstIdx].trim().match(/^#\s+(.+)$/);
  if (!h1) return normalized;

  const a = sanitizeDisplayTitle(h1[1]);
  const b = sanitizeDisplayTitle(displayTitle);
  if (a && b && (a === b || a.startsWith(b) || b.startsWith(a))) {
    const rest = lines.slice(firstIdx + 1);
    while (rest.length > 0 && !rest[0].trim()) rest.shift();
    return rest.join('\n');
  }
  return normalized;
}

function buildSmartFilename(text, ext, now = new Date(), fallback = '长文文档') {
  const cleanExt = String(ext || 'pdf').replace(/^\./, '').toLowerCase();
  const title = extractTitle(text, fallback);
  const { stamp } = formatDateTime(now);
  return { title, fileName: `${title}_${stamp}.${cleanExt}` };
}

function sanitizePrefix(prefix) {
  const cleaned = String(prefix || '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '')
    .replace(/\s+/g, '_')
    .trim()
    .slice(0, 12);
  if (!cleaned || WINDOWS_RESERVED.has(cleaned.toUpperCase())) return '秒贴';
  return cleaned;
}

function sanitizeCustomFilename(rawName) {
  if (!rawName) return '';
  const cleaned = String(rawName)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\.(pdf|docx|png|html?|md|markdown|txt)$/i, '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '')
    .trim()
    .slice(0, 60);

  if (!cleaned || WINDOWS_RESERVED.has(cleaned.toUpperCase())) return '';
  return cleaned;
}

function buildConfiguredFilename(text, ext, options = {}, now = new Date(), fallback = '长文文档') {
  const cleanExt = String(ext || 'pdf').replace(/^\./, '').toLowerCase();
  const custom = sanitizeCustomFilename(options.customFileName);
  if (custom) {
    return { title: custom, fileName: `${custom}.${cleanExt}` };
  }

  const title = extractTitle(text, fallback);
  const { stamp, dateCompact } = formatDateTime(now);
  const pattern = options.filenamePattern || 'title_time';

  if (pattern === 'date_title') {
    return { title, fileName: `${dateCompact}_${title}.${cleanExt}` };
  }
  if (pattern === 'prefix_title') {
    return { title, fileName: `${sanitizePrefix(options.filenamePrefix)}_${title}_${stamp}.${cleanExt}` };
  }
  return { title, fileName: `${title}_${stamp}.${cleanExt}` };
}

function formatTxtContent(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n');
  // Prepend UTF-8 BOM + CRLF so legacy Windows Notepad doesn't misread CJK as GBK
  return `\uFEFF${normalized.replace(/\n/g, '\r\n')}`;
}

module.exports = {
  formatDateTime,
  escapeHtml,
  sanitizeTitleForFilename,
  sanitizeDisplayTitle,
  sanitizeCustomFilename,
  sanitizePrefix,
  extractTitle,
  extractDisplayTitle,
  stripLeadingMatchingHeading,
  buildSmartFilename,
  buildConfiguredFilename,
  formatTxtContent
};
