@echo off
chcp 65001 >nul
echo ============================================
echo   秒贴长文智能转档软件 V1.0 - Windows 一键打包脚本
echo ============================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [错误] 未检测到 Node.js，请先前往 https://nodejs.org 安装 LTS 版本后再运行。
  pause
  exit /b 1
)

set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/

echo [1/2] 正在安装依赖...
call npm install
if %errorlevel% neq 0 (
  echo [错误] 依赖安装失败。
  pause
  exit /b 1
)

echo [2/2] 正在打包 Windows 绿色版与安装版 (.exe)...
call npm run build:win
if %errorlevel% neq 0 (
  echo [错误] 打包失败。
  pause
  exit /b 1
)

echo.
echo 打包完成！请打开 dist 文件夹查看生成的秒贴安装包 (.exe)。
explorer dist
pause
