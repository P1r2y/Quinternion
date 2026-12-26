# Writing agent

The writing agent is built into the Windows and Android clients starting with 1.0.0 Beta. It is off by default. Open **Settings → Agent → Enable** to configure it. Existing connections and preferences are retained. No additional download is required.

Configure a Responses or Chat Completions endpoint, model, key, avatar and writing preferences. The Magpie preset uses the current device’s loopback gateway, Responses, `codex/gpt-6.1-terra` and xhigh. A phone connecting to a computer needs a reachable HTTPS gateway. Click the model to change it. The bolt requests priority processing, subject to provider support and pricing. Where available, click the remaining quota for reset times.

## Profile and models

Select the avatar in the connection settings or chat header to open **Agent profile**. Edit the nickname, ID, color and picture there. Saving the profile leaves other unsaved settings intact. Upload, paste or drop an image into the profile dialog. Move the crop box and resize it with the corners, wheel or zoom slider. The agent and the human have independent avatars.

Use **Models** to add, rename, remove and reorder models. Choose the default, optional alias and context limit. **Fetch models** imports available IDs and known limits from the configured API. Save the changes and use the model dropdown in the chat to switch models.

## Display and usage

Choose which information appears in **Display**. In **Usage**, filter by session, day, all time and model. Usage statistics contain local aggregates. Chat history is stored separately. TPS uses visible output tokens and the time from first displayed text to completion. The average uses full request time when a streaming interval is unavailable. Context shows the latest model call's reported total and the percentage of its configured limit when known. Missing metrics show a dash. Cached and reasoning tokens are subsets of input and output, respectively.

## Floating chat

Drag the floating avatar to reposition it. The app remembers its position and keeps it on screen. When the avatar has keyboard focus, use the arrow keys to move it or Home to reset it. Select part of a reply to copy a passage, or use **Copy reply** to copy its full Markdown and LaTeX source. Paste it into a chapter, another chat or a different app.

Drag the header to move the window and any edge or corner to resize it. Double-click the header to restore automatic sizing and placement. The bottom-right handle also supports the arrow keys and Home. Manual bounds are remembered on the device and constrained to the available screen when the keyboard opens.

## Activity, permissions and changes

The chat shows the actual context selection, model requests, searches, edit previews and any public progress messages from the provider. After completion, select the elapsed time to review the activity. Use the shield to restrict writing, chapters, people, tasks, calendar entries, pins, links, navigation, book lookup and web search. Revoking access during a request stops that request. A batch containing a denied operation is rejected in full.

Expand a change summary to inspect the before and after text. Undo one item or the rest of the batch. The chat list also provides a change history for the current book and session, including closed conversations. Up to 256 batches are retained. Overlapping edits, dependencies or an ambiguous location can prevent an undo.

## Local storage

Open **Settings → Settings folder** to choose a directory. Empty folders receive a copy. Selecting a folder with valid settings from this device restores those settings and reloads the interface. Reset copies the current settings back to the default folder. Old copies remain. Windows DPAPI and Android Keystore bind the settings to the account or app installation. Back up books separately.

Profiles, endpoint credentials, model choices, writing preferences, reasoning level, fast mode and display settings are restored on launch. Auto, web search and full-book access require an explicit choice. Usage totals stay in a separate local Agent data directory. The image cache holds up to 256 WebP images or 64 MiB. Clearing it preserves the original images and backups.

## Reply formatting

Replies display Markdown headings, emphasis, lists, quotes, tables and code blocks as they arrive. Use `$x^2$` or `\(x^2\)` for inline math. Use `$$...$$`, `\[...\]` or a fenced block labelled `math`, `latex` or `tex` for display math. Formulas render locally with KaTeX. Unsupported expressions remain readable as source text.

Scroll horizontally inside long equations, tables and code blocks. Scroll up to read earlier messages and return to the bottom to follow the stream again. Inserting a reply preserves the original Markdown and TeX. Edit previews show the exact text to be written. Generated HTML and widgets stay inert, images do not load, and only HTTPS links matching a source returned by the provider can open.

## Chat files and references

Choose **Chat persona** for answers and public progress notes. **Writing style** is separate and controls prose, rewrites and examples. Replies follow the manuscript font.

Attach up to six files from the paperclip, drag files into the panel or paste a screenshot. The app saves a local copy before sending. When you send a message, the selected provider receives the prepared inputs. Only send material you are comfortable sharing. Text and Office documents are extracted locally, up to 64,000 characters each. Images are scaled to 1920 pixels on the longest side. PDF input requires provider support. Video analysis uses 3–12 timestamped frames from a locally decodable file, without audio. Include subtitles to discuss dialogue.

Source limits are 2 MiB for text, 16 MiB for DOCX, PPTX or XLSX, 24 MiB for images, 7 MiB for a PDF and 192 MiB for video. The prepared attachments must fit in 10 MiB and the request in 12 MiB.

Use the folder button to browse files and the shield to manage lookup. File search is scoped to this chat by default. Searching other chats in this book requires separate permission. The provider can receive matching names and short excerpts. Open a file citation to preview, export or attach that file again. Download a reply as Markdown or save a generated text file. The original copies live under `agent-data/sessions`, grouped by book and chat. Each book holds up to 1,000 files and 1 GiB. Deleting a chat keeps its files. Use the preview to remove a specific file.

## Steering and message history

While the agent is working, type a correction and press Enter or select the turn arrow. Shift + Enter inserts a line break. The square stop button cancels only the current task. You can steer repeatedly. Each correction interrupts the prior request and starts another with the original chapter, selection, attachments and updated instructions. Late replies and actions from the old request are ignored. The provider may bill for work done before cancellation.

A message enters local history when you send it, including requests that fail, are stopped, are redirected or are interrupted by a restart. Drafts are excluded. The model receives recent messages and can request older excerpts by keyword or turn. To find a message in another chat, explicitly enable **Search other chats** under the shield and request a cross-chat search. The search is restricted to this book and API endpoint. Referencing older text does not resend file contents. Edits following a lookup require confirmation.

## Long tasks and recovery

Incoming model data and tool progress refresh the five-minute idle timer. A model request can run for up to 15 minutes, and a turn for up to 30 minutes. The provider may end a request sooner.

If a stream drops, the connection fails or HTTP 408, 502, 503 or 504 is returned, the client retries the current request once, up to twice per turn. It may also request one correction for an invalid proposal. Repeated requests may incur additional charges. A turn allows up to 12 local lookups. The agent can group adjacent reads and tries to finish with the available results if a lookup repeats or the limit is reached. Reference data is bounded, favoring recent results.

Incomplete edits never enter the manuscript. Edits proposed after a retry or correction require review. Stopping or steering cancels pending retries. After reopening a chat with the same provider, check the current chapter, scope and attachments before manually retrying its last failed or interrupted message.

## Cross-chapter editing and app controls

In Nearby or Book mode, specify the chapter by title or ID. A single proposal can prepend text to one chapter, append to another and update a synopsis without changing the visible chapter. An explicit navigation request opens the last destination after the changes are accepted. Ambiguous titles require an ID. Selection mode remains tied to the captured selection. None disables manuscript edits.

With book lookup enabled the agent can page through the catalogue and request bounded excerpts. Book mode also supports full-book text search. Each batch can contain up to eight operations with one body change per chapter. The preview names each destination and each chapter gets its own history snapshot.

Try asking the agent to fill in the hometown and age fields of a character, reschedule an event on a named timeline, move a task to the top, place a pin at a known point or arrange a relationship board. Layout options include layers, left to right and grid. Check the proposed order, time and coordinates before applying. You can undo these changes from the change summary while the book is open.

The shield controls chapter edits, characters, tasks, timelines, events, map pins, relationship boards and links, book title, appearance and navigation. The agent can open in-app dialogs such as settings, collaboration and export. Credential changes, file choices, destructive actions and final export remain under the writer's control.

## Writing

**Chat** replies without editing. **Review** previews changes before applying them. **Auto** requires opt-in for each chat. Web-assisted changes still require confirmation. The globe enables provider search or a separately configured Tavily-compatible search endpoint. Check sources before relying on them.

Use **+** to start a chat and the history button to toggle the side tabs. Up to eight chats stay in memory with four requests in flight. Stop affects the selected chat only. Conversations, drafts and file references are stored locally with system encryption. The book JSON backup excludes them. Reopening a chat never replays unconfirmed actions. Applied edits remain in the book. The undo journal lasts for this session only. Chats discarded by older releases cannot be recovered.

A request includes the current message, recent chat history, writing instructions and the selected scope. Book scope supports bounded lookup. None omits new manuscript context. Separate search sends up to 400 characters of the current question to that service. Agent settings and chat history are excluded from book sync. A temporary collaborator profile identifies edits.

Disable the agent to keep your connection settings. Use **Clear settings** to remove saved credentials and the agent profile. The panel stylesheet is loaded on activation. Each worker starts with a request. [中文操作指南](agent.zh-CN.md)
