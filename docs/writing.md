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

## Export a manuscript

In **Write → Export**, choose **Text** (`.txt`) for chapter titles and text, **Markdown** (`.md`) for headings that reflect the chapter tree, or **Backup** (`.json`) to move the full work, including local [maps](maps.md), pins and history. The save dialog filters by the format already chosen.

## Backups

Windows stores work in `%APPDATA%\Quinternion\work`. Android uses private app storage.

By default, the app backs up changes every 15 minutes while open and keeps 12 snapshots. Export a JSON backup before switching devices, clearing app data, or uninstalling.

A JSON backup includes local maps and references to hosted images. Back up the [server](../server/README.md) separately for the image files. Restoring a local snapshot of a shared book leaves the current session.
