# Changelog

All notable changes to DreamCoder will be documented in this file.

## [Unreleased]

### Added

- **Per-model settings for third-party models.** Each model in the provider form shows its context window, output limit, thinking levels and image and PDF support, and you can change any of them for that model. Known models (DeepSeek, Qwen, Kimi, GLM, MiniMax, GPT up to the GPT-6 family, Gemini, and Claude through a relay or OpenRouter) get their published values, and saving a provider also reads what the provider reports about its models. A model nobody knows gets a 128K window, does not think and shows no effort menu, and is marked as using generic defaults. Context windows you typed in yourself are kept (#264).
- **Model data from models.dev.** Context windows, output limits, thinking modes and effort levels, and image and PDF support for known models now come from [models.dev](https://models.dev) instead of a hand-maintained list, so far more models have published values. The app ships a snapshot of it, refreshes it once an hour and keeps working from the last copy offline; the model settings show "models.dev" next to these values (#291).
- **Provider preset contributor guide.** Adds English and Chinese instructions for adding a built-in provider preset, updating its API tests, and checking connectivity from the settings form (#260). Thanks @harshit3355.

### Changed

- **New app icon.** The app, Dock, taskbar and tray icons and the logo inside the app are redrawn: a warm-white crescent prompt and an amber star on an ink-blue tile. On macOS the menu bar icon is now a template image, so it follows the light or dark menu bar. The interface colors are unchanged. (#292)
- Thinking text in a streaming reply is batched like the reply text, so a long thinking block updates the conversation once per 50 ms instead of on every chunk (#258). Thanks @iruzen-dono.
- **Providers in OpenAI format reuse their prompt cache.** Later turns of a session now hit the cache for about 99% of the input (measured on OpenRouter with GPT-4.1 mini and GLM-4.6), and cache hits that DeepSeek and Moonshot report are counted as cache reads (#262).
- Providers in OpenAI format can run several tool calls in one step and get tool definitions without schema fields they do not use, and replies show the model you chose instead of the dated version the provider reports (#262).
- Every request the app itself sends to a provider (through the local proxy, for session titles and for connection tests) is recorded in the diagnostics log with the provider, model, status, timings, the provider's request id and how it ended, including errors in the middle of a stream and clients that disconnect; never the key or the request body (#262).
- **A stalled reply ends after the AI request timeout.** When a provider stops sending anything for longer than the timeout in the network settings, the agent gives up on that reply and starts it again, instead of waiting until you stop it. This now applies to every provider, whether it is reached directly or through the local proxy; keep-alive signals alone do not count as progress (#262).
- Providers in OpenAI format can carry extra request headers and query parameters, such as Azure's `api-version`. The settings form does not offer them yet; for now they are set by editing the provider in `providers.json`. Authentication and the content type still come from the provider settings and override a header of the same name (#262).
- **The effort you choose reaches the model.** The effort menu lists only the levels the current model supports and shows the level that is actually sent. A level the model lacks is sent as the next one up, so with the global effort left at its default (medium), DeepSeek and similar models get high. Models in OpenAI format now receive the effort and the thinking switch in the field their provider reads. On their Anthropic-format endpoints, Kimi and GLM no longer get an effort field they reject. Claude 4 and later models behind an Anthropic-format relay get the thinking mode, effort levels, context window and output limit Anthropic publishes for each of them, and search the web with Anthropic's own search tool (#264).
- Multi-turn conversations with DeepSeek, OpenRouter and the Responses API keep the previous turn's reasoning, which tool calls on DeepSeek need. Images and PDFs reach models that accept them; other models get a note telling the agent the file was left out, and the Read tool's description says so. A reply's `<think>` text is shown as thinking instead of as part of the answer (#264).
- Session titles, connection tests and the agent's own background requests turn thinking off on models that allow it and use the lowest effort level on models that always think (#264).
- The provider form no longer has a Settings JSON editor. Saving a provider that is not the default no longer rewrites `settings.json` with that provider's address, key and models; only switching or saving the default provider updates it (#264).
- The agent's instructions describe DreamCoder instead of Claude Code: the environment section no longer lists Claude models, Claude Code's products or `/fast`, and says replies are shown in the DreamCoder app; `/help` and feedback point to DreamCoder; the worktree tools, the Read tool and the `update-config` skill describe what the app actually does (#270).
- Plan mode follows one procedure: the agent explores, asks you questions and writes the plan file as it goes, instead of being told in one place not to write any file and in another to launch planning subagents (#270).
- With models other than Claude, notes that arrive in the middle of a turn (messages from other sessions, board notifications, reminders) are sent as their own message instead of being appended to the last tool result (#270).
- The notice for a file that changed after the agent read it no longer claims you or a linter changed it or asks the agent to keep it from you, and shows at most about 2 KB of the change (#270).
- **Fewer wasted steps when the agent reads and edits files.** Reading a file that is too large returns the first lines that fit and says which lines they are, instead of an error; a file attached with @ is cut the same way instead of at 2,000 lines. An edit still applies when the text the agent quotes differs from the file only in line-number prefixes, whitespace at the end of lines, indentation or written-out escapes, and the approval prompt shows the text that will actually be written. After such a partial read the agent can edit the file but cannot overwrite it, and a successful edit or write tells the agent not to read the file back (#299).
- The agent settings show the system prompt of the built-in Claude Code Guide agent, like the other built-in agents. The prompt shown there leaves out your settings (#304).
- CI also type-checks the server and CLI with `bun run typecheck` on every pull request (#304).
- **The session-start context survives a CLI restart.** Git status, the instruction files and the date are written once into the session transcript and reused when the desktop restarts the CLI for a provider, model or effort change or for entering or leaving bypass mode, so the restart no longer changes the start of the conversation. A session resumed on a later day still gets the new date as a date-change note. The trade-off is that a session keeps the context it started with: the git status no longer refreshes on restart, and a project whose instruction files change mid-session keeps the first copy in the request (#334). Thanks @iruzen-dono.

### Fixed

- **The agent is reminded to keep you posted when it works silently for a while.** After five replies in a row that call tools without saying anything, it gets one reminder to tell you what it has found or changed. A reply with text, a message from you, or a question or plan it shows you starts the count again (#319). Thanks @iruzen-dono.
- **Resuming an older session no longer feeds the agent a reply it never gave.** Sessions saved before the resume fix still carried a made-up user message "Continue from where you left off." followed by an assistant "No response requested."; both were written into the transcript, and resuming now drops them before the next request, so the agent is not handed an answer it never gave and the user's next message is not read as a continuation of the old plan (#317). Thanks @iruzen-dono.
- **A quoted workspace selection attaches only the selected lines.** The server used to hand the agent the whole file next to the quote, up to 25,000 tokens of the same text the user had selected a few lines of; the range now reaches the CLI, which reads just those lines, and rewinding to that prompt still matches the text that was sent (#310). Thanks @iruzen-dono.
- **The result of a stopped command now says it may have partly run.** A Bash or PowerShell command you stop already returned `Exit code 137` and the output it had produced, but nothing told the model the work may be half done. Its result now adds "It may have partly run before it was stopped: check the current state before running it again.", without pointing at a position in the result. A stopped `TaskOutput` wait says the task keeps running instead, since stopping the wait does not stop the task (#314). Thanks @iruzen-dono.
- **The agent is no longer told that old tool results will be cleared later.** That `summarize_tool_results` sentence also pushed the model to restate tool output it had just read, which fought the brevity rules, and it described builds whose cached microcompact clears old results — builds that do not exist, because #304 deleted that implementation and desktop builds pass no features. The section, its constant and its registration are removed, as the `frc` section was in #304 (#330). Thanks @iruzen-dono.
- **The system prompt names its tools and formats the environment section correctly.** The environment list no longer nests the git line under the line above it and the header no longer ends with a space; the session guidance says "the AskUserQuestion tool", "the Glob or Grep tool" and "the Bash tool"; the task guidance points at TaskUpdate for marking a task complete even when only TaskCreate is offered; the truncated git status hint says "using the Bash tool"; and the main session and the sub-agents build the environment section with one function, so a sub-agent started with worktree isolation is told it runs in a worktree, with the main session's wording (#331). Thanks @iruzen-dono.
- **The git status in the system prompt is refreshed after compaction.** It kept the branch and working-tree state captured when the conversation started, while the instruction files, the date and the rest of the environment were recomputed; a compaction now clears both memoized layers, so the model gets a fresh snapshot with the next user message after it (#324). Thanks @iruzen-dono.
- **A background-task notification now says it is an automatic notice, not a message from the user, and does not answer any question the agent asked the user.** The sentence is added inside the `<task-notification>` tag when the notification is queued, so both a new turn and a mid-turn insertion carry it (#315). Thanks @iruzen-dono.
- **The verification subagent gets its CRITICAL reminder once per run, not after every step.** It used to be attached after each batch of tool calls, so a long verification carried a copy of the same 222-character reminder for every step; a new user message, such as a follow-up to the subagent, sends it again (#316). Thanks @iruzen-dono.
- **The memory index limit counts UTF-8 bytes, not characters.** A Chinese `MEMORY.md` index that fits the 200-line cap and stays under 25,000 characters but exceeds 25,000 bytes was loaded whole; it is now truncated at the byte budget, and the instructions the model sees name both the 200-line and 25,000-byte limits (#322). Thanks @iruzen-dono.
- **An @-mentioned file that Read cannot return now arrives as one reminder block instead of two nested ones.** The empty-file and shorter-than-the-offset warnings are plain text now, so a file attached with @ or restored after compaction reaches the model inside a single `<system-reminder>` instead of a reminder inside another one (#313). Thanks @iruzen-dono.
- **The todo, task and date-change reminders no longer ask the model to keep themselves from you.** They dropped their "never mention this" and "do not tell the user" clauses, so the agent can say the task list is stale or that the date changed instead of hiding it (#312). Thanks @iruzen-dono.
- **Reading a file no longer appends a 340-character malware notice.** It was added to every file read, every @ mention and every file restored after compaction, for every model except `claude-opus-4-7`, and every later request carried it again (#311). Thanks @iruzen-dono.
- **A reply through a provider in Anthropic format is no longer shown as complete when its stream closes early.** When the connection ends before the provider marks the reply finished, the agent removes the half reply and asks again, as it already did through the local proxy (#309). Thanks @iruzen-dono.
- Organization-managed instruction files are labeled as such instead of as the user's private global instructions (#308). Thanks @Wenyan0315.
- Task reminders now count complete model responses instead of individual streamed content blocks, so they no longer appear after only a few requests (#302). Thanks @Wenyan0315.
- The main session now tells the agent when its memory index is empty or has not been created yet (#296). Thanks @Benson-BS.
- Asking the agent to change a setting no longer fails: the `update-config` skill builds its settings reference again (#293). Thanks @KingEmma7.
- The agent can continue a subagent it started when agent teams are off. Teammate names still need agent teams (#298). Thanks @jay23606.
- **Saving a memory no longer asks for approval every time.** Writes to the project's memory folder are allowed like the instructions say, also in bypass mode (#270).
- **Stopping a reply keeps the session's context.** Stop ends the agent process only when the reply has not stopped a few seconds after you press Stop, and a restarted agent keeps uploaded images and files, instruction files from subfolders and files restored after compaction, without adding a "Continue from where you left off." message (#270).
- The agent knows the available skills again after compaction, gets only newly added skills when the skill folders change, and does not get the whole list again after a restart (#270).
- **`/goal` keeps working until the goal is met.** Before, the turn ended at the first check that found the goal unmet. Each automatic continuation now tells the agent the goal, what is still missing and how many continuations are left. The turn ends and the goal stays active when the agent needs something only you can provide, or after 10 continuations in a row without a message from you (#270).
- **`/goal` says what the evaluator still wanted when the continuation limit is reached.** After the 10th automatic continuation in a row the turn ends as before, but the last evaluation is no longer dropped: the conversation shows a goal card with the evaluator's reason and the number of continuations (#332). Thanks @iruzen-dono.
- Session titles are written in the language of your message instead of English, and no longer answer the message (#285). Thanks @inverteum.
- A provider in OpenAI format whose base URL already ends in a version, such as `https://open.bigmodel.cn/api/paas/v4` or Gemini's `.../v1beta/openai`, works: requests, model lists and the connection test no longer add another `/v1`. Base URLs without a version still get `/v1` (#262).
- A streamed reply through the local proxy is no longer cut off when the provider pauses for more than 60 seconds, and stopping a reply or deleting a session now also stops the request to the provider before it starts answering (#262).
- With a manual HTTP proxy set in the network settings, the agent reaches the app's local proxy directly instead of sending those requests to the HTTP proxy (#262).
- Replies from some providers no longer come back empty; the provider's error message is shown instead (#262).
- `/context` in the terminal no longer sends a request to the model for each part of the context when the provider is reached through the local proxy; it uses the local estimate (#262).
- **A session that outgrows a third-party model's context can be compacted again.** Context overflow errors from OpenAI, OpenRouter, DashScope, Moonshot, Zhipu and Gemini are recognized as "Prompt is too long", so `/compact` drops the oldest turns and succeeds instead of failing the same way (#263).
- Auto-compaction also triggers for providers that do not report token usage; the agent estimates the context itself instead of counting it as empty (#263).
- Errors from providers in OpenAI format show the provider's own message, such as the reason for a 429, instead of a cut-off JSON fragment, and the agent waits as long as the provider's `retry-after` asks before trying again (#263).
- A reply that the provider stops with its content filter or because of an error on its side, a stream that closes before the reply is complete, and a reply with no content now show an error instead of looking finished (#263).
- Replies from providers in OpenAI format no longer lose text when one chunk carries reasoning, text and a tool call together, and Responses-format replies keep text and tool arguments that only arrive in completed events (#263).
- **A wrong API key or an empty balance is reported at once.** For providers that use an API key, the agent no longer retries authentication failures and quota or balance errors for minutes before showing them; it shows the provider's message right away (#263).
- When the output limit cuts off a tool call in the middle of its arguments, the agent no longer runs the tool with missing arguments; the model is told the call was cut off and retries with smaller pieces (#263).
- **A reply that breaks off in the middle is retried as a stream.** When a provider's stream fails partway, the agent removes the half-finished reply from the conversation, the app and the session history, and asks again with streaming, instead of switching to a slower request without streaming that long answers could not finish within the timeout. Retries before and during a stream share one limit (#263).
- **Reloading plugins counts your own agents.** Reloading plugins without a project open now includes the agents in your user folder in the count (#301).
- The plugins page lists the marketplaces you have added and shows whether each one updates automatically; before, the list was always empty (#304).
- Enabling, disabling or uninstalling a plugin in the scope your organization manages now returns an error that lists the scopes you can change, instead of a server error (#304).
- An installed plugin with no recorded version no longer makes all installed plugins disappear (#304).
- Installing a plugin from an MCP bundle (`.mcpb`) no longer fails when the manifest is checked (#304).

### Removed

- The status line setup agent and the `/statusline` command; they set up the terminal's `statusLine` setting, which the app does not run (#270).

## [0.9.0] — 2026-11-17

Sessions now work together: they start and message each other, share a project board, and open side chats. The agent can also make slide decks. These notes cover everything since 0.8.0.

Thanks to everyone who contributed to this release: @AIR-Xie, @Oscar-Williams, @WhitePepperLambSoup, @henricop, @imshah-id and @iruzen-dono.

### Added

- **Sessions can start other sessions and message each other.** The agent can start a new session with `StartSession`, either fresh with a brief or as a fork of its own conversation, optionally in a new git worktree; you approve every new session, whatever the permission mode. Any session can message any other with `SendMessage`, across projects: a message wakes the receiver, and a progress report from a child to its parent waits for the parent's next turn instead of interrupting it (a parent that is already working sees it right away). Reports waiting for the parent are listed above its message box. The server stamps who sent each message, so a session cannot pass itself off as you or as another session. `ListSessions` lists sessions, and `RenameSession` lets the agent rename its own session (#239).
- **Sessions are nested in the sidebar.** Sessions the agent started, and conversations you forked, appear under the session they came from, with an icon for each kind and a count that collapses or expands them. Messages from another session appear in the conversation as a one-line row with the sender, which expands to the full text (#239).
- **Project board.** Each project gets a persistent board of tasks and sub-tasks that you and your sessions share; every worktree of the project uses the same board. Open it from the project in the sidebar. A task records its owner, reviewer and creator, acceptance criteria, priority, dependencies, progress, and the owner's and reviewer's reports. Sessions read and update the board with four tools (`KanbanList`, `KanbanGet`, `KanbanCreate`, `KanbanUpdate`): they split work into sub-tasks, record progress, block a task with a question, submit their work and review it. The board notifies the sessions involved when they are assigned, when work is submitted, blocked, sent back, reset or cancelled, and when you comment. `StartSession` can start a session as a task's owner or reviewer. The board page has a board view and a hierarchy view, opens a task in the side panel, and lists what waits on you under "Needs me": blocked tasks, deliveries to accept and tasks whose owner session is gone. You approve every time a session creates the board, starts a session on a task, cancels a task, changes acceptance criteria it did not set, or makes itself a reviewer; only a task's creator or you choose its reviewer (#242).
- **Side chats.** Start a side chat from the side panel's new-tab page, or select text in the conversation and choose **Start a side chat** to quote it in a new one, to ask about something without interrupting the session: it continues from the session's latest message, in the same working folder, with the same tools, and opens as a tab in the session's side panel. It shows only its own messages; the model still has the whole conversation. A session can have several. Pages, files and browser tabs a side chat opens appear in the same panel. The tab is named `btw: ` plus your first message; right-click it to rename it, or to detach it into a regular forked session in the sidebar. Closing the tab deletes the side chat, and deleting a session deletes its side chats. Side chats stay out of the sidebar, search and board pickers; `ListSessions` shows a session its own side chats so it can message them. Cmd+. stops the conversation that has the focus.
- **Slides.** The agent can make a slide deck as an artifact with the new `/slides` skill, from scratch or from a bundled slide template; the Artifacts page has a Slides entry next to Design, with the slide templates, previews and the design system library. A deck opens in the side browser with controls to page through the slides, see them all in an overview and present full screen, where elements can appear step by step. With **Edit** on, you can change the text of a slide in place (Shift+Enter starts a new line) and reorder slides in the overview by dragging them or with Cmd/Ctrl and the arrow keys, and you can delete a slide with the toolbar button or the Delete key in the overview; the changes are saved to the deck's files. Slides glide when their order changes, and the current slide zooms between the overview and the single-slide view. It exports as a PDF with one page per slide, a PNG of the current slide, or one HTML file that pages and presents on its own. A comment on a slide tells the agent which slide it is about, and the tab stays on your slide while the agent changes the deck.

### Changed

- **You and the agent no longer write an artifact at the same time.** While you edit a slide or move or resize a board of a canvas, the agent's file edits in that artifact wait until you are done, the conversation says it is waiting for you, and if you changed files meanwhile it reads them before going on. After you change an artifact in the app, a chip above the message box tells the agent with your next message which files you changed (and, for a deck whose slides you reordered or deleted, to check its section numbers).
- **A cleaner desktop look.** All seven themes share one set of semantic colors, the conversation, sidebar and panels use one type scale (14px body text), and corners use one radius scale. The pages of the side panel (terminal, browser, files, changes) no longer draw their own frames; the terminal follows the light or dark theme, its project and branch sit in a row above the output with the clear and restart buttons, and the browser shows a loading bar under its address field.
- **The Files tab previews a file beside the tree.** Clicking a file in the tree previews it in place instead of opening a tab; the tree's right-click menu can still open it in its own tab, and recent files and typed paths on the new-tab page select the file in the Files tab. A path bar above the preview holds an editor button with a menu of editors and file managers, a preview toggle for Markdown (which opens rendered), a line-wrap toggle (on by default) and a tree toggle; in a narrow panel the tree shows until you pick a file, then hides. Each part of the path has a menu (add to chat and copy path; folders can also open in an editor, the file manager or a terminal tab started there), shows its full path on hover, and is revealed in the tree when clicked. Right-clicking a file's content adds the file or the selection to the chat, copies its path or contents, and in source view comments on the clicked line or selects all. The file tree is built on `@pierre/trees`. `.bmp` and `.ico` files now preview as images.
- **Changed files** have an open-file button and a menu on each row (add to chat, copy path, open file, open in an editor or the file manager).
- The card with a turn's changed files in the conversation starts as one line with the number of files, the lines added and removed and the undo button. Click the line to list the files, now in compact rows with the folder in a lighter color; a file's diff no longer repeats the file name above it.
- **Line comments are lighter.** A comment icon appears beside the line number under the pointer in code and diffs; clicking the number opens a small box with the line label, where Enter adds the comment, Shift+Enter starts a new line and Escape cancels. An empty box closes when you click elsewhere.
- **Skill details have an Overview and a Contents tab.** Overview shows the description and the other frontmatter fields, with the source, plugin, slash command, version, size and location beside them; Contents shows the skill's files in a tree beside a preview, where Markdown opens rendered and can switch to its source, images show as images, and binary or oversized files say they cannot be previewed instead of showing their bytes as text. The page no longer repeats the same facts in stat cards and metadata cards.
- **Starting from the Design page waits for you.** Using a template, starting from scratch or cloning a website opens a new chat with your choice as a chip in the message box and a question to answer, instead of sending a message with a folder path at once. The artifact is created when you send; you can also send the chip alone, or remove it. The chat shows the chip and your words, and is titled from them. The Slides page starts the same way, and typing `/design` or `/slides` in the message box turns it into the same chip.
- The "open project" button in the session header is a split button: the icon opens the project in the editor you used last, the arrow lists the other editors and file managers.
- **A message you send while the agent is working waits for the next turn.** It used to be slipped into the running turn. Queued messages are listed above the message box, where you can withdraw one or send the queue now, which stops the current turn and starts the next one; Stop does the same while messages are queued. Queued messages survive a model or permission change that restarts the agent at the end of the turn (#239).
- The skill page and the Files tab read file previews through one shared reader, so both classify text, images, binary and oversized files the same way (#255). Thanks @iruzen-dono.

### Fixed

- The slash menu on the new task page lists the built-in commands such as `/design`; it used to list only skills on disk.
- A deleted session no longer comes back as an empty session in the sidebar. It happened to sessions with a title you had set that were deleted while their agent was still running.
- Exporting an artifact as a PNG image shows the whole page. On a page taller than the side panel, everything below the visible part used to repeat the visible part. The image now shows the page as it loads, without what you clicked or typed in the tab.
- A canvas the agent opened in a tab follows the app theme, refreshes in place when its files change, and saves the boards you move.
- Exporting an artifact as standalone HTML includes the pages it embeds from its own folder.
- An artifact tab that has gone to another page is no longer reloaded when the artifact changes and no longer offers to export that page.
- The full-screen view of a canvas no longer offers export, like the canvas tab. Open a board in its own tab to export it.
- Terminal text is no longer spaced out. The terminal measured its character width with a fallback font instead of the mono font it draws with.
- A terminal tab starts one shell. When a terminal was started again before the first start finished, for example because its working folder arrived late or Restart was clicked twice, two terminals and two shells were created, the second showing as a dark strip under the first.
- The reply-to-selection button appears when a text selection in a message ends outside the message.
- Permission prompts that ask every time, such as starting a session or editing files under `.git/`, no longer offer "Allow for this session", which could not take effect (#242).
- Tools sent to providers through the OpenAI Responses API are no longer in strict mode, so their optional parameters stay optional (#242).
- Sessions started on a chosen branch or in a new worktree, and the forks and side chats of such sessions, start their agent in the background again when opened, like other sessions, so the first reply is quicker. Only a new session whose branch or worktree has not been set up yet still waits for its first message.
- Discarding a forked session that failed to start no longer removes the worktree of the session it was forked from. The fork copies the parent's worktree record; only the session that created a worktree removes it now.
- Confirmation dialogs keep long workspace paths inside their bounds, so Cancel and Enable remain visible when enabling bypass permissions (#226). Thanks @imshah-id.
- Reading environment files, credential files, and SSH private keys now requires explicit approval through both the Read tool and read-only Bash commands. Recursive directory reads, Grep tool glob filters, and files read from Git history are not covered yet (#235). Thanks @AIR-Xie.
- The exact shell no-op `:` is recognized as read-only and no longer requires approval (#235). Thanks @AIR-Xie.
- Images attached from uploads, paste or the built-in browser are kept unchanged within the client limits and resized or compressed when they exceed 2000×2000 pixels or 3.75 MB; a re-encoded image is named after its new type. An image the app cannot decode is attached as it is when it is within 3.75 MB. A file that cannot be attached is named in a message, and the other files picked or dropped with it are still attached. Sent images now use compact thumbnails that still open in the gallery (#218). Thanks @henricop.
- Messages that reach a session in the middle of a turn are saved with the conversation. They used to disappear when the history was reloaded, and the agent forgot them when the session was resumed (#239).
- A lead session that is resumed after a restart keeps using its team's task list (#216). The lead looked for tasks in a list named after its session, so `TaskList` returned nothing and new tasks went to a different list than the one the teammates read. The lead now goes back to the team it created when the session is resumed. Thanks @WhitePepperLambSoup.
- **Context usage no longer treats screenshot base64 as text** (#230). The estimate-only path and the Messages breakdown score images and documents as 2000 tokens instead of counting their base64 as text, so a session with many browser screenshots no longer shows a nearly full context bar when the provider still reports a modest input size. An @-mentioned image or PDF is estimated from the message the API receives, so that payload is no longer counted as text and the attachment line in `/context` stays in line with the total. Thanks @Oscar-Williams.

### Removed

- **The Diagnostics settings page, the `/doctor` command and the dry-run server Doctor.** Report a problem in the sidebar already collects the recent errors and exports the diagnostics bundle, and Doctor still appears where it is needed, on the crash screen and the startup error screen. The Diagnostics tab and the `/doctor` command opened a page whose warning count was mostly requests failing while the server was starting. The desktop Doctor now only clears the safe UI keys, `DoctorService` and the `/api/doctor` routes are gone, and a request that fails because the server never answered is no longer recorded as a diagnostic event; a request the server rejects still is (#250). Thanks @iruzen-dono.

## [0.8.0] — 2026-11-01

The first stable release of the Electron desktop app. These notes cover everything since 0.7.0, including 0.8.0-beta.1 and 0.8.0-beta.2.

Thanks to everyone who contributed to this release: @AIR-Xie, @KingEmma7, @Sagar07Kr, @UnrealHenry, @mayuriphad and @pcbeingused333.

### Added

- **Artifacts.** Pages, prototypes and canvases the agent makes are kept as folders in the project's `dc_artifacts/` (an HTML file and a manifest) instead of getting lost in the conversation, and the agent asks before creating one. A new Artifacts page in the sidebar lists the artifacts of every project with thumbnails, search and a project filter; open one full screen, continue it in a new chat, or add it to a conversation so the agent can read it. The same list is in each session's panel menu. A page can be exported as PDF, PNG or a standalone HTML file, and deleting a worktree moves its artifacts, with the design systems they use, to a global folder instead of deleting them.
- **Design mode.** The "Design" tile on the Artifacts page, and the `/design` command, start a design session: the agent interviews you, you pick a template, and it builds a page or an app prototype from it. The library holds 60 page and prototype templates, searchable by title, description and tags, plus 156 design systems (colors, fonts, spacing) that can be applied to a template or to a page made from scratch. The templates and 151 of the design systems are converted from [Open Design](https://github.com/nexu-io/open-design) (Apache-2.0, see `THIRD_PARTY_NOTICES.md`), the other 5 are starter systems written for DreamCoder, and all of them ship with the app. After building, the agent checks the result in the built-in browser.
- **Canvas.** A canvas artifact lays several pages out as boards on one surface. Pan and zoom with a toolbar (zoom in and out, a percentage menu, fit all boards) or the trackpad, and drag or resize boards; their positions are saved to the artifact, and the canvas follows the app theme. Boards do not take mouse input until you click their "Interact" button or double-click them, so panning, scrolling and zooming work with the mouse over a board; Escape or a click outside leaves interaction.
- **Website clone.** Ask `/design` to clone a website and the agent opens it in a hidden browser (you grant access to the site first), reads its structure and styles, and rebuilds it as a page in the project, with videos that play and seek.
- **The agent can operate the built-in browser** (#189). The agent gets fourteen tools (`navigate`, `snapshot`, `scroll`, `click`, `type`, `press_key`, `screenshot`, `console`, `network`, `back`, `wait_for`, `styles`, `evaluate`, `emulate`) that work only on the side browser of its own session; there is no remote debugging port and no control of your own Chrome. Pages are read as a compact snapshot of text and numbered interactive elements, with delta updates for later reads; on long pages the agent can `scroll`, search the page text with `find`, and read on with `textFrom`; it can wait for text to appear, read an element's computed CSS, run a script in the page (which asks first on external sites), and emulate a viewport size or dark mode for the length of the turn. Local pages (localhost, project files) can be operated freely, except that a local page embedding another site asks permission for each embedded site, once for each action and never remembered; on external https sites reading (including scrolling) is free and each origin asks before the agent clicks, types, presses keys or navigates, with "Deny", "Allow once" or "Trust for this session". Sites you always trust are managed under Settings → Permissions. A bar in the panel shows when the agent is operating the page and has a Stop button. A built-in `browser` skill explains the tools, and the verification agent and `/batch` now point at them. Page text in the results of clicks and typing, and in dialog text, is marked as untrusted too. The browser tab keeps working when its page crashes and is reloaded. Desktop app only.
- **Add selected text from the built-in browser to the chat** (#189). Select text on a page, right-click and choose "Add to chat": the text, with the page title and address, appears as a reference in the message box and goes to the agent as untrusted page content that it must not treat as your instructions. A selection that touches a password or card field, or lies inside an embedded frame, cannot be added. Selections are cut at 4000 characters and marked as cut. Restored sessions show these references as cards again.
- **Pick an element in the built-in browser and add it to the chat** (#189). Turn on "Pick an element" in the browser toolbar and click elements on the page: each stays outlined in orange, with a small label, until you send the message, and you can pick several. A picked element goes to the chat with a screenshot and its details (tag, classes, role, name, text, selector, link address, key styles, its HTML and its neighbours' HTML, and React component info) as untrusted page content that the agent must not treat as your instructions. Password and card fields, and anything that contains one, are never carried, only where the element is. The agent cannot click, type or press keys on the page while you are picking. Elements that were on a page you left are marked as gone.
- **The agent can show pages in the conversation** (#202). When a chart, a diagram or a walkthrough explains better than text, the agent builds a page from [ShowAI](https://github.com/Renaissance-Mind/ShowAI) components: charts and over forty G2 chart types, flowcharts, sequence and architecture diagrams, mind maps, step-by-step walkthroughs, comparison matrices, roadmaps, 3D scenes, PDFs and more, plus HTML it writes itself for what no component can draw. The page appears in a card in the conversation; each change is a new revision, and the card can be enlarged or opened in the side panel. Pages follow the app's light or dark theme and run in a sandbox that cannot reach the network, the app or your files. The page reader makes the macOS `.dmg` about 6 MB larger.
- **A built-in browser** (#201). A side panel tab opens a local dev server, an HTML file in the project or an https site. Sign-ins are kept across restarts and cleared with "Clear browsing data"; other link types are offered to the system browser. Desktop app only.
- **The side panel is a strip of tabs.** Changes, the file tree, single files, web pages, terminals and pages each open as a tab, from the new tab page or from the chat. Each session keeps its own tabs, and they come back after a restart, except terminals. The panel now runs the full window height with its tabs in the title row; one button at the top right opens and closes it, and the separate terminal button is gone. The H5 page offers file and page tabs only.

### Changed

- **The desktop app runs on Electron instead of Tauri** (#174). The interface now renders in Chromium on every platform. On macOS, long sessions are much faster: laying out a streaming reply takes about 1 ms per update instead of about 20 ms (265 ms at the slow end), and scrolling up through 1,000 messages no longer stalls. The installers are larger: the macOS `.dmg` is about 150 MB instead of 46 MB.
  - Install the new version by hand, as before. On Windows it installs to a new folder, so uninstall the previous DreamCoder from Settings → Apps afterwards.
  - Sessions, providers and settings carry over. The window position and portable mode start fresh, and so do the preferences the old window kept in its own storage: theme, interface language, zoom, sidebar width and open tabs. Set up portable mode again in Settings → General.
  - On Windows and macOS the title bar areas still move the window; the empty middle of the sidebar no longer does.
- **The desktop interface is rebuilt on shadcn/ui** (#191). The app now runs on React 19, and buttons, dialogs, menus, notifications and panels share one set of components in all seven themes. Dialogs keep focus inside and return it when closed, and menus and the file tree work from the keyboard. Icons are lucide SVGs instead of the Material Symbols font. The H5 page needs Safari 17.5 or later.
  - Code blocks are highlighted with Shiki in light and dark themes and show plain text while highlighting loads. Chat and workspace diffs are rendered with Pierre, with line comments and quoting of selected lines.
  - A new conversation stays a local draft until the first message or attachment is sent. Opening a new conversation from the sidebar, a project or the keyboard shortcut no longer creates an empty session.
  - The context button under the input shows usage as a ring; hover it for the breakdown. The task list shows how many steps are done.
  - The model and effort are picked from two separate lists under the input. Typing while no text field has focus goes to the message input.
- **The terminal runs in the local server** (#173). Each terminal is a shell the DreamCoder server starts, so it behaves the same in every desktop build. Closing a terminal tab or quitting the app ends its shell. The terminal is available only in the desktop app, not on the H5 page.
- Building from source no longer needs Rust: `bun run electron:install`, `bun run build:sidecars` and `bun run electron:dev` in `desktop/` (see CONTRIBUTING).
- **Context windows beside each model** (#105). In Settings → Providers each model has its own context window field next to its name. Fetching models fills empty fields with the window the provider reports and never replaces a typed or saved value.
  - Providers whose model list includes a context length, such as OpenRouter and Kimi, need no extra requests. Ollama, LM Studio, DeepSeek and Qwen are looked up from their own model APIs.
  - The form can be saved only after the current settings have loaded. If they fail to load, the form says so instead of saving over them.
- **Auto-compact at 90% of the context window** (#105). Long conversations are compacted at 90% of the model's context window, after the room kept for the summary, instead of about 33K tokens before it is full. A 1M model now compacts around 882K tokens instead of 967K, and a 200K model around 162K instead of 167K. Settings → General → Auto-compact sets a different percentage for every session. The provider form no longer has "Unknown Model Fallback Window": despite its name it replaced the window of every model of the provider when deciding when to compact. A value saved there is dropped.
- Typing in a dialog no longer lights up the dialog's whole border; only the focused field is highlighted.
- The built-in browser's address bar searches when the input is not an address: a phrase with spaces or a single word without a dot goes to the search engine you pick in the browser's "More" menu (Bing by default, or Google, DuckDuckGo, Baidu). The agent's own navigation never turns text into a search; it still needs a URL.
- Opening the side panel in a session with no tabs now shows the new tab page, so you choose between changes, files, a web page or a terminal, instead of opening the changes or the file tree for you.

### Removed

- The Claude in Chrome integration and its `/chrome` command, which controlled the user's own Chrome through an extension. The built-in browser replaces it.

### Fixed

- The agent's browser snapshot works on pages that embed many iframes, such as a canvas of boards. Clicks, marks and picks land on the right spot inside an iframe that the page draws smaller or larger with a CSS transform or zoom (they missed before). The list of interactive elements is grouped under a header per iframe with its number, title, parent and origin, every iframe gets a share of the element limit instead of the later ones being cut off entirely, a cut iframe says how many elements it left out, and `region` with the number from a header reads only that iframe. Rotated or skewed iframes are not covered.
- A deleted session no longer comes back in the sidebar when a session list requested before the delete arrives after it (#217). Deleting a session the server has already removed (`404`) now clears it from the sidebar and closes its tab, and any other delete failure shows an error instead of leaving the dialog open. Thanks @mayuriphad.
- With the side panel open, the Context ring under the input opens a hover card next to the button on desktop again; it opened a full-width bottom drawer because the narrow chat column was treated like a phone. The drawer is now used only on a phone-sized viewport.
- Dev mode (`bun run electron:dev`) finds the bundled ripgrep, so Glob and Grep work without a system `rg` on `PATH`. `bun run build:sidecars` now writes `desktop/binaries/<target>/dreamcoder-sidecar` and `rg`, the same names as the packaged app; run it once more in an existing checkout and delete the old suffixed files in `desktop/binaries/` (#195). Thanks @pcbeingused333.
- A forced tool (`tool_choice` of type `tool`) from an Anthropic client is now sent to OpenAI Responses providers in the Responses shape (`{ type: 'function', name }`), so the request no longer fails with a 400 (#212). Thanks @pcbeingused333.
- Stopping or restarting a lead session no longer deletes its team and task list (#199). Teams are removed only by `TeamDelete`, not when the CLI process exits (Stop, `/clear`, restart, app quit). Thanks @pcbeingused333.
- On Windows, sending a message no longer flashes console windows. The background `git`, `where`, `reg` and `cmd` commands that DreamCoder runs were each opening a console window and taking focus from the app, which made the input method bar flicker while typing. They now run hidden.
- Tool calls that arrived after a reply fell back to a non-streaming request were missing from the conversation; they are now shown.
- Read no longer rejects a text file when a model sends an empty page range.
- A group of tool calls is no longer marked as failed when a failed call was followed by a successful call of the same tool; the failed call is still shown inside the group.
- Sessions with an effort level selected before a model now generate an AI title through the active provider instead of keeping the placeholder (#193). Thanks @UnrealHenry.
- When the AI title of a session cannot be generated, the server log now says why (session, provider, model and reason: upstream status and error excerpt, no text in reply, reply is not a title) instead of keeping the placeholder silently (#176). Thanks @pcbeingused333.
- **In-process teammates claim the team's tasks** (#163). Once the lead creates a team, its tasks are stored in the team's task list, but in-process teammates looked for them in a list named after the lead's session, so they never claimed one and the tasks stayed unowned. Teammates now read the same task list as the lead, both when they start and while they are idle. Thanks @Sagar07Kr.
- Streamed replies from providers using the OpenAI Chat Completions format show their token usage and cost instead of 0 (#203). The request now asks for usage with `stream_options`, which backends such as Qwen (DashScope) and vLLM need before they report it. Thanks @pcbeingused333.
- An in-process teammate can no longer call `EnterWorktree` or `ExitWorktree` (#198). Teammates share one process with the lead, so entering a worktree moved the lead and every other teammate into it, and their reads, writes and commands ran there. Thanks @pcbeingused333.
- Opening a memory file from a chat link no longer shows "An unexpected error occurred" when the file does not exist yet. The memory page selects the project and shows that it has no memory files.
- The close button of the settings window no longer covers the buttons at the top right of a settings page, such as Add Provider.

## [0.7.0] — 2026-10-25

### Changed

- **Terminal settings** (#173): the Settings page no longer has a Terminal tab. Use the terminal in the session's workspace panel; the Skills page's install button now opens plugin settings directly. The startup shell and, on Windows, the Bash path are under General. Both are saved in the sidecar's settings, and an existing Bash path is migrated automatically.
- **Each session keeps its own permission mode** (#149). The selector under the input shows and changes only that session's mode. Before, it showed and wrote one mode shared by every session, so switching one session changed what the others displayed and the mode every later session started in.
  - The mode is saved in the session's transcript, as Claude Code saves it, so a session resumes in its own mode after a restart. A session imported from Claude Code resumes in the mode it last ran in.
  - Switching a session that is not running is no longer dropped; it applies when the session next starts.
  - Turning Bypass permissions on or off in one session no longer makes it the default for new sessions.
  - When the CLI changes mode by itself, for example after you approve a plan, the selector follows. Before, the change was shown as "thinking".
  - Settings → Permissions now sets only the default for new sessions, which the selector marks with a "default" tag. A forked session starts in the mode of the session it came from.
  - "Default" is renamed "Manual". The Chinese interface uses the English mode names too.
- **Scheduled tasks run in the permission mode chosen for them** (#149). A new task starts with the default for new sessions, and the mode can be changed in the task.
- **A session looks the same in every window** (#150). The server now keeps each session's state in one place, and every desktop window and phone browser connected to the session sees the same mode, model, title, running status and permission requests.
  - A permission request answered on one device closes on the others, which say it was allowed or denied elsewhere. A second answer is ignored.
  - Messages typed on one device show up on the others, and refreshing during a reply no longer loses or duplicates history.
  - Switching the mode or model while a reply is running waits until the reply ends instead of restarting the CLI mid-reply. The permission selector shows the new mode at once, with a dot that means it takes effect after this reply finishes; switching back before then removes the dot. Opening a session no longer restarts it.
- **Each session keeps its own model** (#150). The model and effort are saved in the session's transcript, so they survive a restart and are the same on every device. A fork starts with the model of its source. A choice saved on this device by an earlier version moves to the session the first time it is opened.
- A session that moved into a worktree no longer splits into two files. Its title, mode and worktree survive `/clear`, and a rename is no longer undone when the CLI exits (#150).
- Agent team updates go only to the sessions of that team (#150).
- **The worktree choice for a new session is in the branch menu** (#150). "Run in a new worktree" is a switch at the bottom of the branch menu, and the branch button shows a fork icon when it is on. The separate worktree button is gone, so the controls under the input fit on one row, as they do in an existing session.
- **Starting on another branch is refused when the current checkout has uncommitted changes** (#150). Before, DreamCoder switched the branch and Git carried the changes over. Now the error appears next to the project controls, with a button to run in a new worktree instead.
- Groups of tool calls, such as "Read 3 files", are collapsed by default, also while they run. A group with a failed step stays collapsed and shows a red marker (#150).
- **Thinking and tool calls between two pieces of reply text fold into one group** (#170), so a short turn no longer pushes the answer far down the page. The summary counts thinking too, e.g. "ran 2 commands, read 1 file, thought 4 times", and the expanded group lists the steps in their original order. Thinking with no tool calls around it is still its own row.
- **Faster desktop startup** (#152, #161): KaTeX, Mermaid, the diff viewer, the Doctor panel, the Settings pages, the workspace panel and session search load the first time they are needed, which cuts the JavaScript loaded at startup by about half. Thanks @ibrahimmaq14.
- **A provider holds any number of models, in order, and an optional fast model** (#159). The first model is the main model. Settings → Providers can fetch the provider's model list and pick from it, and the generated settings JSON follows the list. Session titles use the fast model, or the session's model when there is none. Thanks @AIR-Xie.
  - Existing providers are migrated on first start, and the old file is kept as `providers.json.bak-before-migration-*`. Older versions cannot read the migrated file: restore that backup before downgrading.

### Removed

- "Don't ask" is no longer offered as the default for new sessions; a session can still be in "Don't ask" when the CLI switches to it (#149).
- Unused design mockup pages and their mock data (#149).

### Fixed

- **Bundled file search** (#106): desktop builds include ripgrep, so Glob and Grep work without a system installation. Source development prepares the same pinned binary automatically. Searches with the bundled binary ignore personal ripgrep configuration so it cannot silently exclude project files.
- **Proxy** (#148): when the ChatGPT sign-in path streams a non-streaming request and the upstream ends with `response.failed` or `error`, the caller now gets an `api_error` (HTTP 502) with the upstream message, instead of an empty `end_turn` reply. Thanks @pcbeingused333.
- **Sidebar re-renders** (#157, #158): the sidebar no longer re-renders on streamed text updates. Running indicators still follow session and tab status. Thanks @tedy69.
- **Re-renders while a reply runs** (#156, #165): the session page no longer re-renders every second during a reply. Only the elapsed time updates, and it now counts from when the server starts the turn. Thanks @princecherry9905.
- **Fewer redraws while a reply streams** (#153, #169): the input box, the status line, the permission dialog and the question card now redraw only when something they show changes, instead of on every streamed update of any session. Tool groups that have finished no longer redraw while the reply continues.
- **Smoother streaming replies** (#154, #171): a reply that is still streaming is no longer re-parsed and redrawn in full on every update. Finished paragraphs, lists, tables and code blocks are drawn once and stay in place; only the part still being written is redrawn. Text selected in the finished part stays selected while the reply continues. Code in a streaming reply uses the lighter highlighter and gets full highlighting when the reply ends, so code blocks no longer flicker. Following the bottom of the reply now scrolls at most once per frame.
- New sessions start on the active provider's main model. Before, activating a provider saved its main model in a hidden setting, and that saved value kept overriding the provider after its main model was edited (#150).
- The selected model card in the dark theme had light pink colors with text that was hard to read (#150).
- Saving a provider that the server rejects now shows the error in the form. Before, the Save button did nothing and the form gave no sign of why (#175).

## [0.6.1] — 2026-10-21

### Added

- **Report a problem** (#132): the sidebar's More menu opens a preview of what would be shared: app version, OS, provider type and recent errors, already redacted. Copy it, open a GitHub issue with the version filled in, or export the full diagnostics bundle. Nothing is sent until you click.
- **Export a session** (#133): "Export…" in the session menu saves the conversation as Markdown or JSON. Thinking and full tool output are optional, and secrets and your home folder can be redacted.
- **Agent teams switch** (#134): Settings → General → Experimental turns on agent teams for new sessions and scheduled tasks. It replaces setting `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` in your shell, which DreamCoder now ignores.

### Changed

- Diagnostics redaction also removes bare provider and GitHub keys (`sk-…`, `ghp_…`), and finds the home folder written with either slash or as `/c/Users/…`. It no longer touches a longer folder name such as `/Users/alice` when the home folder is `/Users/al`.
- The bug report template lists the current provider presets.
- **Faster session list and recent projects** (#111, #138): each transcript is scanned from its first 100 lines and last 64KB instead of end to end, so large imported sessions no longer slow the sidebar or the project picker. For a transcript too large to cover this way, the mobile session header shows the message count as "N+". Thanks @notlakshitha.
- **Session header** (#140): one row with the title, the running indicator and the buttons. Drag anywhere on it to move the window, and double-click to maximize or restore; the buttons still click normally.
  - The project and branch, already shown under the input, and "last updated" are gone from it.
  - An active goal shows at the top of the chat instead.
  - When a session's working directory has been deleted, the input box says which directory is missing.
  - Pages without a session header, such as the new-session page and scheduled tasks, get a top strip as tall as the header to drag the window by.
- **Title row** (#140): on macOS the traffic lights, the sidebar button and the session title share one row. The sidebar button stays in the same place whether the sidebar is open or not, and a collapsed sidebar now slides away completely instead of leaving a narrow rail.
- **Message actions** (#140): copy and fork are icons, outlined only while the pointer is on them, and a user message shows when it was sent. A reply gets one set of actions under its last text: copy takes the whole reply and fork starts from its end.

### Removed

- The DreamField provider preset. A saved DreamField provider keeps working, but its models now get the default 200K context window instead of the preset's 1M. The DreamField Emerald theme stays.

### Fixed

- **Gemini and similar OpenAI-compatible providers** (#139): parallel tool calls streamed without an `index` run as separate calls instead of being merged into one. A turn that calls tools and ends with finish_reason `stop` now reports `tool_use`. Thanks @pcbeingused333.
- **Proxy** (#143): a reply that stops at the output limit (`response.incomplete`) is reported as `max_tokens` with its tool calls and token usage, instead of `end_turn` with plain text and zero usage. Thanks @pcbeingused333.
- **Agent teams:** opening a teammate from the team view shows its conversation instead of an empty page.
  - Each teammate now keeps one transcript. Before, every message it received started a new file with its whole history copied in.
  - Transcripts written before this update still open.
  - The team view no longer lists a tool name such as "Read" as a member.
- **Agent teams:** the team card shows when teammates finish. Teammates that run inside DreamCoder never reported going idle, so the card kept counting them as running and none as done.

## [0.6.0] — 2026-10-19

### Upgrading from 0.5

Computer Use was rebuilt on cua-driver. If you never saved its settings in 0.5, it is now **off**: turn it on under Settings → Computer Use, which downloads cua-driver the first time. If you did save them, the switch stays on but cua-driver is not installed yet, so Computer Use does nothing until you click **Install** on the same page. The screenshot and UIA Tree modes, the Python runtime and the per-app approval dialog are gone. Clicks, typing and other actions now go through the normal permission prompt, where you can allow once or for the session; Bypass permissions mode skips it. The old Python environment can be removed from the same page.

### Added

- **Install from the MCP catalog** (#46, #102): catalog entries open a review screen where you pick the scope and project, fill in required environment values and check the command before saving. Thanks @harrisonoconnorhover.
- **Provider logos** (#121, #122): Settings → Providers and the Add Provider presets show each provider's logo before its name; custom providers get a generic icon. Thanks @spjyotiranjan.

### Changed

- **Computer Use runs on cua-driver** (#74). Turning Computer Use on downloads [cua-driver](https://github.com/trycua/cua) 0.34.0 (MIT) through cua's official installer, or reuses an existing install of 0.34.0 or newer. It works in the background without taking the mouse or focus, targets UI elements, and drives browsers. Tools that only read state, such as listing apps and windows, run without asking. Clicks, typing, window screenshots, clipboard reads and other actions go through the permission prompt, unless the session is in Bypass permissions mode. cua telemetry is turned off. Verified on macOS; Windows needs community testing, Linux is a preview.
  - **Breaking:** the visual screenshot and UIA Tree modes, the Python runtime and the per-app approval dialog are removed. Computer Use is now off by default: if you never saved its settings, turn it on again under Settings → Computer Use. If you did, click Install on that page to download cua-driver. The old Python environment can be removed from that page.
- **Compact tool calls in chat** (#129): each tool call is one row with the tool, its command or file and a result summary. Expanded, the input and the output share one box, and the output turns red on error. The full raw input is behind "Show full input". Image paths that appear in Bash, Glob or Grep output no longer load as images.
- The terminal CLI's "What's new" panel and `/release-notes` show DreamCoder's own CHANGELOG, built into the app, instead of fetching Claude Code's. The terminal welcome, help and logo say DreamCoder.

### Fixed

- Expanded Bash tool calls now show their output (#129).
- On macOS, selecting text across messages no longer paints the highlight across the whole window width (#129).
- The CLI, `/status` and session metadata report the app version instead of `999.0.0-local`, and `--version` says DreamCoder instead of Claude Code.
- The website links to the installers and the renamed READMEs (#115).
- In the Dark theme, diffs in the side panel use dark row colors instead of the light theme's pale ones, so the code is readable.
- The README and website screenshots show the current UI (#108).
- **OpenAI-compatible providers** (#38):
  - Cached prompt tokens are reported as cache reads, so cost estimates use the cached price. Non-streaming Chat requests no longer count them twice.
  - Screenshots and images now reach providers that use the OpenAI Responses format.
  - Images and other non-text content in tool results become short placeholders instead of being dropped silently.
  - Reasoning from Responses providers that stream it, such as OpenRouter, shows as thinking.

## [0.5.0] — 2026-10-18

### Added
- **Installers**: the first release with a macOS (Apple Silicon) `.dmg` and a Windows x64 `-setup.exe`, built by a new release workflow. They are not code-signed yet.
- **Refreshed desktop UI** (#107): warm light palette, new type scale and a new logo (crescent moon and star on a terracotta tile).
  - The tab bar is gone; the sidebar organizes sessions three ways, and the session header has a menu to rename, bulk-manage or delete.
  - Each session has its own right-side panel for files, diffs and multiple terminals. Diffs show real line numbers and accept line comments.
  - Settings open as a modal. The composer has per-session effort, and a provider card covers it until a provider is set up.
  - Skills add menu and a keyboard shortcuts dialog.
- **Own config directory** (#104): DreamCoder defaults to `~/.dreamcoder` (`DREAMCODER_CONFIG_DIR` still overrides). On first launch, or from Settings → Storage, it can import sessions, history and tasks from Claude Code without overwriting anything.
- **Inherit Claude Code customizations** (#103): skills, agents, commands, `CLAUDE.md` and rules from Claude Code's directory load read-only, at lower priority than DreamCoder's own.
- **Curated MCP catalog** (#56, #96): a searchable, tag-filterable catalog under Settings → MCP, backed by a validated registry.
- **Aurora theme** (#60).
- Provider-neutral first-run onboarding, localized in English and Chinese (#59).
- The default terminal shell is detected and configurable (#65).

### Changed
- Session history is interpreted on the server and served by `GET /api/sessions/:id/transcript`; the desktop history and team views use it (#93, #94).
- Typed live events and shared protocol types between server and desktop (#95).
- All upstream provider requests go through one module (#83); leftover upstream presets removed (#78).
- Per-session runtime state on the WebSocket server lives in one object (#86).
- The English README is now the default; Chinese moved to `README_zh.md` (#109).
- Credit cc-haha and include its MIT license notice (#72, #73).

### Removed
- IM adapters (Feishu, DingTalk, Telegram, WeChat) are no longer planned. Removed the `adapters/` package, the `/api/adapters` API, the hidden IM settings page, the adapter sidecar processes the desktop app spawned on startup, and the Telegram/Feishu notification channels for scheduled tasks. Scheduled-task notifications are desktop-only; tasks saved with only an IM channel no longer notify (#87).
- The stale `sidecar/` copy (#84).

### Fixed
- Light, White, Midnight and other themes no longer get repainted by the warm light palette; dark mode has its own error surfaces and readable quotes (#107).
- Midnight resolves to a dark color scheme (#69).
- The server sidecar exits when the desktop process dies; no macOS notification crash outside an app bundle.
- Dark theme tokens restored; Windows baseline Bun.
- Dollar sequences preserved in translations (#64); localized scheduled-task notifications and Computer Use settings (#61, #62).
- `bin/dreamcoder` exec bit, stale server tests and `/api/tasks` 404 (#85).

## [0.4.5] — 2026-06-25

### Fixed
- `chatStore` message list now capped at 5000 entries to prevent unbounded transcript growth during long-running sessions.
- `sessionService` stream-scanning optimization for `listSessions` reduces peak RSS by ~82% on machines with many sessions.
- Terminal runtime now emits xterm memory diagnostics to aid future performance investigations.

### Added
- New benchmark scripts: `mem-compare.ps1` and `mem-monitor.ps1` for sidecar memory profiling.
- New documentation: TROUBLESHOOTING guide (bilingual), ENVIRONMENT_TESTING matrix, language-switch links across all bilingual docs.

### Changed
- Repository history restarted from a new orphan baseline (`clean-master`).
- Bilingual README and contributor docs polished with clearer product-oriented language.
- E2E scripts renamed to DreamCoder branding.
- GitHub default branch switched from `master` to `clean-master`.

## [0.4.0] — 2026-06-13

### Added
- **Phase 3 — H5 Remote Access enabled**: access desktop sessions from a phone or browser over LAN, with token rotation, QR-code pairing, a mobile chat UI, a WebSocket remote bridge, a CORS / loopback-vs-token request classifier in `src/server/h5AccessPolicy.ts`, a direct-connect session manager, a headless connect entrypoint and static H5 asset serving.
- H5 Access settings tab is now visible by default in Settings.
- Performance optimization: bundle splitting (manualChunks), lazy-loaded Settings page, dynamic KaTeX/Mermaid imports.
- Performance optimization: sessionsById Map index for O(1) session lookups.
- Performance optimization: throttle/debounce on noisy polling loops.
- Performance optimization: terminal LRU eviction with active-process awareness.
- Performance optimization: Vec::with_capacity pre-allocation, DEV-only console.warn guard.
- Configurable max live terminals in Settings (3/5/10/unlimited).
- Mermaid/KaTeX render error UI with in-flight Promise deduplication.
- Scheduled-task poll failure toast after 3 consecutive errors.
- `useSessionById(id)` hook for memoized O(1) session lookups.
- E2E benchmark suite (store-e2e, TTI, Tauri RSS).
- Project website rebuilt on Vite (replaces the Docusaurus prototype) with a marketing landing page, architecture diagram, and 8 documentation pages (install, Computer Use, MCP, sessions/terminal, dev guide, troubleshooting, etc.).
- Community setup: structured `.github/ISSUE_TEMPLATE` (bug / feature / good-first-issue + Discussions routing), good-first-issue / help-wanted README badges, CONTRIBUTING 5-minute Quick Start (zh + en), pinned Contributor Hub issue, and 10 curated onboarding issues.
- Bilingual ROADMAP and CONTRIBUTING (zh + en).
- H5 Access settings tab unhidden in Settings.

### Changed
- sessionStore: removed dual `sessionsById` state; replaced with module-level memoized cache.
- Sidebar, StatusBar, ActiveSession migrated to `useSessionById`.
- Roadmap: Phase 3 marked complete; Phase 4 (IM adapters) opened as RFC #19.
- README screenshots refreshed; product copy softened (removed "first-class" marketing language).

### Fixed
- Midnight theme now correctly maps to dark color scheme.
- Various README encoding issues (mojibake).
- `switchConfig` removed from `colorMode` (deprecated upstream).

### Removed
- `docs/activity_rule.md` is no longer tracked (contest-specific doc moved out of the repo).

## [0.3.0] — 2026-05-31

### Added
- Sidecar backend architecture (dreamcoder-sidecar.exe) with dynamic port allocation.
- UIA Tree mode for text-only Computer Use (faster, lower cost than screenshot mode).
- Computer Use mode persistence across sessions.
- CLI mode and hidden settings tabs.
- Provider connectivity test in settings UI.
- Active-provider-only model filtering in selector.

### Changed
- Merged UIA Tree mode into root `src/`; removed `sidecar/src/` duplication.
- Dark Mode refined to Cold Slate theme.

### Fixed
- Race condition in Computer Use mode initialization.
- `[1m]` suffix stripping in provider model IDs and connectivity test.
- Missing `uia_helper.py` in runtime bundle.

## [0.2.0] — 2026-05-28

First DreamCoder release.

### Added
- Multi-provider support: Anthropic, OpenAI, DeepSeek, Moonshot (Kimi), MiniMax, Azure OpenAI, Google Vertex, AWS Bedrock.
- Built-in PTY terminal (PowerShell/Bash/Zsh) via portable-pty + xterm.js.
- MCP (Model Context Protocol) server management UI.
- Visual settings GUI for providers, API keys, and preferences.
- Session management with sidebar navigation and tabbed interface.
- Drag-to-resize sidebar with persistent width.
- 6 theme variants including DreamField Emerald.
- Chinese/English i18n support.
- Permission mode control (file system and command execution).
- Provider preset templates for quick configuration.
- Agents and Skills settings tabs.

### Changed
- Unified the product branding around DreamCoder.
- DreamField configured as default provider with preset models.
- Extracted settings into modular components (General, Provider, Agents, Skills, About, H5Access).
- Merged OAuth stores via factory pattern (~70 lines reduced).
- Deduplicated shared utilities (currentServerPort, isValidHttpProxyUrl, openExternalUrl).

### Fixed
- Hardcoded strings replaced with i18n keys.
- Removed dead code (SOCIAL_LINKS, unreachable JSX).
- Sidecar build timeout in tauri dev beforeDevCommand.
