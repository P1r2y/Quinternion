# Quinternion · 1.0.3

**English** · [简体中文](README.zh-CN.md)

[![CI](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml)
[![Windows 1.0.3](https://img.shields.io/badge/Windows-1.0.3-2463a6?style=flat-square)](Windows/)
[![Android 1.0.3](https://img.shields.io/badge/Android-1.0.3-2463a6?style=flat-square)](Android/)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](Windows/Cargo.toml)
[![CodeMirror 6](https://img.shields.io/badge/CodeMirror-6-D33B33?style=flat-square&logo=codemirror&logoColor=white)](Shared/editor.js)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-417E38?style=flat-square&logo=nodedotjs&logoColor=white)](server/README.md)
[![MIT license](https://img.shields.io/badge/license-MIT-67A119?style=flat-square)](LICENSE)

A local-first novel editor for **Windows and Android**. Write offline, host a room on your local network, or coauthor a chapter on a self-hosted server.

Keep your outline, characters, plot threads, calendar, and maps beside your draft. Preview Markdown, LaTeX, and interactive widgets without leaving the editor.

## Quick start

[Windows x64 installer](https://github.com/P1r2y/Quinternion/releases/download/windows-v1.0.3/Quinternion-1.0.3-Setup-x64.exe) · [Android](https://github.com/P1r2y/Quinternion/releases/download/android-v1.0.3/Quinternion-1.0.3.apk) · [Version history](versions/README.md)

**1.0.3 stable** · [Release notes](versions/1.0.3/README.md) · [Standalone Windows EXE](https://github.com/P1r2y/Quinternion/releases/tag/windows-v1.0.3). Back up your book before updating. Image reference review requires server 1.0.3. The optional [writing agent](docs/agent.md) is off by default and uses an API you configure.

No account is required. The app opens in English by default. Switch to Simplified Chinese in **Settings**.

**Local network** · Open **Collaborate → LAN** on either device. Choose **Host a room** and share the invitation privately. Other writers paste it, connect, check the title and join. Keep the host app in the foreground. [LAN guide](docs/lan.md)

**Updates** · Each platform has its own signed update feed. Choose **Settings → Check for updates** to see the changes and download size for this device.

**Self-hosting** · [Download the server](https://github.com/P1r2y/Quinternion/releases/download/server-v1.0.3/Quinternion-1.0.3-Server.zip) · [Setup guide](server/README.md)

Host several teams and books on one server. Each book has its own address, access code and database. Administrators can set separate limits for online devices, data transfer, book size and image storage. The admin page opens in English and has a language switch in the header.

To build on Windows, install the [prerequisites](docs/build.md) first.

```sh
npm ci
npm run package
npm start
```

## Documentation

| Audience | Guides |
| --- | --- |
| Writers | [Writing and backups](docs/writing.md) · [Built-in agent](docs/agent.md) · [Story calendar](docs/story-calendar.md) · [Widgets](docs/widgets.md) |
| Source | [Windows](Windows/) · [Android](Android/) · [Shared editor](Shared/) · [Server](server/) |
| Developers | [Build and test](docs/build.md) · [UI guide (Chinese)](docs/design.zh-CN.md) · [Map integration](docs/maps.md) · [Sync server](server/README.md) |
| Maintainers | [Releases and recovery](docs/maintenance.md) · [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) |

## Contributing

[Bug reports](https://github.com/P1r2y/Quinternion/issues/new), small fixes, and clearer examples are welcome. Reproduce issues in a blank project with invented text. Keep private drafts and access codes out of reports. Run `npm run check` before opening a pull request.

## License

[MIT](LICENSE). Bundled fonts and dependencies have [separate notices](NOTICE.md).
