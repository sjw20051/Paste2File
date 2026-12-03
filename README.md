<p align="center">
  <img src="assets/icon.png" width="92" height="92" alt="秒贴长文智能转档软件图标" />
</p>

<h1 align="center">秒贴 · 长文智能转档软件（V1.0）</h1>

<p align="center">
  把剪贴板或本地长文本、富文本表格、对话记录与多图，一键排版并离线转为<br />
  <b>PDF · Word (.docx) · 高清长图 PNG · HTML · Markdown (.md) · TXT</b> 专业文档
</p>

<p align="center">
  <b>100% 本地离线处理 · 零第三方运行时依赖 · 原生浅色/深色外观 · 支持 macOS 与 Windows</b>
</p>

<p align="center">
  <a href="#界面预览">界面预览</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#核心能力">核心能力</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#快速开始">快速开始</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#项目结构">项目结构</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://github.com/sjw20051/Paste2File/releases">下载发行版</a>
</p>

---

## 简介

在日常办公、科研整理与即时通讯协作中，直接粘贴长篇报告、AI 对话、网页表格或实验记录往往会造成排版错乱、刷屏难读或敏感信息外泄。

**秒贴长文智能转档软件（简称「秒贴」）** 是一款注重速度、排版质感与数据隐私的跨平台桌面文档工具：

- **即贴即转，无缝发送**：普通复制粘贴完全不受影响；按下全局快捷键（默认 `Command+Shift+V` / `Ctrl+Shift+V`），自动将剪贴板内容排版生成文件并写入系统文件剪贴板，可在任意聊天软件、邮件或网盘中直接粘贴发送。
- **实时预览，所见即所得**：采用无界分栏工作台，左侧编辑或拖入文档/图片，右侧实时呈现分页、脱敏、主题与水印效果。
- **全本地零依赖引擎**：`dependencies: {}`，核心 Markdown/HTML 解析、隐私脱敏、离线公式排版与原生 OOXML Word (`.docx`) 打包全部在本地纯代码完成，文本与图片绝不上传任何云端服务器。

---

## 界面预览

### 主工作台（浅色模式 · 实时分栏预览与隐私脱敏）

<p align="center">
  <img src="screenshots/workspace-light.png" width="100%" alt="秒贴长文智能转档软件浅色模式工作台" />
</p>

### 深色模式、主题速换与成稿精修

<table>
  <tr>
    <td width="50%" align="center">
      <img src="screenshots/workspace-dark.png" width="100%" alt="秒贴深色模式主界面" /><br />
      <sub>原生深色模式（支持跟随系统 / 浅色 / 深色切换）</sub>
    </td>
    <td width="50%" align="center">
      <img src="screenshots/templates-light.png" width="100%" alt="8 套纸张主题切换浮层与瑞士网格成稿" /><br />
      <sub>8 套纸张排版主题快速切换（实时同步右侧预览）</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="screenshots/visual-edit-light.png" width="100%" alt="右侧成稿精修模式与格式化工具条" /><br />
      <sub>右侧「精修成稿」直接改字改表 + 历史文档覆盖更新 + 默认简洁版面</sub>
    </td>
  </tr>
</table>

---

## 核心能力

### 1. 六种主流格式，一键本地输出
| 输出格式 | 适用场景 | 实现细节 |
| --- | --- | --- |
| **PDF (`.pdf`)** | 移动端阅读、正式汇报、归档打印 | 手机窄幅版 / A4 版切换，支持横/竖版、页边距、页码位置、原生页眉防首页重复与长表格跨页表头重复 |
| **Word (`.docx`)** | 二次编辑、论文与公文提交 | 纯 Node.js 零依赖 OOXML 构建器，写入原生 `Heading1–Heading4` 大纲级别，支持页眉页脚动态页码、公式上下标、脚注尾注与内嵌图注 |
| **长图 PNG (`.png`)** | 手机聊天直发、社交分享 | 2x 高清长图，遵循页边距配置且保留完整图片高度、纸张底色、表格、公式与水印；超长页面自动按高度分段导出 |
| **HTML (`.html`)** | 独立离线网页分享与归档 | 内联样式与 Base64 图像，单文件免联网直接打开 |
| **Markdown (`.md`)** | 知识库沉淀、笔记迁移 | 内置 HTML → GFM Markdown 反向清洗，保留表格与层级结构 |
| **TXT (`.txt`)** | 轻量纯文本存档 | 自动写入 UTF-8 BOM 与 CRLF 换行，兼容老版记事本 |

### 2. 结构识别与离线公式解析
- **多轮对话与标题去重**：自动识别 `我：`、`AI：`、`User:`、聊天时间戳等结构并分段渲染；正文首行 `# 标题` 与版头重合时自动去重，普通长段落按首句截断标题。
- **简洁版面默认优先 + 按需附加信息**：默认隐藏生成时间、字数统计与版式标签，底部保留「秒贴」落款；需要归档元信息时，点击预览栏 **`+ 附加信息`** 即可切换显隐。
- **扩展 Markdown & 离线数学/化学公式**：支持表格（表内绝对值 `$|\Delta\Delta G|$` / 转义 `\|` 不拆列）、代码块、任务清单（`- [x]`）、高亮（`==...==`）、删除线（`~~...~~`）、脚注（`[^1]`），以及零依赖离线公式解析——支持嵌套分数（`\frac{\Delta G^{\ddagger}}{RT}`）、`\ln/\log/\exp`、`\left/\right`、`\(...\)` / `\[...\]`、化学式 `\ce{Fe^3+ + 3OH- -> Fe(OH)3}` 与反应条件箭头 `\xrightarrow{...}`。
- **富文本表格与图注**：从网页或电子表格复制的富文本保留合并单元格；支持拖入多张本地图片、调整顺序并填写图注。

### 3. 本地隐私脱敏（预览与导出同步）
- 支持对 **手机号（含短横线/空格分段格式）、18 位身份证号、邮箱地址、银行卡号（含 Luhn 模 10 校验，避免误伤普通订单号）、IPv4、常见 API Key / Token** 及**自定义词表**（`原词=>替换词`）本地打码。
- 处理 HTML 时仅作用于文本节点，不破坏标签属性或内联 Base64 图片数据，右侧预览、成稿精修与全部导出格式保持一致。

### 4. 文档主题、模板与水印
- **8 套纸张排版主题**：**苹果简报、象牙出版物、瑞士网格、正式公文、墨玉书卷、暖杏手账、极简工程、黑白印刷**——标题、分割线、公式块、表格与待办项跟随当前纸张主题色板切换。
- **顶栏主题快速切换**：点击顶栏配置胶囊可直接切换主题并对比右侧成稿效果。
- **内置与自定义模板**：内置移动端对话卡片、Word 可编辑公文、横向 A4 宽表、学术文献公式笔记、Markdown 归档与离线网页包 6 套预设，支持将当前参数另存为个人模板。
- **自动目录与平铺水印**：检测到多个章节标题时自动插入目录（TOC）；支持自定义页眉、斜向平铺水印与多种文件命名规则。

### 5. 成稿直接精修、快照恢复与批量合订
- **右侧成稿直接精修**：开启「精修成稿」后可直接在右侧预览页上修改标题、正文与表格单元格，提供加粗、斜体、下划线、删除线、高亮、`H2`/`H3`、对齐、引用与分割线工具条，导出时经白名单净化后按终稿输出。
- **单篇文档信息设置**：点击「文档信息」可单独调整当前文档的主标题、副标题/署名、单篇页眉与水印，不影响全局默认配置。
- **导出目录与另存为**：支持在设置页更改默认保存目录（默认永久保留，不自动清理）；底部提供 **「导出并打开」「另存为…」「生成并复制」** 三个操作入口。
- **历史改稿覆盖 & `.docx` 导入**：支持从历史记录回填原文并直接覆盖更新原文件（带目录边界校验）；支持导入本地 `.docx` 文件并还原标题、表格、粗斜体与上下标。
- **快照恢复与命令面板**：清空或修改左侧覆盖掉精修稿/富文本表格时自动留存一次快照供恢复；侧栏支持悬停展开与固定，按 `⌘K` / `Ctrl+K` 可呼出全局命令框检索指令、模板与历史记录；支持多文件批量转档与合并输出单份合订本。

---

## 快速开始

### 方式一：下载安装包（推荐）

前往 [Releases 页面](https://github.com/sjw20051/Paste2File/releases) 获取对应系统的桌面端安装包：

| 操作系统 | 安装包命名 | 使用方式 |
| --- | --- | --- |
| **macOS（Apple Silicon M1–M4）** | `MiaoTie-1.0.0-mac-arm64.zip` | 解压后打开 `秒贴长文智能转档软件.app` |
| **macOS（Intel 芯片）** | `MiaoTie-1.0.0-mac-x64.zip` | 解压后打开 `秒贴长文智能转档软件.app` |
| **Windows（绿色便携版）** | `MiaoTie-1.0.0-win-portable-x64.exe` | 双击直接运行，无需安装 |
| **Windows（安装向导版）** | `MiaoTie-1.0.0-win-setup-x64.exe` | 按向导完成安装即可 |

> **macOS 提示**：首次启用「全局快捷键自动粘贴」时，按界面指引在「系统设置 → 隐私与安全性 → 辅助功能」中授权一次即可；如仅使用主界面手动导出与复制，无需额外权限。

### 方式二：从源码运行与打包

环境要求：**Node.js 18+**（macOS 如需编译原生剪贴板工具需安装 Xcode Command Line Tools）。

```bash
# 1. 克隆仓库并安装开发依赖
git clone https://github.com/sjw20051/Paste2File.git
cd Paste2File
npm install

# 2. macOS 编译通用原生剪贴板辅助工具（arm64 + x86_64）
npm run build:mac-helper

# 3. 启动桌面应用
npm start
```

常用开发与构建命令：

```bash
npm test                  # JS 语法检查 + 分模块单元与安全测试套件
npm run check             # 仅运行 JS 语法检查
npm run generate:icons    # 重新生成 macOS / Windows 应用图标与托盘图标
npm run build:mac:local   # 本地打包未签名 macOS .app
npm run build:mac         # 打包 macOS 发行版（arm64 + x64）
npm run build:win         # 打包 Windows 便携版与安装版（或运行 build-win.bat）
```

---

## 移动端与网页版子工程

除桌面端外，仓库中还包含以下独立子模块：

- **离线网页版（PWA）**：位于 [`docs/`](docs/)，部署于 [GitHub Pages](https://sjw20051.github.io/Paste2File/)，手机浏览器打开即可本地转 PDF/TXT。
- **iOS 快捷指令**：位于 [`mobile/ios-shortcut/`](mobile/ios-shortcut/README.md)，支持绑定「轻点背面两下」快速触发。
- **Android 原生工程**：位于 [`mobile/android/`](mobile/android/)，支持下拉磁贴与系统选中文字菜单。

---

## 项目结构

```text
├── src/
│   ├── main/
│   │   ├── parser/           # Markdown/化学公式语法解析、对话识别、HTML 净化与转 MD、.docx 解析、本地脱敏
│   │   ├── export/           # 6 格式导出调度、OOXML Word 构建器、HTML/PDF 模板与外部图片安全内联
│   │   ├── platform/         # macOS / Windows 系统剪贴板与自动粘贴桥接
│   │   ├── clipboardWatcher.js # 剪贴板长文监测
│   │   ├── diagnostics.js    # 运行环境与权限诊断
│   │   └── store.js / ipc.js # 本地配置/历史持久化与 IPC 边界校验
│   ├── preload/              # 沙箱预加载桥接层
│   └── renderer/             # 桌面端前端界面（dom.js / views.js / chrome.js / app.js / sample.js）
├── native/                   # macOS Swift 剪贴板工具 & Windows PowerShell STA 脚本
├── scripts/                  # 图标生成、语法检查、原生编译与软著材料导出脚本
├── tests/                    # 分模块单元测试（parser / security / export / store）与 E2E 测试
├── screenshots/              # 界面截图
├── docs/                     # 移动端离线 PWA 网页版
└── mobile/                   # iOS 快捷指令 & Android 原生工程
```

---

## 许可协议

详见仓库根目录的 [LICENSE](LICENSE) 文件。
