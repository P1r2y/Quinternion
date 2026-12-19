# Quinternion for Windows

[中文说明](../README.zh-CN.md) · [Build](../docs/build.md) · [Release guide](../docs/maintenance.md)

The Tauri application uses WebView2, Rust and SQLite. The native bridge lives in this directory. Shared editing and LAN collaboration code lives in [Shared](../Shared/).

From the repository root, run `npm run package` to build or `npm run release:windows` on the signing machine to package this channel. The installed version comes from Cargo and must match [tauri.conf.json](tauri.conf.json). [update.json](update.json) is the signed Windows feed. [History](versions/) contains only Windows changes.

Windows 可单独构建、签发和更新。首次安装可选择 Setup 安装包，也可下载单文件版直接运行。见[安装与构建](installer/README.md)。打开「协作 → 局域网」即可开房或加入，详见[操作说明](../docs/lan.md)。
