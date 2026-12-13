# 五纸帖 · Quinternion

[English](README.md) · **简体中文**

[![CI](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml)
[![版本 0.9.8](https://img.shields.io/badge/version-0.9.8-2463a6?style=flat-square)](package.json)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](src-tauri/Cargo.toml)
[![CodeMirror 6](https://img.shields.io/badge/CodeMirror-6-D33B33?style=flat-square&logo=codemirror&logoColor=white)](editor.js)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-417E38?style=flat-square&logo=nodedotjs&logoColor=white)](server/README.md)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-67A119?style=flat-square)](LICENSE)

五纸帖是一款支持 **Windows 和 Android** 的小说写作软件。作品保存在本机，无需注册即可离线写作。也可以自建服务器，和伙伴实时合写同一章节。

写作时，可以在正文旁查看大纲、人物、伏笔、日历和地图，也能就地预览 Markdown、LaTeX 公式和交互式组件。

## 快速开始

[Windows 客户端](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8.exe) · [安卓客户端](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8.apk) · [完整包](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8.zip) · [版本记录](versions/README.md)

无需注册。首次启动跟随系统语言，之后可在「设置」里切换简体中文和英文。

**自建服务**　[中文部署包](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8-Server-zh-CN.zip) · [英文部署包](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8-Server-en.zip) · [部署指南](server/QUICKSTART.zh-CN.md)

一台服务器支持多个团队和多部作品。每部作品都有独立的地址、协作码和数据库。

如需在 Windows 上从源码构建，请先[配置开发环境](docs/build.md)，再在仓库根目录运行以下命令。

```sh
npm ci
npm run package
npm start
```

## 文档导航

| 读者 | 指南 |
| --- | --- |
| 作者 | [写作与备份](docs/writing.md) · [内联组件手册](docs/widgets.zh-CN.md) |
| 开发者 | [构建与测试](docs/build.md) · [地图接入](docs/maps.md) · [服务端部署](server/QUICKSTART.zh-CN.md) |
| 维护者 | [发布与恢复](docs/maintenance.md) · [贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) |

## 参与贡献

欢迎[反馈问题](https://github.com/P1r2y/Quinternion/issues/new)、修复缺陷或改进文档。请用空白作品和虚构内容复现问题，避免公开私人稿件和协作码。提交拉取请求前，请运行 `npm run check`。

## 许可协议

项目采用 [MIT 许可证](LICENSE)。字体和依赖项的许可信息见[第三方声明](NOTICE.md)。
