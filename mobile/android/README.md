# Paste2File · 安卓原生 App

采用原生 Kotlin + Android SDK 内置矢量 PDF 引擎（`android.graphics.pdf.PdfDocument`）开发，体积小、转换快、文字清晰可选中复制，100% 离线本地运行。

## 支持的 4 种触发方式
1. **App 内一键转换**：打开 App 点击「读取剪贴板并一键发微信」。
2. **下拉状态栏快捷开关（Quick Settings Tile）**：下拉通知栏点编辑，把「长文转文件」拖到快捷面板；以后复制完长对话下拉点一下，立即转文件并弹出微信分享页。
3. **长按选中文字菜单**：在浏览器、备忘录、AI App 里长按选中大段文字，在弹出操作条里点「转文件发微信」。
4. **系统分享菜单**：在其他 App 点击「分享」→ 选择「Paste2File 长文转文件」。

## 本地自行编译
需要 JDK 17、Android SDK 34 与 Gradle 8.7+：
```bash
cd mobile/android
gradle testDebugUnitTest
gradle assembleRelease
```
编译产物位于 `app/build/outputs/apk/release/app-release.apk`。
