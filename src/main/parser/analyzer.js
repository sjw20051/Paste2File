const { extractTitle } = require('./filename');
const { detectDialogueTurns } = require('./dialogue');
const { stripHtmlTags, shouldUseRichHtml } = require('./htmlSanitizer');
const { redactText } = require('./redactor');
const {
  FENCE_OPEN_RE,
  FENCE_CLOSE_RE,
  HEADING_RE,
  TASK_ITEM_RE,
  FOOTNOTE_DEF_RE,
  PIPE_SEP_RE
} = require('./syntax');

const MODE_LABELS = {
  dialogue: '多轮对话卡片',
  'rich-html': '富文本表格/图文',
  markdown: '结构化长文',
  image: '纯图片文档',
  empty: '等待输入内容'
};

function inspectMarkdownFeatures(normalizedText) {
  const lines = String(normalizedText || '').split('\n');
  let inFence = false;
  let inMath = false;
  let codeBlockCount = 0;
  let tableCount = 0;
  let taskCount = 0;
  let formulaCount = 0;
  let footnoteCount = 0;
  const headings = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!inFence && FENCE_OPEN_RE.test(trimmed)) {
      inFence = true;
      codeBlockCount++;
      continue;
    }
    if (inFence) {
      if (FENCE_CLOSE_RE.test(trimmed)) inFence = false;
      continue;
    }

    if (trimmed.startsWith('$$')) {
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        formulaCount++;
      } else if (!inMath) {
        inMath = true;
        formulaCount++;
      } else {
        inMath = false;
      }
      continue;
    }
    if (inMath) {
      if (trimmed.endsWith('$$')) inMath = false;
      continue;
    }

    if (FOOTNOTE_DEF_RE.test(trimmed)) {
      footnoteCount++;
      continue;
    }

    if (TASK_ITEM_RE.test(trimmed)) {
      taskCount++;
      continue;
    }

    const heading = trimmed.match(HEADING_RE);
    if (heading) {
      headings.push({
        level: heading[1].length,
        text: heading[2].replace(/\*\*(.*?)\*\*/g, '$1').trim()
      });
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && PIPE_SEP_RE.test(lines[i + 1].trim())) {
      tableCount++;
      i++;
      while (i + 1 < lines.length && lines[i + 1].trim() && lines[i + 1].includes('|')) i++;
      continue;
    }

    if (lines[i].includes('\t') && lines[i].split('\t').length >= 2 && i + 1 < lines.length && lines[i + 1].includes('\t')) {
      tableCount++;
      while (i + 1 < lines.length && lines[i + 1].includes('\t') && lines[i + 1].split('\t').length >= 2) i++;
    }
  }

  return { codeBlockCount, tableCount, taskCount, formulaCount, footnoteCount, headings };
}

function inspectRichHtmlFeatures(rawHtml) {
  const html = String(rawHtml || '');
  const tableCount = (html.match(/<table[\s>]/gi) || []).length;
  const imageCount = (html.match(/<img[\s>]/gi) || []).length;
  const codeBlockCount = (html.match(/<pre[\s>]/gi) || []).length;
  const headings = [];

  const re = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const clean = stripHtmlTags(m[2]).replace(/\s+/g, ' ').trim();
    if (clean) headings.push({ level: Number(m[1]), text: clean });
  }

  return { tableCount, imageCount, codeBlockCount, headings };
}

function estimatePageCount({ charCount, imageCount, tableCount, dialogueTurns }, settings = {}) {
  const isA4 = settings.pdfStyle === 'a4';
  const isLandscape = settings.pdfOrientation === 'landscape';
  const fontScale = settings.fontScale || 'normal';
  const scaleFactor = fontScale === 'large' ? 0.82 : fontScale === 'small' ? 1.15 : 1.0;
  const orientBoost = isLandscape ? 1.08 : 1.0;
  const charsPerPage = Math.round((isA4 ? 1150 : 480) * scaleFactor * orientBoost);

  const textPages = charCount > 0 ? charCount / Math.max(200, charsPerPage) : 0;
  const imagePages = imageCount * (isA4 ? 0.45 : 0.65);
  const tablePages = tableCount * (isA4 ? 0.3 : 0.45);
  const dialogueOverhead = dialogueTurns > 0 ? dialogueTurns * 0.06 : 0;

  const total = textPages + imagePages + tablePages + dialogueOverhead;
  return total <= 0 ? 0 : Math.max(1, Math.ceil(total));
}

function resolveModeLabel(mode) {
  return MODE_LABELS[mode] || '长文文档';
}

function analyzeContent(payload = {}, settings = {}) {
  const rawText = String(payload.text || '');
  const rawHtml = String(payload.html || '');
  const extraImages = Array.isArray(payload.images) ? payload.images.filter(Boolean) : [];
  const normalizedText = rawText.replace(/\r\n?/g, '\n').trim();
  const plainText = normalizedText || stripHtmlTags(rawHtml).replace(/\r\n?/g, '\n').trim();

  const hasText = Boolean(plainText);
  const hasImages = extraImages.length > 0 || /<img[\s>]/i.test(rawHtml);

  if (!hasText && !hasImages) {
    return {
      isEmpty: true,
      mode: 'empty',
      modeLabel: resolveModeLabel('empty'),
      suggestedTitle: '未命名文档',
      charCount: 0,
      chineseChars: 0,
      englishWords: 0,
      lineCount: 0,
      paragraphCount: 0,
      tableCount: 0,
      codeBlockCount: 0,
      taskCount: 0,
      formulaCount: 0,
      footnoteCount: 0,
      imageCount: 0,
      headingCount: 0,
      headings: [],
      dialogueTurns: 0,
      speakers: [],
      redactHitCount: 0,
      redactSummary: '未检测到敏感信息',
      readMinutes: 0,
      estimatedPages: 0
    };
  }

  let mode = 'markdown';
  let tableCount = 0;
  let codeBlockCount = 0;
  let taskCount = 0;
  let formulaCount = 0;
  let footnoteCount = 0;
  let imageCount = extraImages.length;
  let headings = [];
  let dialogueTurns = 0;
  let speakers = [];

  if (!hasText && hasImages) {
    mode = 'image';
  } else if (settings.preserveRichFormat !== false && shouldUseRichHtml(rawHtml, normalizedText)) {
    mode = 'rich-html';
    const rich = inspectRichHtmlFeatures(rawHtml);
    tableCount = rich.tableCount;
    codeBlockCount = rich.codeBlockCount;
    imageCount = rich.imageCount > 0 ? rich.imageCount : extraImages.length;
    headings = rich.headings;
  } else {
    const turns = settings.detectDialogue !== false ? detectDialogueTurns(plainText) : null;
    if (turns && turns.length >= 2) {
      mode = 'dialogue';
      dialogueTurns = turns.length;
      speakers = Array.from(new Set(turns.map((t) => t.speaker).filter(Boolean)));
    }
    const md = inspectMarkdownFeatures(plainText);
    tableCount = md.tableCount;
    codeBlockCount = md.codeBlockCount;
    taskCount = md.taskCount;
    formulaCount = md.formulaCount;
    footnoteCount = md.footnoteCount;
    headings = md.headings;
  }

  const charCount = plainText.replace(/\s/g, '').length;
  const chineseChars = (plainText.match(/[\u4e00-\u9fff]/g) || []).length;
  const englishWords = (plainText.match(/[A-Za-z0-9_]+/g) || []).length;
  const lineCount = plainText ? plainText.split('\n').length : 0;
  const paragraphCount = plainText
    ? plainText.split(/\n{2,}/).filter((b) => b.trim().length > 0).length
    : 0;

  const fallbackTitle = mode === 'image' ? '图片文档' : mode === 'rich-html' ? '图文表格文档' : '长文文档';
  const suggestedTitle = extractTitle(plainText, fallbackTitle);
  const readMinutes = charCount > 0 ? Math.max(1, Math.round(charCount / 400)) : 0;
  const estimatedPages = estimatePageCount(
    { charCount, imageCount, tableCount, dialogueTurns },
    settings
  );

  // Dry-run scan even when redaction is toggled off so the status bar can hint at detected PII
  const redactScan = plainText ? redactText(plainText, settings) : { hitCount: 0, summaryText: '未检测到敏感信息' };

  return {
    isEmpty: false,
    mode,
    modeLabel: resolveModeLabel(mode),
    suggestedTitle,
    charCount,
    chineseChars,
    englishWords,
    lineCount,
    paragraphCount,
    tableCount,
    codeBlockCount,
    taskCount,
    formulaCount,
    footnoteCount,
    imageCount,
    headingCount: headings.length,
    headings: headings.slice(0, 24),
    dialogueTurns,
    speakers: speakers.slice(0, 8),
    redactHitCount: redactScan.hitCount,
    redactSummary: redactScan.summaryText,
    readMinutes,
    estimatedPages
  };
}

module.exports = {
  analyzeContent,
  inspectMarkdownFeatures,
  inspectRichHtmlFeatures,
  estimatePageCount,
  resolveModeLabel
};
