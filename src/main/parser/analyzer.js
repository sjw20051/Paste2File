/**
 * 模块名称：多模态内容结构识别与统计分析引擎
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：在文档转换前对纯文本、Markdown、富文本 HTML 与图片数据进行实时结构剖析，
 *           计算字数、段落、表格、代码块、待办项、公式块、脚注、图片、发言人轮次、
 *           隐私敏感词命中数、阅读时长及预估页数，供实时预览面板与批量调度使用。
 */

const { extractTitle } = require('./filename');
const { detectDialogueTurns } = require('./dialogue');
const { stripHtmlTags, shouldUseRichHtml } = require('./htmlSanitizer');
const { redactText } = require('./redactor');

const FENCE_OPEN_RE = /^`{3,}([^\s`]*)[^`]*$/;
const FENCE_CLOSE_RE = /^`{3,}\s*$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const TASK_ITEM_RE = /^[-*•]\s+\[([ xX])\]\s+/;
const FOOTNOTE_DEF_RE = /^\[\^([^\]]+)\]:\s+/;
const PIPE_SEP_RE = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/;

/**
 * 从 Markdown 纯文本中统计代码块、表格、待办项、公式块、脚注与多级标题大纲
 */
function inspectMarkdownFeatures(normalizedText) {
  const lines = String(normalizedText || '').split('\n');
  let insideFence = false;
  let insideMath = false;
  let codeBlockCount = 0;
  let tableCount = 0;
  let taskCount = 0;
  let formulaCount = 0;
  let footnoteCount = 0;
  const headings = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!insideFence && FENCE_OPEN_RE.test(trimmed)) {
      insideFence = true;
      codeBlockCount += 1;
      continue;
    }
    if (insideFence) {
      if (FENCE_CLOSE_RE.test(trimmed)) insideFence = false;
      continue;
    }

    if (trimmed.startsWith('$$')) {
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        formulaCount += 1;
      } else if (!insideMath) {
        insideMath = true;
        formulaCount += 1;
      } else {
        insideMath = false;
      }
      continue;
    }
    if (insideMath) {
      if (trimmed.endsWith('$$')) insideMath = false;
      continue;
    }

    if (FOOTNOTE_DEF_RE.test(trimmed)) {
      footnoteCount += 1;
      continue;
    }

    if (TASK_ITEM_RE.test(trimmed)) {
      taskCount += 1;
      continue;
    }

    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      headings.push({
        level: headingMatch[1].length,
        text: headingMatch[2].replace(/\*\*(.*?)\*\*/g, '$1').trim()
      });
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && PIPE_SEP_RE.test(lines[i + 1].trim())) {
      tableCount += 1;
      i += 1;
      while (i + 1 < lines.length && lines[i + 1].trim() && lines[i + 1].includes('|')) {
        i += 1;
      }
      continue;
    }

    if (lines[i].includes('\t') && lines[i].split('\t').length >= 2 && i + 1 < lines.length && lines[i + 1].includes('\t')) {
      tableCount += 1;
      while (i + 1 < lines.length && lines[i + 1].includes('\t') && lines[i + 1].split('\t').length >= 2) {
        i += 1;
      }
    }
  }

  return { codeBlockCount, tableCount, taskCount, formulaCount, footnoteCount, headings };
}

/**
 * 从富文本 HTML 中提取表格、图片与标题特征
 */
function inspectRichHtmlFeatures(rawHtml) {
  const html = String(rawHtml || '');
  const tableCount = (html.match(/<table[\s>]/gi) || []).length;
  const imageCount = (html.match(/<img[\s>]/gi) || []).length;
  const codeBlockCount = (html.match(/<pre[\s>]/gi) || []).length;
  const headings = [];

  const headingPattern = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match = headingPattern.exec(html);
  while (match) {
    const cleanText = stripHtmlTags(match[2]).replace(/\s+/g, ' ').trim();
    if (cleanText) {
      headings.push({ level: Number(match[1]), text: cleanText });
    }
    match = headingPattern.exec(html);
  }

  return { tableCount, imageCount, codeBlockCount, headings };
}

/**
 * 根据内容体量、图片数量与页面版式估算导出 PDF 页数
 */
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
  if (total <= 0) return 0;
  return Math.max(1, Math.ceil(total));
}

function resolveModeLabel(mode) {
  const map = {
    dialogue: '多轮对话卡片',
    'rich-html': '富文本表格/图文',
    markdown: '结构化长文',
    image: '纯图片文档',
    empty: '等待输入内容'
  };
  return map[mode] || '智能长文';
}

/**
 * 主分析入口：输出文档结构特征、统计指标、敏感信息检测数及自动选择的排版模式
 */
function analyzeContent(payload = {}, settings = {}) {
  const rawText = String(payload.text || '');
  const rawHtml = String(payload.html || '');
  const extraImages = Array.isArray(payload.images) ? payload.images.filter(Boolean) : [];
  const normalizedText = rawText.replace(/\r\n?/g, '\n').trim();
  const plainText = normalizedText || stripHtmlTags(rawHtml).replace(/\r\n?/g, '\n').trim();

  const preserveRichFormat = settings.preserveRichFormat !== false;
  const detectDialogue = settings.detectDialogue !== false;

  const hasText = Boolean(plainText);
  const hasHtmlImg = /<img[\s>]/i.test(rawHtml);
  const hasImages = extraImages.length > 0 || hasHtmlImg;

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
  } else if (preserveRichFormat && shouldUseRichHtml(rawHtml, normalizedText)) {
    mode = 'rich-html';
    const richFeatures = inspectRichHtmlFeatures(rawHtml);
    tableCount = richFeatures.tableCount;
    codeBlockCount = richFeatures.codeBlockCount;
    imageCount = richFeatures.imageCount > 0 ? richFeatures.imageCount : extraImages.length;
    headings = richFeatures.headings;
  } else {
    const turns = detectDialogue ? detectDialogueTurns(plainText) : null;
    if (turns && turns.length >= 2) {
      mode = 'dialogue';
      dialogueTurns = turns.length;
      speakers = Array.from(new Set(turns.map((t) => t.speaker).filter(Boolean)));
    } else {
      mode = 'markdown';
    }
    const mdFeatures = inspectMarkdownFeatures(plainText);
    tableCount = mdFeatures.tableCount;
    codeBlockCount = mdFeatures.codeBlockCount;
    taskCount = mdFeatures.taskCount;
    formulaCount = mdFeatures.formulaCount;
    footnoteCount = mdFeatures.footnoteCount;
    headings = mdFeatures.headings;
  }

  const charCount = plainText.replace(/\s/g, '').length;
  const chineseChars = (plainText.match(/[\u4e00-\u9fff]/g) || []).length;
  const englishWords = (plainText.match(/[A-Za-z0-9_]+/g) || []).length;
  const lineCount = plainText ? plainText.split('\n').length : 0;
  const paragraphCount = plainText
    ? plainText.split(/\n{2,}/).filter((block) => block.trim().length > 0).length
    : 0;

  const fallbackTitle = mode === 'image' ? '图片文档' : mode === 'rich-html' ? '图文表格文档' : '长文文档';
  const suggestedTitle = extractTitle(plainText, fallbackTitle);
  const readMinutes = charCount > 0 ? Math.max(1, Math.round(charCount / 400)) : 0;
  const estimatedPages = estimatePageCount(
    { charCount, imageCount, tableCount, dialogueTurns },
    settings
  );

  // 即使未开启脱敏也执行一次轻量检测，提示用户当前文本中存在几处可脱敏敏感信息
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
