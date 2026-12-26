# 五纸帖 · Quinternion 1.0.2 Beta

[English](README.md) · **简体中文**

[![CI](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml)
[![Windows 1.0.2 Beta](https://img.shields.io/badge/Windows-1.0.2%20Beta-2463a6?style=flat-square)](Windows/)
[![Android 1.0.2 Beta](https://img.shields.io/badge/Android-1.0.2%20Beta-2463a6?style=flat-square)](Android/)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](Windows/Cargo.toml)
[![CodeMirror 6](https://img.shields.io/badge/CodeMirror-6-D33B33?style=flat-square&logo=codemirror&logoColor=white)](Shared/editor.js)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-417E38?style=flat-square&logo=nodedotjs&logoColor=white)](server/README.md)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-67A119?style=flat-square)](LICENSE)

五纸帖是一款支持 **Windows 和 Android** 的小说写作软件。作品保存在本机，无需注册即可离线写作。也可以在局域网内直接开房，或自建服务器，和伙伴实时合写同一章节。

写作时，可以在正文旁查看大纲、人物、伏笔、日历和地图，也能就地预览 Markdown、LaTeX 公式和交互式组件。

## 快速开始

[Windows x64 安装包](https://github.com/P1r2y/Quinternion/releases/download/windows-v1.0.2/Quinternion-1.0.2-Setup-x64.exe) · [安卓客户端](https://github.com/P1r2y/Quinternion/releases/download/android-v1.0.2/Quinternion-1.0.2.apk) · [版本记录](versions/README.md)

本次为 **Beta 测试版**，请先导出作品备份。[1.0.2 更新说明](Windows/versions/1.0.2/notes.json) · [从 0.9.9 开始的完整更新公告](versions/1.0.0/README.zh-CN.md) · [Windows 单文件版](https://github.com/P1r2y/Quinternion/releases/tag/windows-v1.0.2)。[写作 Agent](docs/agent.zh-CN.md) 默认关闭，启用时需自行配置 API。

无需注册。客户端默认使用英文，打开 **Settings**，在 **Language** 一栏选择「简体中文」即可切换。

**局域网协作** · 电脑和手机都能开房。打开「协作 → 局域网」，点击「创建房间」，将邀请私下发给同伴。同伴粘贴邀请，点击「连接」，核对作品名后加入。房主请保持应用在前台。[使用说明](docs/lan.md)

**独立更新** · 打开「设置 → 检查更新」，只查看本机平台的新版、累计变更与下载大小，自行决定是否安装。

**自建服务** · [下载部署包](https://github.com/P1r2y/Quinternion/releases/download/server-v1.0.0/Quinternion-1.0.0-Server.zip) · [部署指南](server/QUICKSTART.zh-CN.md)

一台服务器支持多个团队和多部作品，每部作品都有独立的地址、协作码和数据库。管理页默认使用英文，点击右上角的「简体中文」即可切换。

如需在 Windows 上从源码构建，请先[配置开发环境](docs/build.md)，再在仓库根目录运行以下命令。

```sh
npm ci
npm run package
npm start
```

## 文档导航

| 读者 | 指南 |
| --- | --- |
| 作者 | [写作](docs/writing.md) · [设置与备份](docs/settings.zh-CN.md) · [内置 Agent](docs/agent.zh-CN.md) · [故事日历](docs/story-calendar.md) · [地图与标记](docs/maps.zh-CN.md#导入和操作) · [内联组件手册](docs/widgets.zh-CN.md) |
| 源码 | [Windows](Windows/) · [Android](Android/) · [共享编辑器](Shared/) · [服务端](server/) |
| 开发者 | [构建与测试](docs/build.md) · [HTML 地图编写规范](docs/maps.zh-CN.md) · [服务端部署](server/QUICKSTART.zh-CN.md) |
| 维护者 | [发布与恢复](docs/maintenance.md) · [贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) |

## 参与贡献

欢迎[反馈问题](https://github.com/P1r2y/Quinternion/issues/new)、修复缺陷或改进文档。请用空白作品和虚构内容复现问题，避免公开私人稿件和协作码。提交拉取请求前，请运行 `npm run check`。

## 许可协议

项目采用 [MIT 许可证](LICENSE)。字体和依赖项的许可信息见[第三方声明](NOTICE.md)。
