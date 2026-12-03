/**
 * 辅助工具：计算机软件著作权申报材料生成器
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：按中国版权保护中心《计算机软件著作权登记指南》排版规范，
 *           从 src/ 与 native/ 中按逻辑顺序汇集核心原创代码，剔除冗余空白行，
 *           生成可打印为 PDF 的“前 30 页 + 后 30 页”源程序鉴别材料（每页 50 行，含页眉页码）
 *           及《软件登记表填报参考与操作说明书提纲》。
 */

const fs = require('fs');
const path = require('path');
const {
  APP_NAME,
  APP_SHORT_NAME,
  APP_VERSION,
  APP_DISPLAY_TITLE,
  APP_DEVELOPER_MODE
} = require('../src/main/config');

const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'copyright_materials');
const LINES_PER_PAGE = 50;
const HALF_PAGES = 30;

/**
 * 按“主进程核心逻辑 -> 界面模板与样式 -> 解析导出引擎 -> 前端控制器与原生桥接”排列，
 * 确保前 30 页与后 30 页均为高密度核心业务代码，最后一页自然结束于完整程序尾部。
 */
const SOURCE_FILES_ORDER = [
  'src/main/index.js',
  'src/main/config.js',
  'src/main/converter.js',
  'src/main/ipc.js',
  'src/main/store.js',
  'src/main/clipboardWatcher.js',
  'src/main/diagnostics.js',
  'src/main/tray.js',
  'src/main/parser/analyzer.js',
  'src/main/parser/redactor.js',
  'src/main/parser/dialogue.js',
  'src/main/parser/markdown.js',
  'src/main/parser/htmlSanitizer.js',
  'src/main/parser/htmlToMarkdown.js',
  'src/main/parser/filename.js',
  'src/main/parser/docxReader.js',
  'src/main/utils/zip.js',
  'src/renderer/index.html',
  'src/main/export/print.css',
  'src/renderer/styles.css',
  'src/renderer/sample.js',
  'src/main/export/docxBuilder.js',
  'src/main/export/fileExporter.js',
  'src/main/export/htmlBuilder.js',
  'src/main/export/imageInliner.js',
  'src/main/platform/bridge.js',
  'src/preload/index.js',
  'src/renderer/views.js',
  'src/renderer/visualEditor.js',
  'src/renderer/commandPalette.js',
  'src/renderer/batchHistory.js',
  'src/renderer/app.js',
  'native/mac-helper.swift',
  'native/win/clipboard-paste.ps1'
];

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function collectCleanedSourceLines() {
  const allLines = [];
  const fileStats = [];

  for (const relPath of SOURCE_FILES_ORDER) {
    const absPath = path.join(ROOT_DIR, relPath);
    if (!fs.existsSync(absPath)) continue;

    const rawLines = fs.readFileSync(absPath, 'utf8').replace(/\r\n?/g, '\n').split('\n');
    const nonEmpty = rawLines
      .map((line) => line.replace(/\t/g, '  ').replace(/\s+$/g, ''))
      .filter((line) => line.trim().length > 0);

    allLines.push(`// ==================== 文件：${relPath} ====================`);
    allLines.push(...nonEmpty);
    fileStats.push({ relPath, rawCount: rawLines.length, effectiveCount: nonEmpty.length });
  }

  return { allLines, fileStats };
}

function paginateLines(lines) {
  const totalPages = Math.ceil(lines.length / LINES_PER_PAGE);
  const pages = [];
  for (let i = 0; i < totalPages; i += 1) {
    pages.push(lines.slice(i * LINES_PER_PAGE, (i + 1) * LINES_PER_PAGE));
  }

  if (pages.length <= HALF_PAGES * 2) {
    return {
      mode: 'full',
      totalSourcePages: pages.length,
      selectedPages: pages
    };
  }

  return {
    mode: 'front30_back30',
    totalSourcePages: pages.length,
    selectedPages: [...pages.slice(0, HALF_PAGES), ...pages.slice(-HALF_PAGES)]
  };
}

function buildPrintableSourceHtml({ selectedPages, mode, totalSourcePages, totalLines }) {
  const totalOutPages = selectedPages.length;
  const pageBlocks = selectedPages.map((pageLines, idx) => {
    const pageNo = idx + 1;
    const codeText = pageLines.map((line) => escapeHtml(line)).join('\n');
    return `
    <section class="sheet">
      <header class="sheet-header">
        <span class="sheet-title">${escapeHtml(APP_DISPLAY_TITLE)}</span>
        <span class="sheet-page">第 ${pageNo} 页 / 共 ${totalOutPages} 页</span>
      </header>
      <pre class="code-block">${codeText}</pre>
    </section>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(APP_DISPLAY_TITLE)} - 源程序鉴别材料</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; background: #e5e7eb; font-family: "Songti SC", "SimSun", serif; color: #111827; }
    .toolbar { position: sticky; top: 0; z-index: 10; background: #0f172a; color: #f8fafc; padding: 10px 18px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; }
    .toolbar button { background: #07c160; color: #fff; border: none; border-radius: 6px; padding: 6px 14px; font-weight: 600; cursor: pointer; }
    .sheet { width: 210mm; min-height: 297mm; margin: 14px auto; background: #ffffff; padding: 12mm 14mm; box-shadow: 0 2px 10px rgba(0,0,0,0.12); page-break-after: always; break-after: page; }
    .sheet:last-child { page-break-after: auto; break-after: auto; }
    .sheet-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #334155; padding-bottom: 4px; margin-bottom: 8px; font-size: 10.5pt; }
    .code-block { margin: 0; font-family: "SF Mono", "Menlo", "Consolas", "Courier New", monospace; font-size: 8.2pt; line-height: 1.46; white-space: pre-wrap; word-break: break-all; }
    @media print {
      body { background: #ffffff; }
      .toolbar { display: none; }
      .sheet { width: auto; min-height: auto; margin: 0; padding: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>${escapeHtml(APP_DISPLAY_TITLE)} 源程序鉴别材料（总有效代码 ${totalLines} 行 / 共 ${totalSourcePages} 页；当前导出 ${mode === 'full' ? '全部' : '前30页+后30页共'} ${totalOutPages} 页，每页 ${LINES_PER_PAGE} 行）</span>
    <button onclick="window.print()">打印 / 另存为 PDF</button>
  </div>
  ${pageBlocks}
</body>
</html>`;
}

function buildManualGuideMarkdown({ allLines, fileStats, totalSourcePages, selectedCount, mode }) {
  const tableRows = fileStats
    .map((f) => `| \`${f.relPath}\` | ${f.rawCount} | ${f.effectiveCount} |`)
    .join('\n');

  return `# ${APP_DISPLAY_TITLE} — 软件著作权申报填报参考与操作说明书提纲

> 说明：本文件由项目脚本自动汇总生成，供个人在中国版权保护中心（全国统一登记平台，甘肃地区同样在线提交）填报软著登记表与编写《软件用户操作说明书》参考。

## 一、登记申请表核心字段参考

| 填报项 | 建议填写内容 |
| --- | --- |
| **软件全称** | ${APP_NAME} |
| **软件简称** | ${APP_SHORT_NAME} |
| **版本号** | ${APP_VERSION}（首次登记强烈建议使用 V1.0，避免被要求补正升级说明） |
| **权利取得方式** | 原始取得 |
| **开发方式** | ${APP_DEVELOPER_MODE} |
| **发表状态** | 按实际情况选择（建议全新整理 V1.0 后以“未发表”申报；如已公开则如实填首次发表时间地点） |
| **硬件环境** | 处理器 2.0 GHz 及以上、内存 4 GB 及以上、可用磁盘空间 500 MB 及以上 |
| **软件环境（运行环境）** | macOS 12.0 及以上 或 Windows 10/11（64 位） |
| **编程语言** | JavaScript、HTML、CSS、Swift、PowerShell |
| **源程序量** | ${allLines.length} 行（纯核心源码有效非空行，共 ${totalSourcePages} 页；本次生成鉴别材料 ${selectedCount} 页，策略：${mode === 'full' ? '全量提交' : '前 30 页 + 后 30 页'}） |
| **主要功能和技术特点** | 面向日常办公与长文本协作场景，提供基于全局热键与本地工作台的多模态长文智能转档能力；内置多轮对话角色识别引擎、CommonMark 代码围栏与表格解析器、富文本 HTML 白名单安全净化与 SSRF 防护图片离线内联引擎、四套视觉主题与自动目录/平铺水印渲染引擎、多文件批量转档调度及本地记录统计分析模块；全流程离线本地处理，支持导出 PDF、单文件离线 HTML 与 UTF-8 BOM 防乱码 TXT 文件。 |

---

## 二、《软件用户操作说明书》建议章节与截图清单（建议 12～20 页）

> **重要提醒**：说明书每一页页眉统一写 \`${APP_DISPLAY_TITLE}\`，所有软件截图必须与申请表中的软件全称、版本号 \`V1.0\` 完全一致，不要出现微信等第三方品牌名称或他人姓名。

1. **第一章 引言**
   - 1.1 编写目的与软件定位
   - 1.2 软件名称（${APP_NAME}）、简称（${APP_SHORT_NAME}）及版本（${APP_VERSION}）
   - 1.3 运行环境要求与安装启动方式
2. **第二章 软件总体架构与功能模块**
   - 软件总体模块框图（主界面、智能工作台、排版与模板、批量转档、记录与统计、系统设置与自检）
   - 【截图 1】软件启动后的主界面全貌（展示顶栏软件名称 \`${APP_DISPLAY_TITLE}\`、全局快捷键与五大导航页）
3. **第三章 智能工作台与实时排版预览**
   - 3.1 多模态内容输入（文本、多轮对话、网页富文本表格、截图、本地文件导入）
   - 3.2 右侧实时结构分析指标（识别模式、字数、段落、表格/图片、预估页数、阅读耗时）
   - 3.3 一键生成预览与复制文件
   - 【截图 2】载入“对话示例”时的双栏实时预览界面
   - 【截图 3】载入“报告示例”或“表格示例”时的实时预览界面
   - 【截图 4】导出的成品 PDF 打开浏览效果图（展示主题页眉、表格、目录、页脚）
4. **第四章 排版样式与场景模板管理**
   - 4.1 四套内置场景模板与保存/删除个人自定义模板
   - 4.2 四套视觉主题（清新阅读、商务公文、学术笔记、极简黑白）切换
   - 4.3 字号、行距、自动目录、自定义页眉、平铺水印与三种智能文件命名规则
   - 【截图 5】“排版与模板”页面截图（展示模板卡片、四套主题色卡与水印/页眉配置）
5. **第五章 本地多文件批量转档中心**
   - 5.1 添加多个 \`.txt / .md / .html\` 文件并查看待转队列
   - 5.2 执行批量转档、查看实时进度条与结果明细列表
   - 【截图 6】“批量转档”页面执行完成后的结果明细截图
6. **第六章 转换记录管理与数据统计**
   - 6.1 四项累计运行统计卡片（累计次数、字数、现存文件、历史条数）
   - 6.2 关键词检索、按格式筛选（PDF/HTML/TXT）、重复制/打开/定位/删除
   - 【截图 7】“记录与统计”页面截图
7. **第七章 系统设置、托盘常驻与运行环境自检**
   - 7.1 全局快捷键切换、自动粘贴、系统通知、临时文件过期自动清理与恢复默认设置
   - 7.2 系统托盘/菜单栏快捷菜单操作
   - 7.3 运行环境诊断报告与核心模块健康检查
   - 【截图 8】“系统设置与关于”页面截图（清晰展示软件全称、简称、版本 V1.0 及 4 项绿色健康自检灯）

---

## 三、核心源程序文件行数明细

| 文件路径 | 原始行数 | 有效非空行数 |
| --- | ---: | ---: |
${tableRows}
`;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { allLines, fileStats } = collectCleanedSourceLines();
  const pagination = paginateLines(allLines);

  const htmlOut = path.join(OUT_DIR, `01_源程序鉴别材料_${APP_NAME}${APP_VERSION}.html`);
  const mdOut = path.join(OUT_DIR, `02_软著登记参考与操作说明书提纲_${APP_NAME}${APP_VERSION}.md`);

  fs.writeFileSync(
    htmlOut,
    buildPrintableSourceHtml({
      selectedPages: pagination.selectedPages,
      mode: pagination.mode,
      totalSourcePages: pagination.totalSourcePages,
      totalLines: allLines.length
    }),
    'utf8'
  );

  fs.writeFileSync(
    mdOut,
    buildManualGuideMarkdown({
      allLines,
      fileStats,
      totalSourcePages: pagination.totalSourcePages,
      selectedCount: pagination.selectedPages.length,
      mode: pagination.mode
    }),
    'utf8'
  );

  console.log(`Generated copyright materials in: ${OUT_DIR}`);
  console.log(`- Total effective source lines: ${allLines.length} (${pagination.totalSourcePages} pages @ ${LINES_PER_PAGE} lines/page)`);
  console.log(`- Exported source pages: ${pagination.selectedPages.length} (${pagination.mode})`);
  console.log(`- Source HTML (print to PDF): ${htmlOut}`);
  console.log(`- Registration & Manual Guide: ${mdOut}`);
}

main();
