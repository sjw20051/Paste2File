<p align="center">
  <img src="assets/icon.png" width="88" height="88" alt="Paste2File Icon" />
</p>

<h1 align="center">Paste2File · 长文转文件助手</h1>

<p align="center">
  把复制的大段对话、AI 回答或长文章，一键转成排版清爽的 <b>PDF</b> 或极简 <b>TXT</b> 小文件，直接粘贴发送给微信好友。<br />
  <b>支持 Mac &amp; Windows · 不修改微信本体 · 零封号风险 · 不干扰正常粘贴</b>
</p>

<p align="center">
  <a href="https://github.com/sjw20051/Paste2File/releases"><b>👉 前往 Releases 下载成品安装包</b></a>
</p>

---

## 为什么做这个工具？

日常在微信里转发大段 AI 对话、会议纪要或长文章时，直接粘贴会出现超长聊天框刷屏，对方在手机上很难阅读。

**Paste2File** 在系统层工作，完全不入侵、不修改微信程序：
1. 你平时照常复制文字，普通的 `Command + V` / `Ctrl + V` **完全不受影响**；
2. 需要把大段文字变成小文件发给别人时，在微信输入框按下**专属快捷键**（Mac 默认 `Command + Shift + V`，Windows 默认 `Ctrl + Shift + V`）；
3. 工具瞬间把剪贴板文字排版成精美 **PDF**（或纯文本 **TXT**），自动提取开头文字起好文件名，并把**文件**放进剪贴板自动贴进微信聊天框，你按一下回车就能发送！

> 除了微信，在**飞书、钉钉、QQ、Slack、邮件**等任何支持粘贴文件的软件里也同样通用。

---

## 生成效果预览（手机微信易读 PDF）

自动识别多轮对话气泡（如 `我：` / `AI：` / `User:` / 聊天记录时间戳），支持标题、列表、引用与代码块排版，在手机微信点开无需放大就能舒适阅读：

<p align="center">
  <img src="assets/preview-pdf.png" width="380" alt="Paste2File 生成的对话 PDF 预览" />
</p>

---

## 核心特性

- **不干扰日常粘贴**：只响应专属快捷键（支持在设置里切换 4 组防冲突快捷键）。
- **双格式一键切换**：
  - **PDF（默认推荐）**：提供「手机易读版」和「标准 A4 版」，自动识别对话气泡与 Markdown 格式，中文排版清晰无乱码。
  - **TXT（纯文本）**：自动带 UTF-8 BOM 防乱码，体积极小，方便对方全选复制文字。
- **智能起名**：自动截取开头有意义的文字生成易懂的文件名（如 `关于周末出行的安排_1127_1430.pdf`）。
- **常驻菜单栏 / 系统托盘**：关闭窗口后在后台静默待命，支持历史记录一键重复制、按天数自动清理过期临时文件、开机自启。

---

## 下载与使用

直接前往 [Releases 页面](https://github.com/sjw20051/Paste2File/releases) 下载对应版本：

| 电脑系统 | 下载文件 | 使用方式 |
| --- | --- | --- |
| **Mac（苹果芯片 M1/M2/M3/M4）** | `Paste2File-*-mac-arm64.zip` | 解压后双击 `Paste2File.app` |
| **Mac（Intel 芯片）** | `Paste2File-*-mac-x64.zip` | 解压后双击 `Paste2File.app` |
| **Windows（绿色免安装版）** | `Paste2File-*-win-portable-x64.exe` | 双击直接运行 |
| **Windows（安装版）** | `Paste2File-*-win-setup-x64.exe` | 按向导安装即可 |

### Mac 首次使用提示

1. **绕过未签名提示**：如系统提示“无法验证开发者”，请**右键点击 `Paste2File.app` → 选择「打开」**（或在系统设置 → 隐私与安全性中点「仍要打开」）。
2. **开启全自动粘贴（可选）**：
   - 未开启权限时：按 `Command + Shift + V` 会把生成好的文件放进剪贴板，再按一次 `Command + V` 即可粘贴进微信。
   - 在软件顶部提示条点「去开启权限」，到 **系统设置 → 隐私与安全性 → 辅助功能** 中勾选 `Paste2File`，之后按一次 `Command + Shift + V` 就会自动贴进聊天框。

---

## 本地开发与自行打包

需要 Node.js 18+（Mac 端编译原生剪贴板辅助工具需要系统自带的 Xcode Command Line Tools）：

```bash
npm install          # 安装依赖
npm run build:mac-helper  # Mac 端首次运行前编译原生剪贴板小工具
npm start            # 启动开发版
npm test             # 运行单元测试与平台剪贴板检查
npm run build:mac    # 打包 Mac 版（x64 + arm64）
npm run build:win    # 在 Windows 上打包 .exe（也可直接双击 build-win.bat）
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
