# Quinternion 1.0.3

2026-12-27 · [简体中文](README.zh-CN.md)

[Windows x64 installer](https://github.com/P1r2y/Quinternion/releases/download/windows-v1.0.3/Quinternion-1.0.3-Setup-x64.exe) · [Standalone Windows EXE](https://github.com/P1r2y/Quinternion/releases/download/windows-v1.0.3/Quinternion-1.0.3.exe) · [Android APK](https://github.com/P1r2y/Quinternion/releases/download/android-v1.0.3/Quinternion-1.0.3.apk) · [Collaboration server](https://github.com/P1r2y/Quinternion/releases/download/server-v1.0.3/Quinternion-1.0.3-Server.zip)

## Windows and Android

Changes since 1.0.2 Beta focus on images, long manuscripts and recovery.

- **Follow image references**. Select an image and choose **Used in** to jump to the passage, outline or character field. Review History and Trash without restoring anything. **Back to references** returns to the same page.
- **Review before removing an image**. The server rechecks references before deleting the last copy. The source links stay in the manuscript and its history. Previews show **Image missing**. Removing one duplicate upload keeps the other copies available.
- **Navigate long books**. Long outlines, chapter lists and previews render in smaller sections. Moving a chapter requires fewer writes. Search and partial editing now handle Windows line endings consistently. Hosted image addresses no longer inflate word counts.
- **Recover drafts**. Concurrent edits, deletions and restores keep recoverable copies. Restoring a revision first saves the current draft. A failed local save still allows manual export. An oversized automatic backup leaves the previous snapshot in place.
- **Platform improvements**. Windows handles large saves more efficiently and has a smaller executable. Android gets larger touch targets, better landscape navigation and more precise positioning in split views.

The server can only list synced references. Sync pending edits and save images you want to keep before removal. Uploading content with the same image identifier restores links. Re-encoding an image may change its identifier. [Writing and backups](../../docs/writing.md)

## Self-hosted collaboration

Changes since 1.0.0 Beta include a redesigned admin page with the same light and dark themes as the clients, English and Simplified Chinese, and a layout for small screens.

- **Set limits per book**. Select a team and book, then choose **Edit limits**. Set online devices, daily or monthly transfer, book size, individual image size, image storage and unique image count. Lowering storage limits preserves existing data.
- **Review usage and activity**. Compare books, view upload and download trends over 7 or 30 days, pause access for a device, book or team, and review limit changes and backup activity.
- **Restore a book independently**. Full backups include the management database. Restoring one book preserves current limits, usage and activity.
- **Recheck image references**. If references change during removal, the client asks you to confirm again.

## Upgrade

1. Export your work. Server operators should also back up the full data directory, registry and original credentials before following the [deployment guide](../../server/README.md).
2. On Windows and Android, choose **Settings → Check for updates**. Install the APK over the existing Android app to retain its data. Server operators can check for updates under the top-right menu in the admin page.
3. Update both clients and the server for image reference review. Older servers still block removal of the last referenced copy. If all seats are in use, older clients that omit device IDs may have some image requests denied.

[Windows checksums](../../Windows/versions/1.0.3/SHA256SUMS.txt) · [Android checksums](../../Android/versions/1.0.3/SHA256SUMS.txt) · [Server checksums](../../server/versions/1.0.3/SHA256SUMS.txt)
