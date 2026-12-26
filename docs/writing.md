# Writing and backups

Choose **Write** for a blank chapter or **Import** for a text file. The app saves on your device as you write.

| Action | Windows |
| --- | --- |
| Find in chapter / search the book | `Ctrl+F` / `Ctrl+K` |
| Previous / next chapter | `Ctrl+PageUp` / `Ctrl+PageDown` |
| Preview a selection or paragraph | `Ctrl+Shift+Enter` |
| Open the formula editor | `Ctrl+Shift+M` |
| Focus mode | `F11` |

Switch between **Source** and **Preview** for Markdown, LaTeX, and [widgets](widgets.md). Use the bottom bar to split the workspace.

Switch languages on the welcome page or in **Settings**. For an optional update, open **Settings → Check for updates**. Read the changes, then choose **Later** or install. Android requires system confirmation.

For a [LAN room](lan.md), both Windows and Android can host or join. To work through a dedicated server, open **Collaborate → Cloud**.

## Story calendar

Open **Calendar → Story** to organize parallel timelines, dated events and yearly holidays. See the [story calendar guide](story-calendar.md).

## Image references

In a cloud project, open an image and choose **Used in** to visit its references. History and Trash open read-only previews. **Back to references** returns to the list. Only synced content is visible to the server.

Deleting one of several identical uploads keeps the image available. Confirming removal of the last copy leaves the Markdown intact and shows **Image missing** in previews. Uploading identical stored image content resolves the references again. Save any images you need before deleting them. Reference review and confirmed removal require a matching server update.

## Export a manuscript

In **Write → Export**, choose **Text** (`.txt`) for chapter titles and text or **Markdown** (`.md`) for headings that reflect the chapter tree. **Backup** opens the content picker. Choose compressed `.qbook` for this build, or plain `.json` for older clients. Review the estimated file size and history count before saving.

## Settings

Open **Settings** or press Ctrl+, on Windows. Search by name, key or `@modified`. Use the braces beside a setting to select its key in `setting.json`. Ctrl+F searches the file and Ctrl+S validates and applies changes. The file follows your settings folder. Its Windows default is `%APPDATA%\Quinternion\settings\setting.json`. Keep API keys and account information out of it.

Choose light, dark, system or one custom palette. Adjust background transparency separately. On Windows this can reveal other windows. Android shows the wallpaper. Check the background before sharing your screen.

In Appearance, upload a JPG, PNG or WebP image up to 20 MB. The app crops the centered image to fill the window without stretching it. Image opacity controls the blend with the paper color and defaults to 25%. Transparency controls the entire background layer. For the full image, use 100% image opacity and 0% transparency.

The app stores a compressed WebP copy in your settings folder. Replacing or removing it leaves the original untouched. The picture stays out of collaboration, the image library and book backups. When moving your configuration by hand, copy both `setting.json` and the file named by `appearance.backgroundImage`. External paths and URLs are unsupported.

## Backups

Windows stores work in `%APPDATA%\Quinternion\work`. Android uses private app storage.

Local chapter history defaults to 60 entries per chapter. Set 1–200 entries and an optional history size cap in MB. Local limits are applied on the next new version, and do not trim shared history. Automatic backups keep complete snapshots independently of manual export choices. The default is 12 copies every 15 minutes while there are changes. You can keep 1–50 copies.

For manual backups, include all categories or choose individual sections. Chapters and outlines stay in every backup. Select all history, the latest entries per chapter, a combined history size limit before compression, or none. Excluding trash also omits deleted chapters' history. Select all content and history before moving devices or clearing app data. Compressed backups are not encrypted. Imports replace the current work, including any sections omitted from the backup. Both the file and the expanded book are limited to 150 MiB.

Full backups include local [maps](maps.md) and references to hosted images. Back up the [server](../server/README.md) separately for the image files. Restoring a local snapshot of a shared book leaves the current session.
