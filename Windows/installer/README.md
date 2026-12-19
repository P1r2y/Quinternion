# Per-user Windows installer

Build the x64 application first. The installer packages one version-matched application executable. For a signed release use the optional installer step in the [release guide](../../docs/maintenance.md). Ship the installer alongside the standalone EXE and compressed update.

Use PowerShell 7 and NSIS 3. The tested [NSIS 3.13 ZIP](https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip) has SHA-256 `BA63DFFC4410EE89193E1CB5A41989991BD77C61068DA17E3156D136B7B0B3D8`. Extract the complete archive. Pass `-MakeNsis` as below or put the compiler on `PATH`.

```powershell
$v = (Get-Content -Raw Windows/tauri.conf.json | ConvertFrom-Json).version
./scripts/windows-installer.ps1 -Version $v -MakeNsis 'C:\Tools\nsis-3.13\Bin\makensis.exe' `
  -Executable "release/Quinternion-$v.exe" `
  -Output "release/Installers/$v/Quinternion-$v-Setup-x64.exe"
```

Setup installs under `%LOCALAPPDATA%\Programs\Quinternion` and registers its uninstaller for the current account. The Start menu shortcut is included. The desktop shortcut is optional. Close the app before upgrading. The installer supports silent setup with `/S` and an optional `/DESKTOP`.

The application data directory is `%APPDATA%\Quinternion`. Setup prepares `work\backups`, `settings`, `agent-data` and `cache\images`. Upgrading and uninstalling preserve those directories. To remove the application, use Windows Settings → Apps → Installed apps. Only shortcuts created by setup that still target its executable are removed.

## Windows 当前用户安装

先构建 Windows x64 程序，再按上面的命令生成安装包。更新前请先退出应用。安装时会创建开始菜单入口，桌面入口可选。通过 Windows 设置中的“已安装的应用”卸载后，书库、备份、设置、Agent 数据和图片缓存仍保留在用户目录中。
