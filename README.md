<p align="center">
  <img src="assets/icon.png" width="88" height="88" alt="Paste2File Icon" />
</p>

<h1 align="center">Paste2File · 长文转文件助手（全平台版）</h1>

<p align="center">
  把复制的大段对话、AI 回答或长文章，一键转成排版清爽的 <b>PDF</b> 或极简 <b>TXT</b> 小文件发给微信好友。<br />
  <b>支持 Mac · Windows · iPhone · 安卓 · 手机免安装网页版 · 不修改微信本体 · 零封号风险</b>
</p>

<p align="center">
  <a href="https://sjw20051.github.io/Paste2File/"><b>📱 手机免安装网页版（打开即用）</b></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="https://github.com/sjw20051/Paste2File/releases"><b>📦 下载 Mac / Windows / 安卓 / iPhone 包</b></a>
</p>

---

## 为什么做这个工具？

日常在微信里转发大段 AI 对话、会议纪要或长文章时，直接粘贴会出现超长聊天框刷屏，对方在手机上很难阅读。

**Paste2File** 完全在系统/本地层工作，**绝不修改或入侵微信软件**：
- **电脑端（Mac & Windows）**：普通 `Command+V / Ctrl+V` 完全不受影响；需要转文件时按专属快捷键（默认 `Command+Shift+V` / `Ctrl+Shift+V`），瞬间把剪贴板长文、**网页/Word/Excel 表格、图文混排或截图**保留原格式打包成精美 PDF 或 TXT，直接以文件形式粘进微信聊天框，回车即发！
- **手机端（iPhone & 安卓）**：支持免安装离线网页版（PWA，支持表格绘制与贴图/选图合成 PDF）、iPhone「轻点背面两下」极速快捷指令（含图文表格保真版），以及安卓原生 App（下拉状态栏快捷开关 + 选中文字菜单 + 矢量表格与图片转 PDF）！

> 除了微信，在**飞书、钉钉、QQ、Slack、邮件**等任何支持发送文件的软件里也同样通用。

---

## 生成效果预览（手机微信易读 PDF）

自动识别多轮对话气泡（如 `我：` / `AI：` / `User:` / 聊天记录时间戳），支持标题、列表、引用与代码块排版，在手机微信点开无需放大就能舒适阅读：

<p align="center">
  <img src="assets/preview-pdf.png" width="380" alt="Paste2File 生成的对话 PDF 预览" />
</p>

---

## 全平台快速上手

### 1. 手机免安装网页版（iPhone & 安卓通用，零门槛）
* 直接用手机浏览器打开：**https://sjw20051.github.io/Paste2File/**
* 支持离线使用（PWA），iPhone Safari / 安卓 Chrome 点「添加到主屏幕」即可像原生 App 一样使用；
* **100% 本地转换，文字绝不上传服务器**，生成后自动调起手机系统分享发给微信好友。

### 2. iPhone 极速快捷指令（敲两下手机背面触发）
* 从 [Releases 页面](https://github.com/sjw20051/Paste2File/releases) 或 [`mobile/ios-shortcut/`](mobile/ios-shortcut/README.md) 下载苹果官方签名的 **`Paste2File-PDF.shortcut`**（或 `Paste2File-TXT.shortcut`）；
* 在 iPhone「设置 → 辅助功能 → 触控 → 轻点背面 → 轻点两下」绑定该快捷指令，以后复制长文后**敲两下手机背面**即可秒转文件发微信！

### 3. 安卓原生 App（`.apk` 安装包）
* 从 [Releases 页面](https://github.com/sjw20051/Paste2File/releases) 下载 **`Paste2File-*-android.apk`** 安装；
* 采用安卓原生矢量 PDF 引擎，生成文件小、中文字体清晰可选中复制，支持 3 种快捷触发：
  1. App 内一键「读取剪贴板并一键发微信」；
  2. 下拉通知栏快捷磁贴 **「长文转文件」**；
  3. 任意 App 内长按选中文字 → 弹出菜单点 **「转文件发微信」**！

### 4. 电脑端（Mac & Windows）
前往 [Releases 页面](https://github.com/sjw20051/Paste2File/releases) 下载对应版本：

| 电脑系统 | 下载文件 | 使用方式 |
| --- | --- | --- |
| **Mac（苹果芯片 M1/M2/M3/M4）** | `Paste2File-*-mac-arm64.zip` | 解压后双击 `Paste2File.app` |
| **Mac（Intel 芯片）** | `Paste2File-*-mac-x64.zip` | 解压后双击 `Paste2File.app` |
| **Windows（绿色免安装版）** | `Paste2File-*-win-portable-x64.exe` | 双击直接运行 |
| **Windows（安装版）** | `Paste2File-*-win-setup-x64.exe` | 按向导安装即可 |

> **Mac 首次使用提示**：如提示“无法验证开发者”，右键 `Paste2File.app` → 选择「打开」即可；在主界面开启一次系统「辅助功能」权限即可按一下 `Command+Shift+V` 全自动粘贴进微信。

---

## 目录结构

```text
├── src/                    # Mac & Windows 桌面端源码（Electron）
├── native/                 # Mac 原生 Swift 剪贴板工具 & Windows PowerShell 桥接
├── docs/                   # 手机免安装网页版（PWA，部署于 GitHub Pages）
├── mobile/
│   ├── ios-shortcut/       # iPhone 签名快捷指令 (.shortcut) 与配置指南
│   └── android/            # 安卓原生 Kotlin App 工程（矢量 PDF + 磁贴 + 选中菜单）
├── tests/                  # 单元测试与端到端 PDF 测试
└── .github/workflows/      # GitHub Actions 全平台自动测试、打包与发布
```

---

## 本地开发命令

```bash
npm install                 # 安装桌面端依赖
npm run build:mac-helper    # Mac 端编译原生剪贴板小工具
npm start                   # 启动桌面端开发模式
npm test                    # 运行单元测试与平台剪贴板检查
npm run build:mac           # 打包 Mac 版（x64 + arm64）
npm run build:win           # 在 Windows 上打包 .exe（或双击 build-win.bat）
```

---

## 开源协议

本项目基于 [GNU General Public License v3.0 (GPLv3)](LICENSE) 开源：欢迎免费使用、学习与贡献代码；任何基于本项目的修改与再分发需遵循相同开源协议并公开源码。
