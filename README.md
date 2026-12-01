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

### 深色模式 & 排版与脱敏配置

<table>
  <tr>
    <td width="50%" align="center">
      <img src="screenshots/workspace-dark.png" width="100%" alt="秒贴深色模式主界面" /><br />
      <sub>原生深色模式（支持跟随系统 / 浅色 / 深色切换）</sub>
    </td>
    <td width="50%" align="center">
      <img src="screenshots/templates-light.png" width="100%" alt="8 套实体纸张毛玻璃主题速换浮层与瑞士网格成稿" /><br />
      <sub>Apple 毛玻璃 8 套实体纸张主题速换浮层（实时同步预览）</sub>
    </td>
  </tr>
</table>

---

## 核心能力

### 1. 六种主流格式，一键本地输出
| 输出格式 | 适用场景 | 引擎亮点 |
| --- | --- | --- |
| **PDF (`.pdf`)** | 移动端阅读、正式汇报、归档打印 | 手机长图版 / A4 版自由切换，支持横/竖版、精细页边距、页码位置与长表格跨页表头重复 |
| **Word (`.docx`)** | 二次编辑、论文与公文提交 | 纯 Node.js 自研零依赖 OOXML 引擎，支持原生页眉页脚页码、公式上下标、脚注尾注、代码块底纹、跨页表格与内嵌图注 |
| **长图 PNG (`.png`)** | 手机聊天直发、朋友圈/社交分享 | 2x 高清无损长图，完整保留主题、表格、公式、脱敏与水印；超长文自动优雅分段防溢出 |
| **HTML (`.html`)** | 独立离线网页分享与归档 | 内联样式与 Base64 图像，单文件免联网直接打开 |
| **Markdown (`.md`)** | 知识库沉淀、笔记迁移 | 内置 HTML → GFM Markdown 反向清洗引擎，保留表格与层级结构 |
| **TXT (`.txt`)** | 极致轻量纯文本存档 | 自动 UTF-8 BOM 与跨平台换行规范，兼容 Windows 记事本 |

### 2. 智能结构识别与增强排版
- **多轮对话自动识别**：自动识别 `我：`、`AI：`、`User:`、聊天时间戳等结构，渲染为清晰易读的对话气泡。
- **增强 Markdown & 离线公式**：支持表格、代码块、任务清单（`- [x]`）、高亮（`==...==`）、删除线（`~~...~~`）、脚注（`[^1]`）、化学上下标（`H~2~O`、`ΔΔG^‡^`）以及纯离线 LaTeX 数学公式（`$...$`、`$$...$$`）。
- **富文本表格与图注**：从网页、表格或文档复制的富文本保留合并单元格与层级；支持全窗口拖拽多图、自由调整图片顺序并为每张图添加图注。

### 3. 隐私安全脱敏（导出前自动打码）
- 一键开启本地隐私脱敏，支持 **手机号、18 位身份证号、邮箱地址、银行卡号、IPv4、API Key / Token** 以及**自定义替换词典**（`原词=>替换词`）。
- 采用安全圆点掩码（`•`）并仅作用于文本节点，不破坏 Markdown 语法、HTML 标签结构或内联图片 Data URI，实时预览与最终导出完全一致。

### 4. 8 套实体出版级文档主题、模板与专业修饰
- **8 套去模板化实体纸张主题**：**苹果简报、象牙出版物、瑞士网格、正式公文、墨玉书卷、暖杏手账、极简工程、黑白印刷**——每套拥有独立纸张底色、出版级版头结构（报刊双细线/瑞士朱红左杠/藏青双底线等）与字体气质，彻底告别千篇一律的渐变顶卡。
- **工作台毛玻璃速换浮层**：点击顶栏配置胶囊原地弹出 8 套实体纸张微缩卡片，边看右侧成稿边一键秒换。
- **6 大内置场景模板**：支持移动端对话卡片、Word 可编辑公文、横向 A4 宽表、学术文献公式笔记、纯净 Markdown 归档与离线网页包，并支持保存个人自定义模板。
- **自动目录与安全水印**：长文档自动抽取标题生成可点击目录（TOC）；支持自定义斜纹防泄露水印与多种智能文件命名规则。

### 5. Apple 毛玻璃交互、⌘K 命令面板与批量合订
- **左侧毛玻璃悬浮伸缩轨 × Dock 弹性微缩放**：平时收窄为 64px 深色磨砂图标轨，鼠标移入丝滑悬浮展开（绝不挤压右侧画布），划过图标呈 macOS Dock 邻近弹性微缩放，并支持一键图钉固定。
- **`⌘K` 全局命令检索面板**：随时按 `⌘K` / `Ctrl+K` 呼出 Apple Liquid Glass 毛玻璃命令框，键盘一键检索并切换 6 种格式、8 套主题、场景模板或历史文档。
- **防丢草稿 & 临时自定义文件名**：编辑内容与文件名自动防抖缓存，误关不丢字；支持导出前临时微调文件名（留空照常自动智能命名）。
- **可拖拽分栏 & 预览缩放 & `+ 插入`**：左右分栏细线支持拖拽调宽（双击复位），右侧悬浮毛玻璃工具条支持 `适应 / 100% / 125%` 缩放，编辑器顶部提供默认收起的极简 Markdown 语法快捷插入。
- **历史记录一键回填继续编辑**：保留最近 100 条转档记录与轻量化原文快照，随时一键载回工作台修改再导，内置 6 格式统计与 5 项运行环境自检报告。
- **批量转档 & 合订本模式 & 剪贴板守卫**：一次拖入多份文档即可批量输出或合并为带总目录的完整合订本；可选开启剪贴板长文守卫，复制长文/网页表格自动提醒。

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

常用研发与构建命令：

```bash
npm test                  # 语法校验（35 个 JS 文件）+ 21 项核心单元测试
npm run check             # 仅运行语法与规范检查
npm run generate:icons    # 重新生成 macOS / Windows 应用图标与托盘图标
npm run build:mac:local   # 本地快速打包未签名 macOS .app
npm run build:mac         # 打包 macOS 发行版（arm64 + x64）
npm run build:win         # 打包 Windows 便携版与安装版（或运行 build-win.bat）
```

---

## 移动端与轻量扩展（附带子模块）

除旗舰桌面端外，仓库中还保留以下轻量移动端扩展组件：

- **离线网页版（PWA）**：位于 [`docs/`](docs/)，部署于 [GitHub Pages](https://sjw20051.github.io/Paste2File/)，手机浏览器打开即可本地转 PDF/TXT。
- **iOS 快捷指令**：位于 [`mobile/ios-shortcut/`](mobile/ios-shortcut/README.md)，支持绑定「轻点背面两下」快速触发。
- **Android 原生工程**：位于 [`mobile/android/`](mobile/android/)，支持下拉磁贴与系统选中文字菜单。

---

## 项目结构

```text
├── src/
│   ├── main/
│   │   ├── parser/           # Markdown/公式解析、对话识别、HTML 净化与转 MD、隐私脱敏、结构分析
│   │   ├── export/           # 5 格式导出调度、原生 Word(.docx) 构建器、HTML/PDF 排版模板与图片内联
│   │   ├── platform/         # macOS / Windows 系统剪贴板与快捷键桥接
│   │   ├── clipboardWatcher.js # 后台剪贴板长文守卫
│   │   ├── diagnostics.js    # 运行环境与权限自检报告
│   │   └── store.js / ipc.js # 本地持久化存储、模板/历史管理与安全 IPC 通信
│   ├── preload/              # 沙箱安全预加载桥接层（含拖拽文件路径解析）
│   └── renderer/             # 无界苹果原生风格桌面界面（浅色/深色主题、实时预览与批量合订）
├── native/                   # macOS Swift 原生剪贴板助手 & Windows PowerShell 桥接脚本
├── scripts/                  # 图标生成、代码检查、原生编译与文档导出脚本
├── tests/                    # 单元测试套件与 Electron 端到端集成测试
├── screenshots/              # README 展示用实机高清截图
├── docs/                     # 移动端离线 PWA 网页版
└── mobile/                   # iOS 快捷指令 & Android 原生工程
```

---

## 许可协议

详见仓库根目录的 [LICENSE](LICENSE) 文件。
