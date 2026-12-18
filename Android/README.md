# Quinternion for Android

[中文说明](../README.zh-CN.md) · [Build](../docs/build.md) · [Release guide](../docs/maintenance.md)

The Android application uses WebView, Java and IndexedDB. Its bridge and phone layout live here. It uses the [shared editor and LAN protocol](../Shared/).

From the repository root, run `npm run android` to build or `npm run release:android` on the signing machine to package this channel. [AndroidManifest.xml](AndroidManifest.xml) owns the version and version code. [update.json](update.json) is the signed Android feed. [History](versions/) contains only Android changes.

Android 可单独构建、签发和更新。安装 APK 后，打开「协作 → 局域网」即可开房或加入，详见[操作说明](../docs/lan.md)。手机开房时请保持应用在前台。
