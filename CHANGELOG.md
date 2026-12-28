# Changelog

## 0.17.7 — 2026-12-28

- Fixed the voice button showing the browser's raw “Requested device not found” error. `getUserMedia` failures are now mapped to readable localized messages (missing device, permission denied, device busy/unreadable, unsupported settings, aborted); a device pre-check via `enumerateDevices()` reports “没有检测到可用的麦克风…” without triggering a permission prompt when the browser lists no audio input.
- Composer interaction polish: the hint now adapts to state (`Enter 发送 · Shift+Enter 换行` when idle, adds `· Esc 停止` while a turn runs, dictation hint while recording); touch keyboards use Enter for a newline and send via the Send button (`enterkeyhint` follows); Enter during IME composition (`isComposing` / keyCode 229) never sends; focus returns to the composer after sending, picking files and closing the find bar; mobile spacing between the stop and Send buttons is 8 px.
- Tests: `.smoke/voice-ui-stop-test.mjs` covers the no-device pre-check and `NotFoundError` message mapping; `.smoke/phase-b-ui-test.mjs` covers composer hint, `enterkeyhint`, send disabled/enabled state, focus return, and touch Enter newline behaviour.

## 0.17.6 — 2026-12-28

- Review-driven polish for the voice capture bar and composer:
  - The waveform is mapped to the 80–3400 Hz speech band, left-aligned and kept at a 6 px minimum (no empty high-frequency bars), and the stop glyph is larger.
  - The timer is derived from a start timestamp (background-tab throttling no longer skews it); Escape also cancels while the final transcript is flushing; the textarea keeps focus when recording starts, so streamed partials and Escape work immediately.
  - While recording, the composer hint switches to “正在听写 · Enter 发送 · Esc 取消” instead of disappearing; the flushing state groups spinner + “处理中” next to the cancel button; a screen-reader live region announces recording/processing and the timer is hidden from assistive tech.
  - Unified composer control sizing (32 px controls, 4/8 px gaps on the 4px grid, neutral disabled Send), mobile tap targets of at least 32 px (tool buttons, stop button, attachment remove), the recording label stays visible on mobile, and metadata text contrast/size was raised (chat path, session timestamps, sidebar version).
  - Extended `.smoke/voice-ui-stop-test.mjs` with a 390×844 mobile capture-bar check (no horizontal overflow, label visible, Escape closes) and `.smoke/voice-recording-mobile.png`.

## 0.17.5 — 2026-12-28

- Voice dictation now shows a Gemini/ChatGPT-style capture bar in the composer while recording: a live 16-bar waveform driven by the microphone spectrum (live sessions reuse the existing audio context analyser; whole-utterance recordings get one on the same stream; browser `SpeechRecognition` falls back to a synthetic pulse), a “正在录音” label, a running timer, and a square stop button that ends dictation and writes the final transcript into the composer. The other four tool buttons and the keyboard hint hide while recording, and the stop button sits next to Send.
- After stopping, the capture bar switches to a spinner + “处理中” until the final transcript arrives; the square button becomes an × that cancels immediately. Escape cancels dictation from the composer, and a microphone that stays silent for 4 seconds turns the label into a red “没有检测到声音” hint.
- Added the `stopSquare` icon and localized the new strings (zh/en). Updated `docs/VOICE-ASR.md`, `docs/UI-DESIGN.md` and both READMEs.
- Updated `.smoke/voice-ui-stop-test.mjs`: it now generates its own fake WAV and asserts the capture bar, 16 waveform bars that react to audio, the timer and recording label, the square stop button, stop/settle and send-cancel flows, saving `.smoke/voice-recording.png`.

## 0.17.4 — 2026-12-23

- The model panel is now generated entirely from settings.json: every `ANTHROPIC_DEFAULT_<ALIAS>_MODEL` mapping becomes a tile whose label is its `_NAME` (or the alias) and whose hint/tooltip is its target and `_DESCRIPTION`; `ANTHROPIC_CUSTOM_MODEL_OPTION` becomes its own tile. No alias names, targets or display names are hard-coded, and the fixed Sonnet/Opus/Haiku/Fable/1M preset list is gone. New-session model suggestions use the same list.
- `/api/config` exposes `models.aliasList` (alias, model, name, description) alongside the `aliases` map, plus `customDescription`. The current-model display and chat header chip resolve raw ids/aliases to the display name from settings.json (`resolveModelName`).
- Runtime state now carries `modelOverride`, so the panel highlights “默认” only while the session follows the settings default, and the custom ID field stays empty until the user picks a model.
- Unit tests and `.smoke/model-settings-ui-test.mjs` cover the dynamic alias table, display names, descriptions, the custom tile and the default highlight.

## 0.17.3 — 2026-12-18

- Localized the reasoning-effort selector: the top level now shows “最高” (English “Max”) instead of a bare “Max” next to 低/中/高/很高. The hint, the note under the selector, the “服务端默认” line and the switch toast all use the localized label instead of raw enum values (`max` / `xhigh`).
- Localized other raw English values that leaked into the Chinese UI: context-usage category names in the status tab (mapped from stable SDK ids with the original name as fallback), MCP server scope/source badges in the extensions tab, and the task drawer token count.
- Updated `.smoke/phase-b-ui-test.mjs` to expect the localized “最高” effort label.

## 0.17.2 — 2026-12-15

- Runtime state now reports the resolved default model (for example `deepseek-last`) after selecting the settings default, instead of leaving `state.model` empty until CLI init. The chat header and API clients consistently see the settings default.

## 0.17.1 — 2026-12-15

- The task drawer now shows foreground tool calls as well as background tasks. “Currently running” lists the active tool name, command/file detail (for example `Bash sleep 20`) and elapsed time, and offers “Stop current turn”. The header task count includes active tools, so clicking “Tasks” during a normal running turn is no longer an empty drawer.
- Added `DEFAULT_EFFORT` (default `max`). New and resumed sessions use max reasoning effort unless the session has an explicit effort override; set `DEFAULT_EFFORT=none` to let the model/CLI decide. The model panel shows low/medium/high/xhigh/max and displays the server default.
- Active tool details are carried through `currentTool`/`activeTools` state and refreshed after reconnects.
- Runtime and side-question defaults now fall back to the settings model (`~/.claude/settings.json` top-level `model`, e.g. `deepseek-last`) when a session has no explicit override, instead of leaving the model unset or using a stale runtime value.
- Extended `.smoke/task-drawer-live-test.mjs` to verify a foreground `sleep 20` tool appears in the drawer, and `phase-b-ui-test.mjs` to assert new sessions default to Max effort.
- Added `.smoke/notification-ui-test.mjs`: real-model turn verifies the running title badge, the completion notification, the pending-approval title badge and the approval notification while the tab is hidden; also added `.smoke/default-model-live-test.mjs` verifying `model: deepseek-last` from settings wins over `ANTHROPIC_MODEL`.

## 0.17.0 — 2026-12-15

- Reorganized the workbench layout. Desktop now uses a 264 px sidebar, a shared 900 px content spine for the chat transcript and composer, and a two-tier chat header (title/status/actions, then path/cost/context/model/permissions). On phones, recent sessions come before the new-session form, the permission/model fields collapse under “Advanced settings”, and the sidebar footer is a compact action row.
- Home replaces the three large stat cards with a compact status strip (running/sessions/projects/needs attention) and adds an attention banner for sessions waiting for approval, an answer, or showing an error.
- Upgraded the Agent SDK to 0.3.347 (bundled CLI 2.1.347). Permission prompts now honor `autoModeUnchecked`: the action can only be allowed once and shows an explicit warning, without offering a session-wide allow rule. Stop now reads the interrupt receipt and warns when queued messages will still run in the next turn. Added handling for `rate_limit_event`, `background_tasks_changed`, `conversation_reset` and `session_writes_lost`.
- Added a background task drawer. Running and completed tasks show description, subagent type, status, duration, last tool, token/tool-call usage and summary; running tasks can be stopped via `POST /api/sessions/:id/tasks/:taskId/stop` (`Query.stopTask()`). The drawer is a right-side overlay on desktop and a bottom sheet on phones.
- Added completion notifications: the document title always carries a running/pending badge; after the user enables browser notifications, hidden tabs notify on turn completion or when approval is needed.
- Drafts are now persisted per session in localStorage and restored after reload or session switching. Ctrl/Cmd+F opens an in-thread find bar with match highlighting, previous/next match and previous/next user prompt jumps.
- Added usage and cache visibility: each turn's token/cache usage is parsed and persisted in `SessionMeta.usage`; the status panel shows cache hit rate, cache read/write tokens, 5m/1h cache expiry estimates, and plan rate-limit utilization from `rate_limit_event`.
- Added a reasoning-effort selector (low/medium/high/xhigh/max). New sessions pass `SessionMeta.effort` to the SDK; running sessions use `Query.applyFlagSettings({ effortLevel })`; Max is session-scoped and never written to settings.
- Updated the transitive `minimatch` dependency to 11.0.13, clearing the low-severity cache-key advisory; `npm audit --omit=dev` reports zero vulnerabilities.
- Added `.smoke/layout-a-ui-test.mjs`, `.smoke/phase-b-ui-test.mjs` and `.smoke/task-drawer-live-test.mjs`; real-model checks for side questions, queued/stopped messages and background tasks pass against SDK 0.3.347 and CLI 2.1.347. `npm test` is 26/26.

## 0.16.2 — 2026-12-11

- Added a restart button to the top-right of the Home page, the chat header and the mobile top bar. It asks for confirmation, schedules a service restart through a transient systemd unit outside the service cgroup, polls `/api/health` and reloads the page when the new process is up. This is the recovery path after upgrading Claude Code or when a session reports that the Claude executable cannot be found.
- Made the Claude Code executable path self-healing. `CLAUDE_BIN` is still preferred, but when it is stale the server now probes `claude` from `PATH` plus the well-known install locations (`/usr/local/bin`, `~/.local/bin`, `~/.claude/local`, …) with `claude --version` and uses the first working binary. A stale path after an npm/native installer change logs a warning instead of breaking every new session.
- `/api/health` now reports `startedAt` so the UI can tell the new process from the old one. `POST /api/system/restart` accepts `{ "confirm": true }` and returns 202; `RESTART_COMMAND`, `RESTART_SERVICE_NAME`, `RESTART_SYSTEMD_SCOPE` and `RESTART_DELAY_SECONDS` override the defaults.
- Added `test/system.test.ts` covering restart plan construction and executable resolution.

## 0.16.1 — 2026-12-07

- Fixed the “Fork conversation from here” and “Rewind code to here” actions on user messages appearing dead. Both buttons were silently disabled while a turn was running — a subtle opacity change was the only hint — which is exactly when people reach for them (for example right after sending a long-running prompt). The buttons are no longer disabled by a running turn: clicking one now asks for confirmation, interrupts the turn, waits for the session to settle and then runs the action; if the turn does not stop within 20 seconds a “still stopping” toast explains why nothing happened.
- Button tooltips now state the real state: “Forking…” / “Rewinding…” while the action runs, “stops the running turn first” while a turn is in flight, otherwise the plain action label. The settings popover’s “Fork conversation” button follows the same flow instead of being disabled while a turn runs.
- Server-side guards are unchanged: `SessionManager.forkSession()` / `rewind()` still reject running sessions, so a direct API call during a turn keeps returning the explicit 409 errors.
- Updated `docs/IMPLEMENTATION.md` and `docs/FEATURE-PARITY.md` for the new interaction.

## 0.16.0 — 2026-12-02

- Added sidebar session management. Hovering a session reveals rename and delete actions; rename is inline (Enter commits, Escape cancels, blur commits). A list button in the “Recent sessions” header enters manage mode with checkboxes, select-all, a selected count and batch delete. Deleting the currently open session returns to Home.
- Added `PATCH /api/sessions/:id` for renaming. Running sessions update their title live through `runtime.setTitle()`, so the open chat header and session list change without restarting the CLI.
- Added `POST /api/sessions/delete` for single and batch deletion. Each session is stopped, its Web transcript, attachments and tool-result images are removed, then the index entry is marked with a `deletedAt` tombstone. The response separates `deleted` from `missing`, making repeated deletion idempotent.
- Deletion never removes Claude's original transcript under `~/.claude/projects`. Tombstones also hide the matching Claude-origin scan result, so a deleted session does not reappear on the next refresh; `state()`/`ensureTranscript()` return 404 for tombstoned ids.
- Added `.smoke/session-admin-test.mjs` (rename, transcript/attachment cleanup, single and batch delete, Claude-origin file retention, idempotency, empty-id validation) and `.smoke/session-admin-ui-test.mjs` (inline rename, select-all/manage mode, batch delete, single delete, desktop screenshots). `npm test` remains at 20 passing tests.
- Updated architecture/implementation/UI/roadmap/plan docs and both READMEs for the new lifecycle and deletion semantics.

## 0.15.3 — 2026-12-01

- Sending a message (button or Enter) now cancels an active voice dictation session immediately. The microphone button returns to “Voice” without a second click; live WebSocket capture, browser SpeechRecognition and whole-utterance MediaRecorder are all stopped. Late partial/final transcripts and in-flight whole-utterance transcription results are discarded so they cannot mutate the message just sent or the next draft.
- Added voice auto-cancel coverage to the Chrome fake-microphone + mock Gemini Live smoke: recording → send `/help` → microphone returns to idle and no transcript leaks into the composer.

## 0.15.2 — 2026-12-01

- The side-question (`/btw`) panel can now be resized horizontally as well as vertically. A 13 px handle on its left edge widens/narrows the panel (up to roughly 72% of the viewport, capped at 960 px); the drag direction matches the panel's right anchor. Width is persisted in `localStorage` under `cw.side.width`, double-clicking the handle resets it, and `←/→` plus `Home`/`End` resize from the keyboard (Shift uses a larger step).
- The existing top handle keeps resizing height; both dimensions are clamped after window resizes. On phones the panel stays full width and the horizontal handle is hidden, avoiding overflow.
- Added `side-resize-ui-test.mjs` covering horizontal drag, reload persistence, double-click reset, vertical regression, keyboard widening and the 390 px mobile layout, with screenshots.

## 0.15.1 — 2026-12-01

- Fixed the model shown and used by Web sessions ignoring the top-level `model` in `~/.claude/settings.json`. The CLI gives `ANTHROPIC_MODEL` higher precedence than the settings file, so a settings value such as `model: "haiku"` was silently replaced by the provider env model. `claudeSettings.ts` now reads the user/project/local settings cascade (honoring `CLAUDE_CONFIG_DIR`), resolves `haiku`/`sonnet`/`opus` through `ANTHROPIC_DEFAULT_*_MODEL`, and the runtime passes that model explicitly when starting a session.
- `/api/config` now reads settings on every request instead of exposing the process env captured at service start, so edits to `settings.json` appear after refreshing the page without restarting the service. It returns the configured value, resolved model, provider env fallback, source and custom options.
- The chat header chip, Settings page, model panel and new-session form now show the settings value and the resolved model (for example `haiku → DeepSeek-…`); the chat header uses the effective session model returned by CLI init, or the settings default before the runtime starts.
- CLI init no longer persists its effective model into `SessionMeta`. Only a model chosen at session creation or with `/model` is stored (`modelExplicit`) and restored; legacy auto-persisted env models are recognized and ignored. Selecting “default” now means the settings default, not the provider env var.
- Added `test/claudeSettings.test.ts` (4 cases), a real-CLI check that `model: haiku` resolves to the configured haiku target rather than `ANTHROPIC_MODEL`, and a Playwright/API check for the new-session prompt, Settings page, chat chip and no-restart settings refresh.
- Updated the transitive `cross-spawn` dependency to 7.1.2, clearing a critical Windows command-injection advisory; `npm audit --omit=dev` reports zero vulnerabilities.

## 0.15.0 — 2026-11-30

- Streaming token deltas are now coalesced before persistence: `DeltaBatcher` merges text/thinking by `messageId + kind` on a 120 ms window (or 4 KB), flushes before every final `assistant.message`, turn result, stop and error, and keeps the existing event format. `STREAM_DELTA_FLUSH_MS` tunes the window. Existing transcripts can be compacted offline with `npm run compact-transcripts` (dry-run by default, backup before rewrite); a dry run over the current 262 MB of large transcripts reports 78.8 MB remaining, dropping 1,366,695 deltas while keeping 113 deltas from interrupted turns.
- Added file checkpoint rewind. New sessions start with `enableFileCheckpointing` (default on, `FILE_CHECKPOINTING=0` disables). User messages offer “Rewind code to here”: the UI first runs a dry-run to show files/insertions/deletions, then applies `Query.rewindFiles()` after confirmation. The API is `POST /api/sessions/:id/rewind` with `{ userMessageId, dryRun }`; running sessions are rejected and old sessions without checkpoints return a clear error. A real-model E2E writes A, writes B, previews without changing the file, then restores A.
- The chat model is now incremental. `ChatAccumulator` applies events one at a time, updates only the target assistant message for deltas, and shares its implementation with the batch `buildChatItems(events)` helper. History loads replay the accumulator once; live deltas no longer trigger a full two-pass rebuild of every message. A parity test compares incremental and batch results after every event.
- Added per-session storage quotas: `MAX_SESSION_ATTACHMENT_MB` and `MAX_SESSION_TOOL_IMAGE_MB` (default 256 MB each). Attachment uploads over quota return 413; tool images over quota are skipped without failing the tool result. Existing files remain readable.
- Split `Chat.vue` further: `ChatSettingsPopover.vue` now owns the model/permission/extensions/status tabs, MCP actions, context usage, fork and stop controls; `ChatHeader.vue` owns the title/path/status/model/context/side-question/settings bar. Chat.vue dropped from roughly 2,425 to 2,192 lines.
- Added unit coverage for delta batching, transcript compaction, chat-model parity, and storage quotas (16 tests total), plus real-model smoke coverage for checkpoint rewind. README, `.env.example`, architecture/implementation docs and the roadmap were updated.

## 0.14.1 — 2026-11-30

- Added VSCode-style conversation forks. A user message offers “Fork conversation from here”, and session settings offer a full “Fork conversation”. The server calls the Agent SDK’s `forkSession()` to create a new Claude branch with remapped UUIDs, copies the visible Web history (token deltas excluded, original timestamps kept), referenced attachments and tool-result images, and points the new Web session at the forked Claude session. Forking a running session is rejected; file-history/checkpoint rewind remains a separate roadmap item.
- Large-session reads no longer parse the whole transcript. Latest pages, “load earlier”, WebSocket attach and `lastSeq` now read backwards from the end of the JSONL in 1 MB chunks and skip `assistant.delta` lines before JSON parsing. On the local 91.7 MB / 489,561-event session: latest 240 events 1,007 ms → 72 ms, attach 927 ms → 4 ms, load-earlier 864 ms → 94 ms, first `lastSeq` 467 ms → 0.9 ms. The append-only transcript format and all pagination semantics are unchanged.
- Upgraded `@fastify/static` from 8.3.0 to 11.0.0, clearing the path-traversal/route-guard advisories and the bundled glob/minimatch advisories; `npm audit --omit=dev` now reports zero vulnerabilities. Upgraded the Agent SDK to 0.3.332, whose bundled CLI is 2.1.332.
- `scripts/check-upstream.mjs` now reports the PATH CLI, `CLAUDE_BIN`, the SDK version and the SDK-bundled CLI version. This makes it explicit that the runtime uses the bundled CLI unless `CLAUDE_BIN` is set; README and `.env.example` were corrected accordingly.
- Added `node:test` coverage for transcript tail reads (pagination parity, torn lines, UTF-8 chunk boundaries, preserved fork timestamps) and for the fork pipeline (visible history, attachments, tool images, partial/full forks). CI now runs `npm test`, and a weekly Dependabot npm update job was added.
- Reworked the public documentation into a more conventional open-source shape: a shorter bilingual README with grouped features, FAQ and security guidance; clearer SECURITY and CONTRIBUTING documents; a paired Chinese/English documentation index (`docs/README.md` / `docs/README.en.md`); and removal of internal-sounding repository-hygiene phrasing from user-facing docs.

## 0.14.0 — 2026-11-26

- New-session workspace picker: typing a path now previews the directory tree live (280 ms debounce, stale-response guard, IME handling). Invalid paths keep the previous tree, show an inline hint and disable “Start session”; Enter canonicalizes, Escape restores the last valid path, and the selected path is shown explicitly. Both Chinese and English strings were added.
- `/btw` side questions are now isolated with `settingSources: []` / no plugins, so user/project plugins or marketplace loading no longer delays the first token while the main turn is running. Added a 25 s first-event timeout, a 75 s total timeout, `Query.interrupt()` + abort on cancel, and completion audit events.
- Added signed release packaging (`scripts/package-release.mjs`, `latest.json` + Ed25519 signature + sha256) and a release installer (`install.sh --release`, `scripts/install-release.sh`) with `releases/<version>` + `current` and a standalone updater under `bin/`.
- Added Settings → System update: check, update, progress, active-session confirmation, post-restart recovery and rollback. The server never replaces its own files; `claude-web-update.service` downloads, verifies, preflights in staging, stops the web service, atomically switches the symlink, restarts and rolls back on failure. APIs: `GET /api/update/status`, `POST /api/update/check`, `POST /api/update/apply`, `GET /api/update/job`, `POST /api/update/rollback`.
- Version metadata now comes from `package.json` (`config.appVersion`); removed the hardcoded `0.13.0` fallbacks. `/api/health` now includes the version.
- Added `docs/UPDATER.md`, bilingual README/DEPLOYMENT updates, `.env.example` update variables, a systemd updater example, and smoke tests: `update-smoke.mjs`, `new-session-path-test.mjs`; the existing side-question E2E passes with the new isolation.

## 0.13.0 — 2026-11-25

- Tool-result images are no longer discarded as `[图片]`. Image blocks returned by `Read`, screenshot tools or MCP tools are stored under `data/tool-images/<sessionId>/` (0600, sidecar metadata), while the transcript stores only a descriptor. Tool cards render thumbnails that open an in-page lightbox (click outside or `Escape` closes, plus open-original), and the image endpoint requires login and is session-scoped. Imported Claude history uses the same pipeline.
- Tool output can now be opened in a new browser tab as plain text with the full content; Bash ANSI escapes are stripped. This is a client-side Blob, no new server API.
- Messages sent during a running turn are now labelled “added to this conversation” / “add to conversation”; the SDK user message carries the UI event UUID, and the server clears the chip as soon as the CLI echoes `user_message_uuid(s)`, which can happen between tool rounds before the turn result.
- Messages whose last state is `user.message.failed` with reason `服务关闭` are re-sent automatically on the next runtime start using the original event id and a `user.message.retrying` event; the bubble updates in place instead of showing a permanent “未送达：服务关闭” or duplicating the user message. User-requested stops are not retried.
- Added `docs/TOOL-IMAGES.md`, `docs/README.en.md` summary, bilingual README updates, and smoke tests: real `Read` image preview/lightbox/401, new-tab text output, and SIGTERM/restart queue recovery.

## 0.12.0 — 2026-11-25

- Reworked the Settings page into a task-grouped named grid: account and appearance share the first row, sign-in security spans the full width with email and SMTP columns, workspace and runtime pair up, voice spans the full width, and security notes close the page.
- Split email verification and SMTP out of the oversized account card. SMTP is collapsed to a host/port/security/source summary by default, expands on demand, and keeps the local `disable-2fa` recovery note beside it.
- Voice providers are now a tab bar with one active provider panel; switching tabs preserves each provider's form state and dramatically shortens the page.
- Responsive settings switch to one column at 1180px; the security columns stack, voice tabs scroll horizontally, and 1280/1024/390 widths have no horizontal overflow.
- Playwright layout smoke covers light/dark modes, SMTP expand, voice tab switching, equal-height paired cards and screenshots; desktop grid height dropped from 3884 to 2402px, mobile from 6200 to 4093px, voice panel from 1452 to 726px.

## 0.11.1 — 2026-11-25

- Email SMTP server settings are now editable in Settings → Administrator account → Email sign-in verification: host, port, SSL/STARTTLS, username, password, From address/name. The password is write-only, stored in `data/mail.json` (0600), and never returned by the API.
- Saving SMTP settings sends a test email with the candidate configuration before writing it, so a broken server change cannot lock out the next email-code login. A blank password preserves the existing one; `MAIL_ENV_FILE` remains the fallback when no local mail settings exist.
- SMTP test/save rate limits are separate from login-code limits, so saving settings does not block an immediate login.

## 0.11.0 — 2026-11-25

- Optional email-code second factor for login. Configure SMTP through `MAIL_ENV_FILE` (0600), enable it under Settings → Administrator account → Email sign-in verification, and log in with password + a 6-digit code (10-minute TTL, five attempts, HMAC storage). `npm run disable-2fa` is the local break-glass path.
- Authenticated-by-default API policy: a global hook now requires the signed-in session cookie for every `/api/*` route except health, sign-in/email-verification, and image attachments. New routes fail closed. `GET /api/auth/status` no longer exposes the administrator username.
- Image attachments are public capability URLs (random session id + random attachment id); non-image attachments still require login. Removed the stale `Cache-Control: immutable` year-long cache in favor of one day.
- Imported Claude sessions and existing session index entries are now re-validated against `ALLOWED_ROOTS` before a runtime starts, closing the resume-by-id allowlist bypass.
- Account lockout now resets the failure counter after a completed lock or idle window, so a single wrong password after expiry can no longer immediately re-lock the only admin.

## 0.10.2 — 2026-11-24

- Fixed the Extensions tab showing `Not found` plus “会话尚未运行……” when the frontend was new but the running server process was still an older build. A 404 from `GET /api/sessions/:id/extensions` now shows a clear “server outdated or not restarted, restart claude-web” hint and suppresses the misleading session-not-running fallback.
- Clarified that rebuilding the server does not hot-reload Fastify routes: restart the `claude-web` service after `npm run build` so new API routes are registered. The smoke test now simulates the old-server 404 and checks the new message.

## 0.10.1 — 2026-11-24

- Bilingual documentation: full English `README.en.md`, Chinese `SECURITY.zh-CN.md` and `CONTRIBUTING.zh-CN.md`, with language switches on every pair.
- Added `docs/README.en.md` as the English documentation index with summaries of the Chinese canonical design documents.
- Recorded the mandatory bilingual policy in `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING*.md` and `docs/I18N.md`: UI strings must update the `EN` dictionary, entry documents must change in pairs, and design-doc changes must update their English summaries.

## 0.10.0 — 2026-11-24

- Added built-in Chinese/English UI switching. A lightweight `web/src/i18n.ts` dictionary plus reactive `t()` covers navigation, login/setup, home, chat controls, approval/question/plan panels, tool cards, voice settings and session settings.
- Language follows browser preference on first visit, persists per browser in `localStorage` (`cw.locale`), and updates `document.documentElement.lang`. Switch from the sidebar bottom, the login card, or Settings → Appearance.
- English mode translates UI chrome and common server errors; Claude/CLI output and unknown server messages remain in their original language.
- Verified with Playwright at 1280×900 and 390×844: login/setup switch, English home/chat/settings, no residual UI Chinese except the target-language toggle label; Chinese mode restored on toggle; persistence after reload.

## 0.9.0 — 2026-11-24

- Added a native “Extensions” tab for the current session: MCP server status, scope/source, server info, tools, errors, reconnect, and session-scoped enable/disable; subagents are shown read-only with their descriptions and models.
- Added `GET /api/sessions/:id/extensions`, `POST /api/sessions/:id/mcp/toggle` and `POST /api/sessions/:id/mcp/reconnect`, backed by the Agent SDK's `mcpServerStatus()`, `toggleMcpServer()`, `reconnectMcpServer()` and `supportedAgents()`.
- MCP responses expose only safe metadata; config/env/headers/command paths/tokens are never sent to the browser. Enabling/disabling only affects the current runtime and does not edit config files.
- `/mcp`, `/agents` and `/list-agents` open the native Extensions tab; `/reload-plugins` and `/doctor` remain CLI commands, with synthetic output rendered as system notices.
- Deliberately skipped plugin marketplace/install, hooks editing, and MCP add/edit/auth in Web: they are supply-chain/security-sensitive, interactive in the CLI, or lack safe SDK APIs. The rationale and decision matrix are in `docs/EXTENSIONS.md`.
- Added an isolated smoke test with a temporary HOME and a real stdio MCP server (`echo`): status/tools, no path leakage, toggle, reconnect, and the Chrome Extensions panel all pass.

## 0.8.1 — 2026-11-24

- Web-native system/config slash commands: `/model` opens a model panel (current model, sonnet/opus/haiku/fable/best/1M/opusplan presets, custom ID), `/model <name>` switches directly, `/model default` clears the override; `/context`, `/usage`, `/status`, `/permissions`, `/config` and `/help` open native panels instead of sending synthetic CLI text into the conversation.
- Typing a complete slash command name and pressing Enter now executes it; partial input still completes the selected menu item.
- Added `GET /api/sessions/:id/context` backed by `ClaudeRuntime.refreshContextUsage()` so the status panel can refresh context usage on demand.
- `<synthetic>` assistant messages now render as a neutral “系统” notice without a `<synthetic>` model chip; empty / `No response requested.` system messages are hidden.
- Browser smoke test covers `/model`, model preset/default switching, `/help`, `/context`, `/permissions` and synthetic rendering.

## 0.8.0 — 2026-11-24

- Side questions no longer resume or fork the main Claude session. `manager.sideQuestion()` builds a compact context from the latest ~160 renderable events (24k char cap, tool inputs/results truncated, current active tools) and `sideQuestion.ts` runs a fresh, non-persisted, tool-less query with `strictMcpConfig: true` and a read-only system prompt.
- This fixes the live “旁问失败，请稍后重试” failure: a resumed active session could contain an unfinished tool call, causing the model to attempt tools and end with `error_max_turns` (even with `maxTurns: 2` for tool-inviting questions). The compact-context path answers directly and does not compete with the main runtime.
- Side questions are much cheaper on long sessions (one real test dropped from a multi-dollar resumed query to ~$0.03–0.09) and no longer inherit the main session lock/history size.
- Verified against the exact failing 452 KB session: “这个目录里有什么？” returns a context-grounded answer instead of an error; “项目代号是什么？” returns ORANGE-42 from the compact context.
- Error handling and per-turn cost reporting from 0.6.1 remain.

## 0.7.1 — 2026-11-24

- Documentation release for the attachment pipeline: added `docs/ATTACHMENTS.md` covering browser file picker/paste/drag → upload API → `data/attachments` storage → attachment ids on send → `AttachmentStore.resolve()` → `buildUserContent()` text/image blocks → Agent SDK/CLI reception → authenticated history replay.
- Documented upload/send payloads, per-file + total limits, inline-text budgets, image MIME allowlist, SVG/non-image forced-download behavior, path-traversal and XSS mitigations, orphan-file cleanup gap, and reverse-proxy/body-limit constraints.
- README now lists the attachment limits and links the new document; SECURITY, DEPLOYMENT, ARCHITECTURE, IMPLEMENTATION and UI-DESIGN cross-link the canonical attachment flow.

## 0.7.0 — 2026-11-24

- Side-question panel is now resizable: a top handle supports mouse and touch drag to grow it upward; desktop max ~82dvh and mobile ~78dvh, always clamped inside the viewport.
- Height is remembered in `localStorage` (`cw.side.height`) per browser; double-click restores the content height. Keyboard `↑/↓` adjusts by 24px (48px with Shift), `Home` expands to the maximum and `End` collapses to the minimum.
- Mobile layout is a full-width bottom sheet above the composer with a taller touch handle and safe-area offset; desktop remains the floating right-hand panel.
- Smoke-tested with Playwright at 1280×900 and 390×844: drag growth, reload persistence, double-click reset, no horizontal/vertical overflow, and a real side question (`OK。`) on both viewports.

## 0.6.1 — 2026-11-24

- Fixed `/btw` side questions failing on long or currently-running sessions with only "旁问失败，请稍后重试". The forked query now allows a second turn: the model may attempt one tool from the resumed context, get denied, and still produce an answer instead of ending with `error_max_turns`.
- Preserve partial answer text if the side query ends with an error after streaming; surface the underlying `errors` text and translate turn/context-limit errors into actionable messages.
- Report side-question cost from `model_usage_since_last_result` instead of cumulative `total_cost_usd`, so a resumed long session no longer shows its whole-history cost on one side question.
- Added `scripts/restart-service.sh`: builds and restarts the user service safely, refuses to restart from inside the service cgroup (which kills the current conversation), and supports `--defer N` through a transient user unit.
- Verified against the exact large active session that previously returned `error_max_turns`: the fixed forked query returns `OK。` and reports a per-turn cost.

## 0.6.0 — 2026-11-24

- Interactive questions: `AskUserQuestion` now renders a native question panel instead of being auto-allowed with "未回答". Single-select, multi-select, option descriptions/previews, a free-text answer, skip, and per-question timeout are supported.
- Answers are returned to the CLI through `updatedInput.answers`; the tool result is normal, so the model continues the same turn. Questions are shown even when the session default is `bypassPermissions`.
- Plan approval: `ExitPlanMode` now presents the preceding assistant plan (the tool input itself carries no plan body) with approve / keep-planning decisions and optional feedback. Approving leaves plan mode; rejecting returns the feedback to the model.
- Pending questions and plans live in runtime state, so a page refresh or reconnect restores the panel. They are also denied cleanly on stop/interrupt, and time out using `PERMISSION_TIMEOUT_MINUTES`.
- WebSocket messages `question.response` / `plan.response` plus REST fallbacks `POST /api/sessions/:id/question` and `/plan`.
- Public releases are now incremental: `scripts/publish.sh public` clones the existing public history, syncs the sanitized tree, commits as the public identity, pushes without force, and tags the package version.
- Added end-to-end tests for question answering in bypass mode, plan capture, browser panels, and reload restoration.

## 0.5.0 — 2026-11-24

- History pagination now works on renderable events instead of raw events: history queries use `compact=1`, which skips token-level `assistant.delta` records. A long answer no longer fills every history page by itself, so refresh and "load earlier" show the previous messages again.
- Scrolling to the top of the chat now auto-loads earlier messages (the button remains as a fallback); the initial load attaches from the last renderable event so in-flight partial text is rebuilt over the WebSocket.
- Messages sent while a turn is running are appended to the conversation immediately and rendered with a persistent "排队中，等待当前步骤结束" chip. The server emits `user.message.delivered` at the turn boundary (FIFO) and `user.message.failed` when the session stops, so the chip clears or turns into an explicit "未送达" state.
- The model sees the appended message in the running conversation at the next turn boundary; the old transient "消息已排队" notice was removed.
- `/btw` can now be typed into the main composer: it opens the side-question panel, does not go into the main conversation, and the panel still closes with its X. Other slash commands and skills continue through the CLI (`/context` verified end-to-end).
- Public releases now preserve git history: this release is published as an incremental sanitized commit on top of the existing public history instead of a force-pushed mirror.
- Added local smoke tests for compact history pagination, scroll-to-top loading, queued/delivered/failed states, the live queued chip in Chrome, `/btw` from the composer, and `/context` through the WebSocket input path.

## 0.4.0 — 2026-11-24

- Side questions (`/btw`): a new 旁问 entry in the chat header opens a floating panel for one-off questions answered from the current conversation context. The main turn keeps running and is not interrupted.
- Implemented with a forked, ephemeral Agent SDK query (`resume` + `forkSession`, `persistSession: false`, `tools: []`, deny-all `canUseTool`): no tool calls, no writes to the main transcript, and no extra Claude session file.
- Answers stream into the panel with thinking, cost and duration; cancel is supported and a 5-minute timeout guards hung providers. Side-question history stays in browser memory and is not replayed after a reload.
- The server caps concurrent side questions per session and cancels them when the socket, attach target, session or server shuts down.
- Added local smoke tests for SDK fork behavior, a side question during a running `sleep 20` turn, and the real-Chrome panel.

## 0.3.0 — 2026-11-24

- Composer attachments: paste images, drag files onto the chat, or use the new Attach button; chips show image thumbnails or file name/size, upload progress and a remove action.
- Server-side attachment store under `data/attachments/<sessionId>/` (files and metadata 0600); uploads are validated for base64, MIME, file name and size, and messages reference attachments by id rather than client-supplied paths.
- Sending: images become Anthropic `image` content blocks (PNG/JPEG/GIF/WebP); text-like files up to 64 KB are inlined; other files are listed by absolute path so Claude can read them on demand. Attachment-only messages are allowed.
- Persistence and replay: `user.message` events carry attachment descriptors; history renders authenticated thumbnails/file chips through `GET /api/sessions/:id/attachments/:attachmentId`. Non-image files are forced to `application/octet-stream` downloads; SVG is never sent as an image block.
- New limits: `MAX_ATTACHMENTS` (default 5), `MAX_ATTACHMENT_MB` (default 10), `MAX_TOTAL_ATTACHMENT_MB` (default 20).
- Verified with local smoke tests: attachment storage/HTTP, a real-Chrome upload flow, and a real CLI round-trip where the model answered from an attached text file.

## 0.2.0 — 2026-11-24

- Voice input is configured only in Settings; the chat mic starts/stops dictation directly (no config popup or caret).
- Real-time dictation is now available for all three server-side providers:
  - Gemini Live (16 kHz PCM16 over `/ws/voice`, relay-friendly);
  - OpenAI Realtime transcription (`?intent=transcription`, current and legacy session schemas) for official OpenAI and compatible gateways;
  - OpenAI-compatible segmented live mode for Groq/SiliconFlow/local faster-whisper and any `/v1/audio/transcriptions` endpoint;
  - Volcengine/Doubao streaming ASR (`/api/v3/sauc/bigmodel`) with 16 kHz PCM and no ffmpeg dependency.
- Live partial text is written into the composer anchor while speaking; finalized text is kept on stop and the anchor survives multiple utterances.
- Live capture starts immediately (and buffers early PCM while setup is in flight), so the first words after clicking are not lost; stop-before-ready is handled.
- Stop now settles dictation immediately: late partials are ignored, the final transcript is applied at most once, and a second click cancels the remaining flush.
- Typing into the composer during dictation replaces only the dictated segment, preserving the user edit without re-inserting the finalized sentence.
- Stop-turn UX: optimistic “停止中…” state, stop buttons in both the run strip and composer, `Esc` shortcut, pending permission denied before interrupt, and a force-stop escape hatch after 2.5s. Measured interrupt latency for an active Bash tool: ~51 ms.
- Composer layout reorganized into one input + one bottom bar (commands/files/voice, send, stop), removing the duplicate toolbar row and reducing vertical space; mobile keeps icon-only tools and safe-area padding.
- Fixed `audio/webm;codecs=opus` being rejected as an unsupported audio type (client/server MIME normalization).
- Streaming thinking now auto-scrolls its inner pane to the bottom; the chat also follows content resizes while pinned to the bottom.
- Settings voice cards now work on desktop and mobile; added live mode/model/relay fields and a per-provider live connection test.
- `DEFAULT_WORKSPACE` is now actually honored as the new-session default (previously it was only documented).
- Optional `VOICE_PROXY_URL` for voice HTTP egress; optional `GEMINI_LIVE_URL` / `GEMINI_LIVE_PROXY_TOKEN` / `GEMINI_LIVE_MODEL`.
- Documented the optional, token-protected WebSocket relay for Gemini Live; relay deployment details stay out of the public export.
- Added end-to-end mock tests for OpenAI Realtime, OpenAI segmented live, and Volcengine streaming (`/.smoke/voice-live-mock.mjs`).

## 0.1.0 — 2026-11-23

First open-source release.

- Self-hosted web console for the local Claude Code CLI via the Agent SDK.
- Persistent server-side sessions; page refresh/reconnect does not stop a running turn.
- Streaming assistant text/thinking, tool cards, command output and file diffs.
- Permission approvals with allow once / allow session / deny and timeout handling.
- Session history scanning, resume, recent-window loading.
- Live execution state: active tools, elapsed time, background tasks, context usage, cost.
- Slash commands and skills from `initializationResult()` / `system/init`; `@` file references.
- Workspace configuration: allowed roots, default root, in-app folder creation.
- Pluggable voice input: Gemini 3.5 Transcribe, OpenAI-compatible endpoints, Volcengine, browser SpeechRecognition.
- Responsive desktop/mobile layout; system/light/dark appearance with a server-wide default.
- Clean user-level and system-level installer, systemd service, uninstaller.
- Documentation: architecture, implementation, feature parity, voice research, roadmap, deployment.
