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
 * PDF/HTML/PNG/DOCX 排版视觉主题预设（8 套去模板化实体出版级主题）
 */
const THEME_PRESETS = Object.freeze([
  {
    id: 'fresh',
    name: '苹果简报',
    tag: '现代极简',
    desc: '纯白画纸与无框细线版头，克制留白，适合日常长文与多轮对话整理',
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
    desc: '温润象牙纸底配衬线宋体与报刊双细线，还原实体书籍与专栏阅读质感',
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
    desc: '纯白国际主义排版，锐利黑字配克制朱红竖标，适合提案、周报与纪要',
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
    desc: '沉稳藏青双底线版头与规整表格线框，庄重克制，适合工作汇报与评审',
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
    desc: '淡雅暖青纸韵配墨青衬线大标题，公式与脚注层次分明，科研笔记首选',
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
    desc: '柔和奶油杏纸色配焦糖棕细线，视觉温暖柔和，分享高清长图极有质感',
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
    desc: '冷白纸面搭配等宽技术标签与精密网格，适合接口方案、代码与实验日志',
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
    desc: '纯粹高对比度黑白油墨风格，零多余装饰色块，适合正式打印与长期存档',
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
const SUPPORTED_IMPORT_EXTENSIONS = Object.freeze(['.txt', '.md', '.markdown', '.html', '.htm', '.docx']);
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
