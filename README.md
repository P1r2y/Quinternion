# Quinternion

**English** · [简体中文](README.zh-CN.md)

[![CI](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/P1r2y/Quinternion/actions/workflows/ci.yml)
[![Version 0.9.8](https://img.shields.io/badge/version-0.9.8-2463a6?style=flat-square)](package.json)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](src-tauri/Cargo.toml)
[![CodeMirror 6](https://img.shields.io/badge/CodeMirror-6-D33B33?style=flat-square&logo=codemirror&logoColor=white)](editor.js)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-417E38?style=flat-square&logo=nodedotjs&logoColor=white)](server/README.md)
[![MIT license](https://img.shields.io/badge/license-MIT-67A119?style=flat-square)](LICENSE)

A local-first novel editor for **Windows and Android**. Write offline or coauthor a chapter in real time on a self-hosted server.

Keep your outline, characters, plot threads, calendar, and maps beside your draft. Preview Markdown, LaTeX, and interactive widgets without leaving the editor.

## Quick start

[Windows x64](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8.exe) · [Android](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8.apk) · [Full ZIP](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8.zip) · [Version history](versions/README.md)

No account is required. The app follows your system language on first launch. Switch between English and Simplified Chinese in **Settings**.

**Self-hosting**　[English server](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8-Server-en.zip) · [Chinese server](https://github.com/P1r2y/Quinternion/releases/download/v0.9.8/Quinternion-0.9.8-Server-zh-CN.zip) · [Setup guide](server/README.md)

One server can host several teams and books. Each book has a separate address, access code, and database.

To build on Windows, install the [prerequisites](docs/build.md) first.

```sh
npm ci
npm run package
npm start
```

## Documentation

| Audience | Guides |
| --- | --- |
| Writers | [Writing and backups](docs/writing.md) · [Widgets](docs/widgets.md) |
| Developers | [Build and test](docs/build.md) · [Map integration](docs/maps.md) · [Sync server](server/README.md) |
| Maintainers | [Releases and recovery](docs/maintenance.md) · [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) |

## Contributing

[Bug reports](https://github.com/P1r2y/Quinternion/issues/new), small fixes, and clearer examples are welcome. Reproduce issues in a blank project with invented text. Keep private drafts and access codes out of reports. Run `npm run check` before opening a pull request.

## License

[MIT](LICENSE). Bundled fonts and dependencies have [separate notices](NOTICE.md).
