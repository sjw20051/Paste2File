// Generate printable source-code identification pages (front 30 + back 30 @ 50 lines/page)
// and registration reference notes for Chinese Software Copyright (软著) filing.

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

const SOURCE_FILES_ORDER = [
  'src/main/index.js',
  'src/main/config.js',
  'src/main/converter.js',
  'src/main/ipc.js',
  'src/main/store.js',
  'src/main/clipboardWatcher.js',
  'src/main/diagnostics.js',
  'src/main/tray.js',
  'src/main/utils/zip.js',
  'src/main/parser/syntax.js',
  'src/main/parser/analyzer.js',
  'src/main/parser/redactor.js',
  'src/main/parser/dialogue.js',
  'src/main/parser/markdown.js',
  'src/main/parser/htmlSanitizer.js',
  'src/main/parser/htmlToMarkdown.js',
  'src/main/parser/docxReader.js',
  'src/main/parser/filename.js',
  'src/renderer/index.html',
  'src/main/export/print.css',
  'src/renderer/styles.css',
  'src/renderer/dom.js',
  'src/renderer/sample.js',
  'src/main/export/docxBuilder.js',
  'src/main/export/fileExporter.js',
  'src/main/export/htmlBuilder.js',
  'src/main/export/imageInliner.js',
  'src/main/platform/bridge.js',
  'src/preload/index.js',
  'src/renderer/views.js',
  'src/renderer/chrome.js',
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

function fileMarkerComment(relPath) {
  if (relPath.endsWith('.html')) return `<!-- File: ${relPath} -->`;
  if (relPath.endsWith('.css')) return `/* File: ${relPath} */`;
  if (relPath.endsWith('.ps1')) return `# File: ${relPath}`;
  return `// File: ${relPath}`;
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

    allLines.push(fileMarkerComment(relPath));
    allLines.push(...nonEmpty);
    fileStats.push({ relPath, rawCount: rawLines.length, effectiveCount: nonEmpty.length });
  }

  return { allLines, fileStats };
}

function paginateLines(lines) {
  const totalPages = Math.ceil(lines.length / LINES_PER_PAGE);
  const pages = [];
  for (let i = 0; i < totalPages; i++) {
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
    const codeText = pageLines.map(escapeHtml).join('\n');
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
    .toolbar button { background: #2563eb; color: #fff; border: none; border-radius: 6px; padding: 6px 14px; font-weight: 600; cursor: pointer; }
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

> 说明：本文件由脚本根据当前源码统计生成，供在中国版权保护中心填报计算机软件著作权登记申请表与整理《用户操作说明书》时核对参数。

## 一、登记申请表核心字段参考

| 填报项 | 建议填写内容 |
| --- | --- |
| **软件全称** | ${APP_NAME} |
| **软件简称** | ${APP_SHORT_NAME} |
| **版本号** | ${APP_VERSION} |
| **权利取得方式** | 原始取得 |
| **开发方式** | ${APP_DEVELOPER_MODE} |
| **发表状态** | 按实际情况选择 |
| **硬件环境** | 处理器 2.0 GHz 及以上、内存 4 GB 及以上、可用磁盘空间 500 MB 及以上 |
| **软件环境（运行环境）** | macOS 12.0 及以上 或 Windows 10/11（64 位） |
| **编程语言** | JavaScript、HTML、CSS、Swift、PowerShell |
| **源程序量** | ${allLines.length} 行（核心源码有效非空行，共 ${totalSourcePages} 页；本次生成鉴别材料 ${selectedCount} 页，策略：${mode === 'full' ? '全量提交' : '前 30 页 + 后 30 页'}） |
| **主要功能和技术特点** | 提供基于全局快捷键与分栏工作台的本地长文本与富文本转档功能；内置多轮对话分段识别、CommonMark 表格与代码块解析、离线数学与化学公式渲染、本地敏感信息脱敏（含银行卡 Luhn 校验）、富文本 HTML 白名单净化与 SSRF 防护图片内联、零依赖 OOXML Word (.docx) 双向读写及多文件合并导出模块；全流程本地离线运行，支持导出 PDF、Word (.docx)、长图 PNG、离线 HTML、Markdown 与 UTF-8 BOM TXT 文件。 |

---

## 二、《软件用户操作说明书》章节与截图清单（建议 12～20 页）

> **注意**：说明书页眉统一使用 \`${APP_DISPLAY_TITLE}\`，截图中显示的软件名称与版本号需与登记表一致，避免出现第三方商标或真实个人敏感信息。

1. **第一章 引言**
   - 1.1 编写目的与功能定位
   - 1.2 软件名称（${APP_NAME}）、简称（${APP_SHORT_NAME}）及版本（${APP_VERSION}）
   - 1.3 运行环境与启动方式
2. **第二章 软件模块结构与主界面**
   - 模块结构说明（工作台、排版与脱敏、批量合订、历史记录、设置与诊断）
   - 【截图 1】主界面工作台全貌（展示顶栏名称 \`${APP_DISPLAY_TITLE}\`、快捷键与左侧导航栏）
3. **第三章 工作台编辑、实时预览与成稿精修**
   - 3.1 文本粘贴、富文本表格保留、本地文档（含 \`.docx\`）与图片拖拽导入
   - 3.2 右侧实时成稿预览、单篇文档信息设置与成稿直接精修
   - 3.3 导出并打开、另存为及生成并复制
   - 【截图 2】载入对话示例时的双栏预览与脱敏效果
   - 【截图 3】载入公式或宽表报告示例时的预览效果
   - 【截图 4】开启“精修成稿”工具条时的编辑状态截图
4. **第四章 排版主题、场景模板与隐私脱敏**
   - 4.1 内置场景模板切换与自定义模板保存
   - 4.2 8 套文档排版主题、字号行距、页边距、自动目录与平铺水印设置
   - 4.3 隐私脱敏识别项开关与自定义替换词表
   - 【截图 5】“排版与脱敏”配置页截图
5. **第五章 多文件批量转档与合订本合并**
   - 5.1 添加多个本地文档并调整队列顺序
   - 5.2 逐个独立输出与合并生成单份带目录合订本
   - 【截图 6】“批量合订”执行结果列表截图
6. **第六章 历史记录回填与数据统计**
   - 6.1 累计转档次数、字数、现存文件与格式分布统计
   - 6.2 历史检索筛选、载入二次改稿覆盖原文件、复制与打开
   - 【截图 7】“历史记录”页面截图
7. **第七章 系统设置、托盘菜单与运行环境诊断**
   - 7.1 全局热键配置、剪贴板长文提醒、自动粘贴与导出目录管理
   - 7.2 系统托盘/菜单栏常驻菜单
   - 7.3 运行环境与权限诊断检查
   - 【截图 8】“设置与关于”页面中的环境诊断区域截图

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
