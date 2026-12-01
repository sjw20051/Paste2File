/**
 * 模块名称：智能文档标题提取、命名规则生成与防乱码编码工具
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：自动从正文首行提炼核心标题、规避 Windows 系统保留文件名与非法路径字符，
 *           支持多种命名模板及 UTF-8 BOM + CRLF 文本格式化。
 */

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

const MAX_TITLE_LENGTH = 22;
const MAX_DISPLAY_TITLE_LENGTH = 80;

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
    stamp: `${month}${day}_${hour}${minute}`,
    dateCompact: `${year}${month}${day}`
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

function sanitizeDisplayTitle(rawLine) {
  if (!rawLine) return '';
  const isExplicitHeading = /^\s*#{1,4}\s+/.test(String(rawLine));
  let cleaned = String(rawLine)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^[#>*\-•·|\s]+/, '')
    .replace(/^\d+[.)、]\s*/, '')
    .replace(/^`+|`+$/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const prefixMatch = cleaned.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
  if (prefixMatch && prefixMatch[2].trim().length >= 3) {
    cleaned = prefixMatch[2].trim();
  }

  // 非显式 # 标题的普通长段落，优先在首个完整句末截断，避免把整段正文拖进大标题
  if (!isExplicitHeading && cleaned.length > 34) {
    const sentMatch = cleaned.match(/^(.{6,48}?)[。！？!?](?:\s|$|.)/);
    if (sentMatch && sentMatch[1]) {
      cleaned = sentMatch[1].trim();
    }
  }

  cleaned = cleaned.replace(/[。，,、；;！!？?.…\s]+$/g, '').trim();
  if (cleaned.length > MAX_DISPLAY_TITLE_LENGTH) {
    cleaned = `${cleaned.slice(0, MAX_DISPLAY_TITLE_LENGTH).trim()}…`;
  }
  return cleaned;
}

function extractDisplayTitle(text, fallback = '长文文档') {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-_=*`~|:\s]{3,}$/.test(trimmed)) continue;
    if (/^.{1,20}\s+(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+)?\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) {
      continue;
    }
    const candidate = sanitizeDisplayTitle(trimmed);
    if (candidate.length >= 2) return candidate;
  }
  return fallback;
}

/**
 * 若正文首个非空行是与版头主标题重合的 Markdown 一级标题（# ...），则自动剥离避免双标题堆叠
 */
function stripLeadingMatchingHeading(markdownText, displayTitle) {
  const normalized = String(markdownText || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const firstIdx = lines.findIndex((ln) => ln.trim().length > 0);
  if (firstIdx === -1) return normalized;

  const firstTrimmed = lines[firstIdx].trim();
  const h1Match = firstTrimmed.match(/^#\s+(.+)$/);
  if (!h1Match) return normalized;

  const headingClean = sanitizeDisplayTitle(h1Match[1]);
  const titleClean = sanitizeDisplayTitle(displayTitle);
  if (
    headingClean &&
    titleClean &&
    (headingClean === titleClean || headingClean.startsWith(titleClean) || titleClean.startsWith(headingClean))
  ) {
    const rest = lines.slice(firstIdx + 1);
    while (rest.length > 0 && !rest[0].trim()) rest.shift();
    return rest.join('\n');
  }
  return normalized;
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

function sanitizePrefix(prefix) {
  const cleaned = String(prefix || '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '')
    .replace(/\s+/g, '_')
    .trim()
    .slice(0, 12);
  if (!cleaned || WINDOWS_RESERVED_NAMES.has(cleaned.toUpperCase())) {
    return '秒贴';
  }
  return cleaned;
}

function sanitizeCustomFilename(rawName) {
  if (!rawName) return '';
  let cleaned = String(rawName)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\.(pdf|docx|png|html?|md|markdown|txt)$/i, '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '')
    .trim()
    .slice(0, 60);

  if (!cleaned || WINDOWS_RESERVED_NAMES.has(cleaned.toUpperCase())) {
    return '';
  }
  return cleaned;
}

/**
 * 按用户配置的命名模板生成最终文件名，兼容自定义临时文件名与三种自动命名策略：
 * - customFileName: 若用户临时指定，则直接采用清洗后的自定义名称
 * - title_time:     智能标题_月日_时分.ext
 * - date_title:     年月日_智能标题.ext
 * - prefix_title:   自定义前缀_智能标题_月日_时分.ext
 */
function buildConfiguredFilename(text, ext, options = {}, now = new Date(), fallback = '长文文档') {
  const normalizedExt = String(ext || 'pdf').replace(/^\./, '').toLowerCase();
  const customClean = sanitizeCustomFilename(options.customFileName);
  if (customClean) {
    return { title: customClean, fileName: `${customClean}.${normalizedExt}` };
  }

  const title = extractTitle(text, fallback);
  const { stamp, dateCompact } = formatDateTime(now);
  const pattern = options.filenamePattern || 'title_time';

  if (pattern === 'date_title') {
    return { title, fileName: `${dateCompact}_${title}.${normalizedExt}` };
  }
  if (pattern === 'prefix_title') {
    const prefix = sanitizePrefix(options.filenamePrefix);
    return { title, fileName: `${prefix}_${title}_${stamp}.${normalizedExt}` };
  }
  return { title, fileName: `${title}_${stamp}.${normalizedExt}` };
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
