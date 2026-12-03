const APP_NAME = '秒贴长文智能转档软件';
const APP_SHORT_NAME = '秒贴';
const APP_VERSION = 'V1.0';
const APP_DISPLAY_TITLE = `${APP_NAME} ${APP_VERSION}`;
const APP_DEVELOPER_MODE = '个人独立开发';

const DEFAULT_REDACT_RULES = Object.freeze({
  phone: true,
  idCard: true,
  email: true,
  bankCard: true,
  ipv4: false,
  secretKey: true
});

const DEFAULT_SETTINGS = Object.freeze({
  appearance: 'system',
  format: 'pdf',
  pdfStyle: 'mobile',
  pdfOrientation: 'portrait',
  pdfMargin: 'normal',
  pdfPageNumber: 'center',
  theme: 'fresh',
  fontScale: 'normal',
  lineHeight: 'normal',
  includeToc: true,
  showDocMeta: false,
  headerText: '',
  watermarkText: '',
  filenamePattern: 'title_time',
  filenamePrefix: '秒贴',
  detectDialogue: true,
  preserveRichFormat: true,
  redactEnabled: false,
  redactRules: DEFAULT_REDACT_RULES,
  customRedactTerms: '',
  clipboardGuardEnabled: false,
  clipboardGuardMinChars: 400,
  shortcut: 'CommandOrControl+Shift+V',
  autoPaste: true,
  cleanupDays: 0,
  customOutputDir: '',
  openAtLogin: false,
  showNotification: true
});

const FORMAT_OPTIONS = Object.freeze([
  { value: 'pdf', label: 'PDF 文档', desc: '保留表格、图片、公式、目录与分页版式，跨设备显示一致' },
  { value: 'docx', label: 'Word (.docx)', desc: '生成标准 OOXML 文档，支持 Word / WPS / Pages 二次编辑' },
  { value: 'png', label: '长图 PNG', desc: '输出高清长图，保留主题、表格与水印，适合移动端直接查看' },
  { value: 'html', label: 'HTML 离线页', desc: '单文件离线网页，内联样式与 Base64 图片，浏览器直接打开' },
  { value: 'md', label: 'Markdown (.md)', desc: '将网页富文本与表格清洗为标准 GFM Markdown 文稿' },
  { value: 'txt', label: 'TXT 纯文本', desc: '附带 UTF-8 BOM 头与跨平台换行，兼容记事本长期归档' }
]);

const APPEARANCE_OPTIONS = Object.freeze([
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色模式' },
  { value: 'dark', label: '深色模式' }
]);

const THEME_PRESETS = Object.freeze([
  {
    id: 'fresh',
    name: '苹果简报',
    tag: '现代极简',
    desc: '白底细线版头，留白干净，适合日常长文与对话记录',
    paperBg: '#FFFFFF',
    ink: '#18181B',
    mutedInk: '#6B7280',
    surfaceBg: '#F8F9FA',
    ruleColor: '#E5E7EB',
    accent: '#0071E3',
    accentDark: '#0056B3',
    accentSoft: '#F0F6FF',
    headerBg: '#FFFFFF',
    headerBorder: '#E5E7EB',
    tableHeadBg: '#F4F6F9',
    tableHeadText: '#1F2937',
    headingFont: 'inherit'
  },
  {
    id: 'editorial',
    name: '象牙出版物',
    tag: '杂志书刊',
    desc: '暖白象牙底色配宋体标题与双细线，适合长篇专栏阅读',
    paperBg: '#FAF8F4',
    ink: '#1F1B16',
    mutedInk: '#78716C',
    surfaceBg: '#F3EFE6',
    ruleColor: '#DDD5C7',
    accent: '#8B4513',
    accentDark: '#5C2D0C',
    accentSoft: '#F3ECE2',
    headerBg: '#FAF8F4',
    headerBorder: '#C7BFB3',
    tableHeadBg: '#EFEAE0',
    tableHeadText: '#292524',
    headingFont: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif'
  },
  {
    id: 'swiss',
    name: '瑞士网格',
    tag: '平面设计',
    desc: '纯白底色配黑字与暗红竖标，适合周报、提案与会议纪要',
    paperBg: '#FFFFFF',
    ink: '#111111',
    mutedInk: '#666666',
    surfaceBg: '#F7F7F7',
    ruleColor: '#E0E0E0',
    accent: '#C81E1E',
    accentDark: '#991B1B',
    accentSoft: '#FEF2F2',
    headerBg: '#FFFFFF',
    headerBorder: '#111111',
    tableHeadBg: '#F4F4F5',
    tableHeadText: '#111111',
    headingFont: 'inherit'
  },
  {
    id: 'business',
    name: '正式公文',
    tag: '商务汇报',
    desc: '藏青双底线版头与规整表格线框，适合汇报材料与评审归档',
    paperBg: '#FFFFFF',
    ink: '#1E293B',
    mutedInk: '#64748B',
    surfaceBg: '#F8FAFC',
    ruleColor: '#CBD5E1',
    accent: '#1E3A5F',
    accentDark: '#172E4D',
    accentSoft: '#EFF3F8',
    headerBg: '#FFFFFF',
    headerBorder: '#1E3A5F',
    tableHeadBg: '#EEF2F7',
    tableHeadText: '#1E3A5F',
    headingFont: 'inherit'
  },
  {
    id: 'academic',
    name: '墨玉书卷',
    tag: '学术科研',
    desc: '微青纸底配衬线标题，突出公式块与脚注层级，适合文献笔记',
    paperBg: '#F9FBFA',
    ink: '#1A2421',
    mutedInk: '#5B6B65',
    surfaceBg: '#F0F5F3',
    ruleColor: '#D4E0DC',
    accent: '#115E59',
    accentDark: '#0F4C47',
    accentSoft: '#EBF5F3',
    headerBg: '#F9FBFA',
    headerBorder: '#B9CFC9',
    tableHeadBg: '#EAF2F0',
    tableHeadText: '#115E59',
    headingFont: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif'
  },
  {
    id: 'warmpaper',
    name: '暖杏手账',
    tag: '长图氛围',
    desc: '米杏底色配棕褐细线，对比柔和，适合导出手机阅读长图',
    paperBg: '#FDF8F0',
    ink: '#2C221B',
    mutedInk: '#857261',
    surfaceBg: '#F7EFE2',
    ruleColor: '#E6D8C5',
    accent: '#9A5B25',
    accentDark: '#7C4518',
    accentSoft: '#F6EADB',
    headerBg: '#FDF8F0',
    headerBorder: '#DECBB4',
    tableHeadBg: '#F3E7D7',
    tableHeadText: '#5C3412',
    headingFont: 'inherit'
  },
  {
    id: 'technical',
    name: '极简工程',
    tag: '技术文档',
    desc: '冷灰白纸面配等宽标题字体，适合接口文档、代码片段与日志',
    paperBg: '#FAFAFC',
    ink: '#18181B',
    mutedInk: '#64748B',
    surfaceBg: '#F1F3F6',
    ruleColor: '#D8DDE6',
    accent: '#334155',
    accentDark: '#0F172A',
    accentSoft: '#E9EEF5',
    headerBg: '#FAFAFC',
    headerBorder: '#334155',
    tableHeadBg: '#ECEFF4',
    tableHeadText: '#0F172A',
    headingFont: '"SF Mono", "Menlo", "PingFang SC", "Microsoft YaHei", monospace'
  },
  {
    id: 'minimal',
    name: '黑白印刷',
    tag: '省墨归档',
    desc: '高对比黑白配色，去掉彩色装饰块，适合纸质打印与存档',
    paperBg: '#FFFFFF',
    ink: '#111111',
    mutedInk: '#525252',
    surfaceBg: '#F5F5F5',
    ruleColor: '#D4D4D4',
    accent: '#262626',
    accentDark: '#0A0A0A',
    accentSoft: '#F4F4F5',
    headerBg: '#FFFFFF',
    headerBorder: '#262626',
    tableHeadBg: '#F5F5F5',
    tableHeadText: '#111111',
    headingFont: 'inherit'
  }
]);

const FONT_SCALE_OPTIONS = Object.freeze([
  { value: 'small', label: '紧凑字号', factor: 0.9 },
  { value: 'normal', label: '标准字号', factor: 1.0 },
  { value: 'large', label: '大号易读', factor: 1.14 }
]);

const LINE_HEIGHT_OPTIONS = Object.freeze([
  { value: 'compact', label: '紧凑 (1.55)', mobile: '1.58', a4: '1.52' },
  { value: 'normal', label: '标准 (1.75)', mobile: '1.76', a4: '1.70' },
  { value: 'relaxed', label: '宽松 (1.95)', mobile: '1.96', a4: '1.90' }
]);

// printToPDF 页边距（英寸）
const PDF_MARGIN_PRESETS = Object.freeze({
  narrow: {
    mobile: { top: 0.24, bottom: 0.36, left: 0.22, right: 0.22 },
    a4: { top: 0.38, bottom: 0.48, left: 0.38, right: 0.38 }
  },
  normal: {
    mobile: { top: 0.34, bottom: 0.46, left: 0.3, right: 0.3 },
    a4: { top: 0.56, bottom: 0.64, left: 0.55, right: 0.55 }
  },
  wide: {
    mobile: { top: 0.46, bottom: 0.56, left: 0.42, right: 0.42 },
    a4: { top: 0.78, bottom: 0.84, left: 0.78, right: 0.78 }
  }
});

const FILENAME_PATTERNS = Object.freeze([
  { value: 'title_time', label: '标题 + 月日时间', example: '研发例会纪要_1130_0945.pdf' },
  { value: 'date_title', label: '完整日期 + 标题', example: '20261130_研发例会纪要.pdf' },
  { value: 'prefix_title', label: '自定义前缀 + 标题 + 时间', example: '秒贴_研发例会纪要_1130_0945.pdf' }
]);

const BUILTIN_TEMPLATES = Object.freeze([
  {
    id: 'builtin_mobile_dialogue',
    builtin: true,
    name: '移动端对话卡片',
    badge: '默认推荐',
    desc: '窄幅页宽搭配多轮对话识别，适合在手机屏幕上直接阅读。',
    patch: {
      format: 'pdf',
      pdfStyle: 'mobile',
      pdfOrientation: 'portrait',
      pdfMargin: 'normal',
      pdfPageNumber: 'center',
      theme: 'fresh',
      fontScale: 'normal',
      lineHeight: 'normal',
      detectDialogue: true,
      preserveRichFormat: true,
      includeToc: true
    }
  },
  {
    id: 'builtin_word_editable',
    builtin: true,
    name: 'Word 可编辑公文',
    badge: '二次编辑',
    desc: '输出标准 .docx 文件，保留标题大纲、表格边框、图注与对话分段。',
    patch: {
      format: 'docx',
      pdfStyle: 'a4',
      theme: 'business',
      fontScale: 'normal',
      lineHeight: 'normal',
      detectDialogue: false,
      preserveRichFormat: true,
      includeToc: true
    }
  },
  {
    id: 'builtin_landscape_table',
    builtin: true,
    name: '横向 A4 宽表报告',
    badge: '宽表专属',
    desc: '横向 A4 页面配紧凑边距与公文主题，适合多列数据表导出。',
    patch: {
      format: 'pdf',
      pdfStyle: 'a4',
      pdfOrientation: 'landscape',
      pdfMargin: 'narrow',
      pdfPageNumber: 'right',
      theme: 'business',
      fontScale: 'normal',
      lineHeight: 'normal',
      detectDialogue: false,
      preserveRichFormat: true,
      includeToc: true
    }
  },
  {
    id: 'builtin_academic_note',
    builtin: true,
    name: '学术文献与公式笔记',
    badge: '科研整理',
    desc: '竖向 A4 配墨玉书卷主题、宽松行距与自动目录，适合含公式与脚注的笔记。',
    patch: {
      format: 'pdf',
      pdfStyle: 'a4',
      pdfOrientation: 'portrait',
      pdfMargin: 'normal',
      pdfPageNumber: 'center',
      theme: 'academic',
      fontScale: 'normal',
      lineHeight: 'relaxed',
      detectDialogue: false,
      preserveRichFormat: true,
      includeToc: true
    }
  },
  {
    id: 'builtin_markdown_clean',
    builtin: true,
    name: '纯净 Markdown 归档',
    badge: '格式清洗',
    desc: '把网页富文本与表格反向转为标准 .md 文件，方便导入本地知识库。',
    patch: {
      format: 'md',
      preserveRichFormat: true,
      detectDialogue: false,
      includeToc: false
    }
  },
  {
    id: 'builtin_offline_html',
    builtin: true,
    name: '轻量离线网页包',
    badge: '流式浏览',
    desc: '输出自包含单文件 HTML，自适应窗口宽度，适合超长图文存档。',
    patch: {
      format: 'html',
      pdfStyle: 'mobile',
      theme: 'fresh',
      fontScale: 'normal',
      lineHeight: 'normal',
      detectDialogue: true,
      preserveRichFormat: true,
      includeToc: true
    }
  }
]);

const SHORTCUT_PRESETS = Object.freeze([
  {
    value: 'CommandOrControl+Shift+V',
    macLabel: '⌘ + ⇧ + V',
    winLabel: 'Ctrl + Shift + V',
    desc: '默认快捷键'
  },
  {
    value: 'CommandOrControl+Alt+V',
    macLabel: '⌘ + ⌥ + V',
    winLabel: 'Ctrl + Alt + V',
    desc: '默认键位冲突时可改用此项'
  },
  {
    value: 'Alt+Shift+V',
    macLabel: '⌥ + ⇧ + V',
    winLabel: 'Alt + Shift + V',
    desc: '单手组合键，较少冲突'
  },
  {
    value: 'CommandOrControl+Shift+F',
    macLabel: '⌘ + ⇧ + F',
    winLabel: 'Ctrl + Shift + F',
    desc: '备用转档热键'
  }
]);

const PDF_PAGE_PROFILES = Object.freeze({
  mobile: {
    windowWidth: 520,
    landscapeWidth: 780,
    pageSize: { width: 5.2, height: 8.4 }
  },
  a4: {
    windowWidth: 820,
    landscapeWidth: 1120,
    pageSize: 'A4'
  }
});

const HISTORY_LIMIT = 100;
const CUSTOM_TEMPLATE_LIMIT = 12;
const CLEANUP_DAY_OPTIONS = Object.freeze([0, 7, 30, 90]);
const GUARD_THRESHOLD_OPTIONS = Object.freeze([200, 400, 800, 1500]);
const SUPPORTED_IMPORT_EXTENSIONS = Object.freeze(['.txt', '.md', '.markdown', '.html', '.htm', '.docx']);
const SUPPORTED_IMAGE_EXTENSIONS = Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);

function getPasteKeyLabel(platform = (typeof process !== 'undefined' ? process.platform : 'unknown')) {
  return platform === 'darwin' ? 'Command + V' : 'Ctrl + V';
}

function resolveThemePreset(themeId) {
  return THEME_PRESETS.find((item) => item.id === themeId) || THEME_PRESETS[0];
}

function resolvePdfMargins(pdfStyle, marginKey = 'normal') {
  const bucket = PDF_MARGIN_PRESETS[marginKey] || PDF_MARGIN_PRESETS.normal;
  return pdfStyle === 'a4' ? bucket.a4 : bucket.mobile;
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

module.exports = {
  APP_NAME,
  APP_SHORT_NAME,
  APP_VERSION,
  APP_DISPLAY_TITLE,
  APP_DEVELOPER_MODE,
  DEFAULT_REDACT_RULES,
  DEFAULT_SETTINGS,
  FORMAT_OPTIONS,
  APPEARANCE_OPTIONS,
  THEME_PRESETS,
  FONT_SCALE_OPTIONS,
  LINE_HEIGHT_OPTIONS,
  PDF_MARGIN_PRESETS,
  FILENAME_PATTERNS,
  BUILTIN_TEMPLATES,
  SHORTCUT_PRESETS,
  PDF_PAGE_PROFILES,
  HISTORY_LIMIT,
  CUSTOM_TEMPLATE_LIMIT,
  CLEANUP_DAY_OPTIONS,
  GUARD_THRESHOLD_OPTIONS,
  SUPPORTED_IMPORT_EXTENSIONS,
  SUPPORTED_IMAGE_EXTENSIONS,
  getPasteKeyLabel,
  resolveThemePreset,
  resolvePdfMargins,
  formatBytes
};
