/**
 * 模块名称：系统全局配置与排版预设定义模块
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：集中定义软件身份标识、六大导出格式、苹果原生外观主题、精细 PDF 页面规格、
 *           隐私脱敏默认策略、剪贴板长文守卫参数、视觉主题色板与内置场景预设模板。
 */

const APP_NAME = '秒贴长文智能转档软件';
const APP_SHORT_NAME = '秒贴';
const APP_VERSION = 'V1.0';
const APP_DISPLAY_TITLE = `${APP_NAME} ${APP_VERSION}`;
const APP_DEVELOPER_MODE = '个人独立开发';

/**
 * 默认隐私脱敏规则集合
 */
const DEFAULT_REDACT_RULES = Object.freeze({
  phone: true,
  idCard: true,
  email: true,
  bankCard: true,
  ipv4: false,
  secretKey: true
});

/**
 * 默认用户配置项
 */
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
  cleanupDays: 7,
  openAtLogin: false,
  showNotification: true
});

/**
 * 支持的六大输出文件格式定义
 */
const FORMAT_OPTIONS = Object.freeze([
  { value: 'pdf', label: 'PDF 文档', desc: '矢量排版，保留表格、图片、公式、目录与分页版式，跨设备阅读一致' },
  { value: 'docx', label: 'Word (.docx)', desc: '纯原生生成标准 Word 文档，支持 Word / WPS / Pages 二次编辑' },
  { value: 'png', label: '长图 PNG', desc: '高清无损长图，保留主题、表格、公式与水印，适合手机聊天与社交平台分享' },
  { value: 'html', label: 'HTML 离线页', desc: '单文件离线网页，内嵌样式与图片，浏览器直接流畅阅读' },
  { value: 'md', label: 'Markdown (.md)', desc: '把网页富文本与表格反向清洗为干净的标准 Markdown 文稿' },
  { value: 'txt', label: 'TXT 纯文本', desc: '体积最轻、UTF-8 BOM 防乱码，便于直接复制与长期归档' }
]);

/**
 * 界面外观模式选项
 */
const APPEARANCE_OPTIONS = Object.freeze([
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色模式' },
  { value: 'dark', label: '深色模式' }
]);

/**
 * PDF/HTML/DOCX 排版视觉主题预设
 */
const THEME_PRESETS = Object.freeze([
  {
    id: 'fresh',
    name: '晴空苹果蓝',
    desc: '通透晴空蓝点缀，现代清爽，适合日常长文与多轮对话整理',
    accent: '#007AFF',
    accentDark: '#0056B3',
    accentSoft: '#EFF6FF',
    headerBg: 'linear-gradient(135deg, #F0F7FF 0%, #F8FAFC 100%)',
    headerBorder: '#CFE3FF',
    tableHeadBg: '#EFF6FF',
    tableHeadText: '#1D4ED8'
  },
  {
    id: 'business',
    name: '商务公文',
    desc: '沉稳深蓝灰配色，规整专业，适合会议纪要与工作汇报',
    accent: '#1E40AF',
    accentDark: '#1E3A8A',
    accentSoft: '#EEF2FF',
    headerBg: 'linear-gradient(135deg, #EEF2FF 0%, #F8FAFC 100%)',
    headerBorder: '#C7D2FE',
    tableHeadBg: '#EEF2FF',
    tableHeadText: '#1E3A8A'
  },
  {
    id: 'academic',
    name: '学术笔记',
    desc: '典雅墨青与衬线标题，适合文献摘录、实验数据与公式记录',
    accent: '#0F766E',
    accentDark: '#115E59',
    accentSoft: '#F0FDFA',
    headerBg: 'linear-gradient(135deg, #F0FDFA 0%, #FFFBEB 100%)',
    headerBorder: '#99F6E4',
    tableHeadBg: '#F0FDFA',
    tableHeadText: '#134E4A'
  },
  {
    id: 'minimal',
    name: '极简黑白',
    desc: '高对比度灰度排版，清晰省墨，适合正式打印与长期归档',
    accent: '#334155',
    accentDark: '#0F172A',
    accentSoft: '#F1F5F9',
    headerBg: 'linear-gradient(135deg, #F8FAFC 0%, #FFFFFF 100%)',
    headerBorder: '#CBD5E1',
    tableHeadBg: '#F1F5F9',
    tableHeadText: '#0F172A'
  }
]);

/**
 * 字号缩放档位配置
 */
const FONT_SCALE_OPTIONS = Object.freeze([
  { value: 'small', label: '紧凑字号', factor: 0.9 },
  { value: 'normal', label: '标准字号', factor: 1.0 },
  { value: 'large', label: '大号易读', factor: 1.14 }
]);

/**
 * 正文行距档位配置
 */
const LINE_HEIGHT_OPTIONS = Object.freeze([
  { value: 'compact', label: '紧凑 (1.55)', mobile: '1.58', a4: '1.52' },
  { value: 'normal', label: '标准 (1.75)', mobile: '1.76', a4: '1.70' },
  { value: 'relaxed', label: '宽松 (1.95)', mobile: '1.96', a4: '1.90' }
]);

/**
 * PDF 页边距档位（英寸）
 */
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

/**
 * 智能文件命名规则选项
 */
const FILENAME_PATTERNS = Object.freeze([
  { value: 'title_time', label: '智能标题 + 月日时间', example: '研发例会纪要_1130_0945.pdf' },
  { value: 'date_title', label: '完整日期 + 智能标题', example: '20261130_研发例会纪要.pdf' },
  { value: 'prefix_title', label: '自定义前缀 + 标题 + 时间', example: '秒贴_研发例会纪要_1130_0945.pdf' }
]);

/**
 * 内置业务场景排版预设模板
 */
const BUILTIN_TEMPLATES = Object.freeze([
  {
    id: 'builtin_mobile_dialogue',
    builtin: true,
    name: '移动端对话卡片',
    badge: '默认推荐',
    desc: '紧凑页宽 + 晴空蓝主题 + 自动识别多轮对话，手机点开无需缩放即可舒适阅读。',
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
    desc: '纯原生输出标准 .docx 文件，完整保留标题层级、表格边框、图注与对话样式。',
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
    desc: '横向 A4 页面 + 紧凑页边距 + 商务公文主题，多列数据表与对比表绝不挤压换行。',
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
    desc: '竖向 A4 + 墨青学术主题 + 宽松行距 + 自动目录，支持上下标与离线公式块排版。',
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
    badge: '双向清洗',
    desc: '将网页富文本表格与杂乱格式反向清洗为标准 .md 文稿，便于知识库与笔记软件收录。',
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
    desc: '导出独立单文件 HTML，自适应手机与电脑屏幕宽度，适合超长图文流式查阅。',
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

/**
 * 全局快捷键预设列表
 */
const SHORTCUT_PRESETS = Object.freeze([
  {
    value: 'CommandOrControl+Shift+V',
    macLabel: '⌘ + ⇧ + V',
    winLabel: 'Ctrl + Shift + V',
    desc: '默认推荐，顺手不易误触'
  },
  {
    value: 'CommandOrControl+Alt+V',
    macLabel: '⌘ + ⌥ + V',
    winLabel: 'Ctrl + Alt + V',
    desc: '若与其他软件冲突可切换此项'
  },
  {
    value: 'Alt+Shift+V',
    macLabel: '⌥ + ⇧ + V',
    winLabel: 'Alt + Shift + V',
    desc: '左手单手可按，几乎无冲突'
  },
  {
    value: 'CommandOrControl+Shift+F',
    macLabel: '⌘ + ⇧ + F',
    winLabel: 'Ctrl + Shift + F',
    desc: 'F 代表 File（文件转档）'
  }
]);

/**
 * PDF 离屏渲染基础页面规格
 */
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
const SUPPORTED_IMPORT_EXTENSIONS = Object.freeze(['.txt', '.md', '.markdown', '.html', '.htm']);
const SUPPORTED_IMAGE_EXTENSIONS = Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);

/**
 * 根据操作系统返回常规粘贴按键文案
 */
function getPasteKeyLabel(platform = process.platform) {
  return platform === 'darwin' ? 'Command + V' : 'Ctrl + V';
}

/**
 * 根据主题 ID 获取主题色板对象（非法值回退至默认主题）
 */
function resolveThemePreset(themeId) {
  return THEME_PRESETS.find((item) => item.id === themeId) || THEME_PRESETS[0];
}

/**
 * 解析 PDF 页面边距配置
 */
function resolvePdfMargins(pdfStyle, marginKey = 'normal') {
  const bucket = PDF_MARGIN_PRESETS[marginKey] || PDF_MARGIN_PRESETS.normal;
  return pdfStyle === 'a4' ? bucket.a4 : bucket.mobile;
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
  resolvePdfMargins
};
