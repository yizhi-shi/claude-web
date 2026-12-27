# 架构与不变量

> 状态: current
> 最后核对: 2026-12-15
> 事实源: `server/src/`、`web/src/`、`agent-python` 无关；Claude Code CLI 与 Agent SDK 的运行时契约以本机 `claude --version` 和 `@anthropic-ai/claude-agent-sdk` 类型为准
> 关联: [功能对照](FEATURE-PARITY.md) · [核心实现](IMPLEMENTATION.md) · [语音](VOICE-ASR.md) · [附件](ATTACHMENTS.md) · [扩展](EXTENSIONS.md) · [Roadmap](ROADMAP.md)

## 一句话

浏览器只负责展示与输入；**会话进程、事件日志、审批状态都在服务端**。页面刷新等价于“断开再附着”，不是“重开会话”。

```text
┌──────────────────────┐        REST + WebSocket         ┌────────────────────────────┐
│ Vue 3 SPA            │  <─────────────────────────────> │ Fastify                    │
│ 登录 / 会话 / 聊天    │                                 │ auth · sessions · voice    │
│ 审批 / 设置 / 语音    │                                 │ SessionManager             │
└──────────────────────┘                                 └──────────────┬─────────────┘
                                                                        │ subscribe/emit
                                                         ┌──────────────▼─────────────┐
                                                         │ ClaudeRuntime (per session) │
                                                         │ SDK query + canUseTool      │
                                                         │ tasks / tools / context     │
                                                         └──────────────┬─────────────┘
                                                                        │ stream-json
                                                         ┌──────────────▼─────────────┐
                                                         │ claude CLI                  │
                                                         │ ~/.claude/projects/*.jsonl  │
                                                         └────────────────────────────┘

data/
  auth.json          bcrypt 管理员
  session.secret     Cookie/邮件验证码 HMAC
  security.json      邮箱验证收件地址与开关（0600）
  mail.json          设置页保存的 SMTP 配置（0600，密码只写不读）
  workspaces.json    默认/额外工作区
  preferences.json   默认外观（system/dark/light）
  sessions.json      Web 会话索引
  transcripts/       Web 侧 UI 事件（每会话一个 JSONL）
  attachments/       用户附件（每会话一个目录，文件与元数据均 0600）
  tool-images/       工具结果图片（每会话一个目录，文件与元数据均 0600）
  voice.json         语音渠道与密钥（0600）
```

## 关键组件

| 位置 | 职责 |
|---|---|
| `server/src/runtime.ts` | 一个会话一个运行时：流式输入、消息归一化、`canUseTool`、任务/工具状态、空闲休眠、模型默认值选择 |
| `server/src/claudeSettings.ts` | 按需读取 user/project/local settings，解析顶层 `model` 与 `ANTHROPIC_DEFAULT_*_MODEL` |
| `server/src/manager.ts` | 运行时生命周期、会话导入、列表、状态合并、并发创建去重、旁问紧凑上下文 |
| `server/src/transcript.ts` | UI 事件持久化与窗口读取（`after` / `before` / `tail` / `compact`） |
| `server/src/deltaBatcher.ts` | 合并同消息 token 增量（默认 120ms / 4KB），final 消息前强制 flush |
| `server/src/transcriptCompaction.ts` | 离线压缩：删除已被 final `assistant.message` 取代的 delta，保留中断回合增量 |
| `server/src/attachments.ts` | 附件落盘/元数据、大小与类型校验、图片 base64 / 文本内联解析 |
| `server/src/sideQuestion.ts` | 旁问：紧凑上下文、禁工具、不 resume、不落盘的一次性查询 |
| `server/src/importHistory.ts` | Claude 原始 transcript → Web UI 事件；按 messageId 合并 chunk |
| `server/src/ws.ts` | WebSocket 附着、快照 + 增量回放、审批与中断 |
| `server/src/auth.ts` | 首次初始化、登录、Cookie、账号锁定 |
| `server/src/security.ts` | 邮箱验证开关、短期挑战码、发送/验证限流 |
| `server/src/mail.ts` | SMTP 配置读取与验证码邮件发送（`MAIL_ENV_FILE`） |
| `server/src/workspaces.ts` | 允许目录/默认目录的持久化与校验 |
| `server/src/voice.ts` | 语音渠道注册、整段转写、实时渠道配置与可用性 |
| `server/src/voiceLive.ts` | Gemini Live、OpenAI Realtime/分段、火山引擎流式会话 |
| `server/src/runtime.ts` 的扩展方法 | `mcpServerStatus` / `supportedAgents` 安全映射；当前会话 MCP 启停/重连 |
| `web/src/views/Chat.vue` | 聊天编排：WebSocket/历史/输入/审批/旁问/语音接线 |
| `web/src/chatModel.ts` | `ChatAccumulator` 增量模型；批量历史与实时事件共用 |
| `web/src/components/ChatHeader.vue` / `ChatSettingsPopover.vue` | 两层标题栏与会话设置面板（模型/effort/权限/扩展/状态） |
| `web/src/components/TaskDrawer.vue` | 后台任务/子代理抽屉：状态、耗时、token、最近工具、停止任务 |

## 会话生命周期

1. `POST /api/sessions` 创建索引并返回稳定 `id`（Web 会话 id）。
2. 浏览器 `WS attach`：`SessionManager.ensureRuntime()` 启动 SDK query（流式输入，首条消息前只等待）。
3. 用户消息写入 transcript，随后进入 SDK 异步输入队列。
4. SDK 产出 `system/init`、`stream_event`、`assistant`、`user(tool_result)`、`result`；运行时归一化为 UI 事件并广播。
5. 页面断开：运行时继续；无订阅者不影响执行。
6. 页面刷新：读取最近 240 条事件 + 附着；`lastSeq` 之后的增量由服务端回放。
7. 回合结束：状态 idle，30 分钟后空闲休眠；再次发送自动 `resume`。

## 会话重命名与删除

`PATCH /api/sessions/:id` 只修改 Web 会话索引里的 `title`；运行中的会话同时调用 `runtime.setTitle()`，下一次 `session.meta` 事件即携带新标题。`POST /api/sessions/delete` 接收 `{ ids }`，逐个停止运行、删除 `data/transcripts/<id>.jsonl`、`data/attachments/<id>/` 与 `data/tool-images/<id>/`，然后写 `deletedAt` 墓碑而不是物理删除索引记录。`listSummaries()` 跳过墓碑，也跳过与之冲突的 Claude 扫描结果，因此已删除的 Claude 来源会话不会再次出现；`ensureTranscript()` / `state()` 对墓碑返回 404。`~/.claude/projects` 下的 Claude 原始 transcript 始终保留，删除只影响 Web 视图层数据。批量删除响应区分 `deleted` 与 `missing`，重复删除是幂等的。

## Fork 会话

`POST /api/sessions/:id/fork` 调用 Agent SDK 顶层 `forkSession(sessionId, { dir, upToMessageId, title })`。SDK 新建 Claude session 文件并重映射消息 UUID；服务端把源会话的可见历史（跳过 `assistant.delta`，保留原时间戳）、被引用的附件与工具图片复制到新 Web 会话，并把新 meta 的 `claudeSessionId` 指向分支。`upToMessageId` 来自用户消息事件 id；发给 SDK 的消息使用同一 UUID，因此可以直接作为分支点。运行中的会话拒绝 Fork，避免复制半写回合。Fork 不复制 file-history/checkpoint。

## 模型设置

`claudeSettings.ts` 每次按需读取 `~/.claude/settings.json`、项目 `.claude/settings.json` 与 `settings.local.json`（`CLAUDE_CONFIG_DIR` 优先），local > project > user 取顶层 `model`，并把任意别名（`haiku` / `sonnet` / `opus` / `fable` …）通过 `ANTHROPIC_DEFAULT_<ALIAS>_MODEL` 解析为实际模型；别名表和显示名都不做硬编码：settings 里出现的每个 `ANTHROPIC_DEFAULT_<ALIAS>_MODEL` 及其可选的 `_NAME` / `_DESCRIPTION` 都会进入 `/api/config.models.aliasList`，`ANTHROPIC_CUSTOM_MODEL_OPTION` 及其 `_NAME` / `_DESCRIPTION` 也原样下发。旁问在没有显式会话模型时也回退到这个默认值（例如 `deepseek-last`）。CLI 内部 `ANTHROPIC_MODEL` 的优先级高于 settings 顶层 `model`，因此 runtime 启动时会把 settings 模型显式传给 query；只有用户新建/切换模型才写入 `SessionMeta.model`（`modelExplicit: true`），init 返回的实际模型只用于状态展示，不落成会话覆盖值。`/api/config` 也走同一个读取器，所以修改 settings 后刷新页面即可生效。会话状态里的 `modelOverride` 只表示用户的显式选择；为空即“跟随设置默认”，模型面板据此高亮「默认」；面板卡片、当前模型和聊天头部 chip 的显示名全部由 `resolveModelName` 按 settings 解析。

## 检查点与回退

新会话默认以 `enableFileCheckpointing: true` 启动（`FILE_CHECKPOINTING=0` 可关），CLI 在修改文件前留下备份。`POST /api/sessions/:id/rewind` 接收 `{ userMessageId, dryRun }`，由 `SessionManager.rewind()` 校验消息与运行状态后调用 `Query.rewindFiles()`；UI 先 dry-run 展示文件数/增删行，确认后再应用。回退会直接修改工作区文件，仅对有检查点的用户会话有效。

## 事件模型

UI 只消费稳定事件，不直接解析 SDK 原始消息：

- `session.init` / `session.status` / `session.meta`
- `user.message`（`queued` 表示发送时回合仍在运行；发给 SDK 的消息使用同一 UUID）
- `user.message.delivered` / `user.message.failed` / `user.message.retrying`（CLI 回显 UUID 即确认；用户停止写失败；服务重启自动重发关服时未确认的追加消息）
- `assistant.delta`（文本/思考增量；服务端按 120ms/4KB 合并后写盘） / `assistant.message`（final blocks）
- `tool.result`
- `permission.request` / `permission.resolved`
- `question.request` / `question.resolved`（AskUserQuestion；答案走 `updatedInput.answers`）
- `plan.request` / `plan.resolved`（ExitPlanMode；计划正文取前面 assistant 流式文本）
- `turn.result`
- `notice`

`assistant.message` 以 `messageId` 合并；历史导入按 messageId 合并 chunk 后标记 final，避免“已完成会话仍显示正在思考”。

历史 HTTP 查询可用 `compact=1` 跳过 `assistant.delta`：实时 WS 仍需要增量，但分页按可渲染事件走，否则一次长回答的 token 增量会占满整个窗口。

## 权限模式

| 模式 | 行为 |
|---|---|
| `default` | 敏感工具经 `canUseTool` 挂起，前端审批 |
| `acceptEdits` | 文件编辑自动通过，命令仍询问 |
| `plan` | 只读规划 |
| `auto` / `dontAsk` | 交给 CLI 分类器/既有规则 |
| `bypassPermissions` | UI 语义为“全部允许” |

**root 限制**：Claude Code 拒绝 root 使用 `--dangerously-skip-permissions`。因此 `bypassPermissions` 在服务端被**等价实现**为：CLI 以 `default` 启动，`canUseTool` 立即 allow。工具调用与结果仍然进入 transcript/审计，便于追溯。`AskUserQuestion` 例外：它需要人的答案，即使 `bypassPermissions` 也走问答面板；`ExitPlanMode` 在 plan 模式下同理。

## 不变量

1. WebSocket 断开不得停止 ClaudeRuntime。
2. transcript 只追加，不因压缩/重连删除；UI 窗口化读取。
3. 会话 id（Web）稳定；Claude session id 只作为 `resume` 参数。
4. 所有 cwd 必须 realpath 后落在允许目录内。
5. 密钥只存在 `data/`（0600）或服务环境变量；API 不回显完整密钥。
6. `bypassPermissions` 不直接透传为 CLI flag（root 会拒绝）。
7. 历史导入必须合并同 messageId 的 assistant chunk，并标记 final。
8. 页面重连必须同时恢复：状态、待审批、待回答的问题、待确认的计划、活动工具、后台任务、最近事件。

## 前端布局

桌面端使用“侧栏 + 居中内容主轴 + 按需抽屉”：侧栏宽 264px；聊天消息流和输入区内层共用 `--content-max: 900px` 的居中主轴；任务抽屉覆盖在右侧，不常驻占宽。聊天头部拆成两层：第一层标题/状态与任务、旁问、设置；第二层路径、成本、上下文、模型、权限。手机端侧栏变抽屉，Home 先显示最近会话，新建会话表单放在后面；任务抽屉改为底部 sheet。

草稿按 `cw.draft.<sessionId>` 存 localStorage，发送或清空后删除；会话内查找通过 Ctrl/Cmd+F 打开，按 `.msg` 文本匹配并高亮当前命中，同时提供上一条/下一条提问跳转。文档标题在运行/待审批时显示 `●`/`(!)` badge；桌面通知只在用户授权且页面隐藏时发送。

## 任务与用量

后台任务来自 `task_started/progress/updated/notification` 与 `background_tasks_changed`，保存在 `ClaudeRuntime.tasks` 并通过 `session.state` 下发；前台工具来自 `activeTools/currentTool`，带命令或文件摘要。任务抽屉同时显示两类活动，对后台任务提供 `POST /api/sessions/:id/tasks/:taskId/stop`（SDK `stopTask()`），对前台工具提供“停止当前回合”；停止结果由后续事件确认。`STOP` 的 interrupt receipt 中的 `still_queued` 会提示仍有追加消息会在下一回合执行。

每回合 `result.usage` 解析为 `TurnUsageView`（输入/输出、cache read/write、5m/1h 缓存写入），并持久化到 `SessionMeta.usage`；状态页显示缓存命中率和缓存有效期估计。`rate_limit_event` 写入 `state.rateLimits`，状态页展示 5h/7d 利用率与重置时间。推理强度通过 `DEFAULT_EFFORT`（默认 max）作为会话默认，启动时传 SDK `Options.effort`，运行中通过 `applyFlagSettings({ effortLevel })` 切换，`SessionMeta.effort` 持久化；Max 仅本会话。

## 语音链路

```text
整段转写：MediaRecorder(WebM) → POST /api/voice/transcribe → provider
  ├─ Gemini generateContent（可经 HTTPS 中转）
  ├─ OpenAI 兼容 /audio/transcriptions
  ├─ Volcengine bigmodel_nostream（ffmpeg → 16k PCM）
  └─ browser SpeechRecognition（客户端）
→ 返回 text → 插入输入框光标

实时流式：麦克风 PCM16 → /ws/voice → createLiveSession(active provider)
  ├─ GeminiLiveSession         → BidiGenerateContent（16k）
  ├─ OpenAIRealtimeLiveSession → Realtime transcription（24k，双 schema）
  ├─ OpenAISegmentLiveSession  → 能量 VAD → /audio/transcriptions
  └─ VolcengineLiveSession     → bigmodel 双向流式（16k）
→ ready/partial/final → 前端锚点区间替换 → 停止后只收定稿
```

实时链路与整段转写共用同一份 `data/voice.json` 配置；实时不可用时前端自动回退整段转写。详见 [语音渠道](VOICE-ASR.md)。

## 附件链路

```text
浏览器 File/粘贴/拖拽
  → POST /api/sessions/:id/attachments（JSON base64）
  → data/attachments/<sessionId>/<uuid>.<ext> + <uuid>.json（0600）
  → 输入区 chip（只持有附件 id）
  → 发送：WS/HTTP user.message { text, attachments: [id] }
  → AttachmentStore.resolve()：图片 base64 / 小文本内联 / 其他文件绝对路径
  → ClaudeRuntime.buildUserContent()：text block + image block
  → Agent SDK 流式输入 → Claude Code
  → transcript 只写附件描述；历史经鉴权附件 URL 回放
```

附件按会话隔离，磁盘名由服务端随机生成；服务端不接受客户端提供的路径。图片只允许 PNG/JPEG/GIF/WebP，SVG 作为普通文件强制下载。详见 [附件链路](ATTACHMENTS.md)。

工具结果里的 image block 走独立链路：`ToolImageStore` 落盘到 `data/tool-images`，transcript 只存描述符，浏览器经需登录的会话端点读取；见 [工具结果图片](TOOL-IMAGES.md)。

## 更新链路

```text
设置页“立即更新”
  → POST /api/update/apply（登录 + 运行中会话确认）
  → 写 data/updates/request.json
  → systemctl start claude-web-update.service（独立 oneshot，不在 Web 进程内）
  → feed latest.json + Ed25519 验签
  → 下载 tarball → sha256 → tar 安全检查 → staging
  → staging 临时 DATA_DIR + 回环端口健康检查
  → stop claude-web.service
  → 原子切换 current 软链
  → start claude-web.service → 真实 /api/health
  → 成功写 installed.json；失败切回上一版本
```

Web 进程不会替换自己正在运行的文件；版本目录、`current` 软链、`bin/claude-web-update.mjs` 和 `data/` 的关系见 [系统更新](UPDATER.md)。git 开发 checkout 和平铺安装不启用这条自动更新路径。

## 安全边界

控制台 = 服务运行用户的远程终端。认证、HTTPS、反向代理限流、工作区白名单是外围；默认 `default` 权限是内层。公网部署建议叠加统一身份网关。自动更新还额外要求 HTTPS、sha256、Ed25519 验签和 tar 解压校验。
