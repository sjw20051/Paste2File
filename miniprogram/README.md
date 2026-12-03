# 秒贴微信小程序（离线 MVP）

100% 本地离线运行、零服务器依赖的微信小程序版本，直接复用仓库共享内核 [`packages/core/`](../packages/core/)。

## 核心能力

- **五大格式本地离线导出**：PDF (`.pdf`)、原生 Word (`.docx`)、高清长图 (`.png`)、Markdown (`.md`)、防乱码 TXT (`.txt`)
- **微信原生输入/分享闭环**：支持 `wx.getClipboardData` 一键粘贴、`wx.chooseMessageFile` 导入微信聊天文件、`wx.chooseMedia` 添加多图及图注；生成后通过 `wx.shareFileMessage` / `wx.showShareImageMenu` 直接发给微信好友
- **智能识别与隐私脱敏**：自动识别多轮对话、Markdown 表格与离线数学/化学公式；支持 8 套纸张主题、斜纹水印与 6 类敏感信息本地脱敏（含 Luhn 银行卡校验与自定义词典）

## 在微信开发者工具中运行

1. 如修改过 [`packages/core/`](../packages/core/) 中的共享模块，先在仓库根目录执行同步：
   ```bash
   npm run sync:mp
   ```
2. 打开 **微信开发者工具** → 选择「导入项目」→ 目录选择本仓库的 `miniprogram/`。
3. 将 `project.config.json` 中的 `appid` 替换为你的正式微信小程序 AppID（本地预览可先用测试号）。
4. 点击「真机调试」或「预览」扫码体验转发文件流程（`wx.shareFileMessage` 需在真机微信中验证）。

## 提审与合规清单

- **小程序 ICP 备案**：登录 `mp.weixin.qq.com` 提交个人或企业主体备案（无需购买服务器和域名）。
- **服务类目**：建议选择「工具 → 办公」或「效率」。
- **用户隐私保护指引**：在微信公众平台后台声明以下接口用途：
  - 剪切板（用于一键粘贴待转换的长文本）
  - 选中的照片/视频与聊天文件（用于导入图片或文档转档）
  - 保存到相册（用于长图保存）
