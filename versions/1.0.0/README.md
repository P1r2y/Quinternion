# Quinternion-1.0.0 Beta

December 19, 2026 · [简体中文](README.zh-CN.md) · [Compare with 0.9.9](https://github.com/P1r2y/Quinternion/compare/windows-v0.9.9...windows-v1.0.0)

This release brings drafting and worldbuilding together. While writing chapter two, you can ask the agent to check chapter one, complete a character profile and mark a meeting on the calendar and map. Review the proposed edits before applying them. The agent is off by default and offline writing remains available.

**This is a beta. Export and keep a JSON book backup before updating.** These notes cover all changes since the previous public release, 0.9.9.

## Updating

| Platform | From 0.9.9 | First install or manual upgrade |
| --- | --- | --- |
| [Windows](https://github.com/P1r2y/Quinternion/releases/tag/windows-v1.0.0) | Use Settings → Check for updates and review the download before installing | Choose the x64 installer or the standalone EXE |
| [Android](https://github.com/P1r2y/Quinternion/releases/tag/android-v1.0.0) | Check for updates and follow the system installation prompt | Install the signed APK over the existing app to retain local data |
| [Self-hosted server](https://github.com/P1r2y/Quinternion/releases/tag/server-v1.0.0) | Back up the server data, then check and confirm the update in the admin panel | Download Server.zip and follow the [deployment guide](../../server/README.md) |

Each component updates independently. Users on the combined 0.9.8 release or earlier should back up their books and install the appropriate build manually. The numeric version is 1.0.0. The releases are marked Beta.

## Writing and collaboration

- Chapter switches load the destination immediately, retain reading positions and use lighter motion on rapid navigation. Typing ends the transition. Rendered previews stay visible while the next chapter loads.
- Writing, settings, history, confirmations and dropdowns share consistent transitions. Controls move less when pressed. Small text, bold labels, long titles and narrow layouts are easier to read. Switching between cloud and LAN keeps your input as the dialog resizes.
- The optional [writing agent](../../docs/agent.md) is built in. Connect a Responses or Chat Completions API, customize the avatar, nickname, ID and model list, and set separate conversation and writing styles. Reasoning levels, fast mode, web search and quota information depend on the service.
- Move the launcher, drag or resize the chat, revisit saved conversations and run up to four requests at once. Steer a response while it is in progress. Restarting a request may incur additional usage.
- Inspect activity, sources and proposed changes. Replies render Markdown and LaTeX. Select a passage, copy the full source, save it or insert it into the manuscript. Choose whether to show output speed, context, usage and elapsed time.
- Paste screenshots or attach documents, pictures, PDFs and video. Find, reference and save files from the conversation folder. Video analysis uses sampled frames without audio. Supported formats depend on the API and model.

## Editing and worldbuilding

- Edit chapters and synopses without bringing them to the foreground. Fill character fields, reorder tasks, reschedule events, add links, arrange relationship diagrams and place or move map pins.
- Choose permissions from the shield menu. Review changes in collaboration mode. The app checks for conflicting edits before applying a proposal. Undo one change or a batch while the book stays open in this session. Other collaborators can see the agent's profile and editing location.
- The [story calendar](../../docs/story-calendar.md) supports independent timelines, month, timeline and detail views, annual holidays, single-year exceptions and undated events.
- Import [HTML terrain files](../../docs/maps.md), switch between flat and 3D views, rotate, zoom, toggle layers and contours, and place pins. Importing the same terrain preserves existing pins. Only the specified data block is read. Page scripts do not run.

## Data and backups

- Windows gains a per-user installer. Both clients support a custom settings folder, persistent conversations and a separately managed image cache. Android also retains a compressed copy of the latest book backup.
- **A JSON book backup** includes calendars, characters and links. Export TXT or Markdown for manuscript text. Agent credentials, chats and session files stay outside book backups and collaboration sync. Save important attachments separately.
- Requests send the selected context and prepared attachments to your configured services. Check the scope before sending. Settings and chat encryption are tied to the local system. Save what you need before moving devices.
- The self-hosted server updates validation for shared works and maps and improves admin controls and clipboard handling in dialogs.

[Report a problem](https://github.com/P1r2y/Quinternion/issues/new) with the platform, version and steps to reproduce. Use fictional content and redact keys, invitation codes and private manuscripts.
