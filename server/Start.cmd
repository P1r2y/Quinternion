@echo off
setlocal
cd /d "%~dp0"
set "ZH="
findstr /X /C:"zh-CN" language.txt >nul 2>nul && set "ZH=1"
if defined ZH chcp 65001 >nul
set "NODE=node.exe"
where node.exe >nul 2>nul
if errorlevel 1 goto portable
node.exe -e "if(+process.versions.node.split('.')[0]<24)process.exit(1)"
if not errorlevel 1 goto launch
:portable
set "NODE=.runtime\node.exe"
if exist "%NODE%" goto verify
if defined ZH (
  echo 五纸帖需要 Node.js 24。便携版仅保存在当前目录。
  choice /C YN /M "从 nodejs.org 下载 Windows x64 版 Node.js 24.19.0？"
) else (
  echo Quinternion needs Node.js 24. It can keep a private copy in this folder.
  choice /C YN /M "Download Node.js 24.19.0 for Windows x64 from nodejs.org"
)
if errorlevel 2 exit /b 1
if not exist ".runtime" mkdir ".runtime"
curl.exe --fail --show-error --location --proto "=https" "https://nodejs.org/dist/v24.19.0/win-x64/node.exe" -o ".runtime\node.download"
if errorlevel 1 goto failed
powershell.exe -NoProfile -Command "if ((Get-FileHash -LiteralPath '.runtime\node.download' -Algorithm SHA256).Hash -ne '3602F2BB1A10F2CBAB4C36886218A33C1AB3DB87290E73B033C46C77147D0237'){exit 1}; Rename-Item -LiteralPath '.runtime\node.download' -NewName 'node.exe' -ErrorAction Stop"
if errorlevel 1 goto failed
:verify
powershell.exe -NoProfile -Command "if ((Get-FileHash -LiteralPath '.runtime\node.exe' -Algorithm SHA256).Hash -ne '3602F2BB1A10F2CBAB4C36886218A33C1AB3DB87290E73B033C46C77147D0237'){exit 1}"
if errorlevel 1 goto failed
:launch
if defined ZH (echo 请保持窗口开启。管理码保存在 admin.key 中，请勿外传。) else (echo Keep this window open. The private admin code is in admin.key.)
"%NODE%" start.mjs --open
if errorlevel 1 pause
exit /b
:failed
if defined ZH (echo 下载或校验失败。请从 https://nodejs.org/ 安装 Node.js 24 后重试。) else (echo Download or checksum failed. Install Node.js 24 from https://nodejs.org/ and retry.)
pause
exit /b 1
