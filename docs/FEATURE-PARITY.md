# VSCode Claude Code 插件能力对照

> 状态: current
> 最后核对: 2026-12-15
> 事实源: 本机 `anthropic.claude-code` 插件 2.1.347、CLI 2.1.347、Agent SDK 0.3.347（内置 CLI 2.1.347）
> 关联: [架构](ARCHITECTURE.md) · [Roadmap](ROADMAP.md)

## 对照表

| 能力 | VSCode 插件 | Web 控制台 | 说明 |
|---|---|---|---|
| 对话流式输出 | ✅ | ✅ | `includePartialMessages` + `assistant.delta` |
| Markdown / 代码高亮 | ✅ | ✅ | markdown-it + highlight.js |
| 工具调用卡片 | ✅ | ✅ | 可折叠，命令/结果可复制 |
| 文件编辑 diff | ✅ | ✅ | Edit/Write/MultiEdit 统一 diff |
| 权限审批 | ✅ | ✅ | 允许一次 / 本次会话 / 拒绝；超时拒绝；auto mode 无法检查的操作只允许一次并显示警告，不生成会话级允许规则 |
| 权限模式切换 | ✅ | ✅ | default / acceptEdits / plan / auto / dontAsk / bypass |
| 会话历史与续聊 | ✅ | ✅ | 扫描 `~/.claude/projects`，`resume` |
| Fork 会话 | ✅ | ✅ | 用户消息「从此处创建分支」与会话设置「复制会话」；SDK `forkSession` 新建 Claude 分支并重映射 UUID，复制可见历史/附件/工具图片；运行中点击先确认停止当前回合（服务端仍拒绝运行中直接调用）。不复制 file-history/checkpoint |
| 历史分页 / 加载更早 | ✅ | ✅ | 消息级分页（`compact=1` 过滤 token delta）；滚到顶部自动加载，按钮兜底 |
| 运行中追加消息 | ✅ | ✅ | 立即显示并标记「已追加到当前会话」；CLI 回显 uuid 即确认，可在当前回合工具轮次间折入；服务重启自动重发关服时未确认的消息 |
| 工具结果图片预览 | ✅ | ✅ | Read/截图等工具返回的 image block 落盘到 `data/tool-images`；工具卡缩略图 + 页内 lightbox + 新标签打开；需登录 |
| 工具输出文本预览 | ✅ | ✅ | 完整输出以 `text/plain` Blob 在新标签打开；Bash ANSI 转义会剥离 |
| 会话列表状态 | ✅ | ✅ | 运行中 / 等待审批 / 空闲 / 停止 / 异常 |
| 后台任务/子代理状态 | ✅ | ✅ | task_started/progress/updated/notification；右侧任务抽屉显示当前前台工具（含命令/文件摘要）、耗时、最近工具、token，并可停止当前回合或后台任务 |
| 上下文用量 / 费用 | ✅ | ✅ | `getContextUsage` + `total_cost_usd`；状态页显示上回合 token、缓存读取/写入、5m/1h 缓存有效期 |
| 上下文压缩提示 | ✅ | ✅ | status / compact_boundary 事件 |
| 计划用量限额 | ✅ | ✅ | 消费 `rate_limit_event`；状态页显示 5h/7d 利用率与重置时间，接近/达到上限时提示 |
| 推理强度 | ✅ | ✅ | 模型面板提供 low/medium/high/xhigh/max；默认 `DEFAULT_EFFORT=max`，会话内 `applyFlagSettings` 生效，Max 不写入 settings |
| 草稿与查找 | ✅ | ✅ | 草稿按会话持久化，刷新/切会话恢复；Ctrl/Cmd+F 会话内查找、上一处/下一处、上一条/下一条提问 |
| 完成通知 | ✅ | ✅ | 标签页标题 badge 始终显示运行/待处理；用户开启桌面通知后，后台标签页完成或等待审批时通知 |
| 斜杠命令 | ✅ | ✅ | init 的 `slash_commands` + 内置菜单；`/model`、`/context`、`/usage`、`/status`、`/permissions`、`/config`、`/mcp`、`/agents`、`/help` 由 Web 原生面板处理，其余交给 CLI |
| 系统配置输出 | ✅ | ✅ | `<synthetic>` 消息渲染为「系统」通知，不显示 `<synthetic>` 模型 chip；空的 `No response requested.` 不占对话 |
| Skills | ✅ | ✅ | init 的 `skills`，按 `/名字` 插入 |
| `@` 文件引用 | ✅ | ✅ | `rg --files` 搜索，插入相对路径 |
| Plan mode | ✅ | ✅ | 可选择 plan 模式；`ExitPlanMode` 展示计划，支持批准 / 退回完善 / 修改意见 |
| 交互式提问（AskUserQuestion） | ✅ | ✅ | 原生问答面板：单选、多选、描述/预览、自由输入、跳过；答案经 `updatedInput.answers` 回传，刷新可恢复 |
| 图片粘贴/附件 | ✅ | ✅ | 粘贴/拖拽/选择文件；图片走 image content block，小文本内联，其他文件按路径引用 |
| 旁问（`/btw`） | ✅ | ✅ | 顶栏入口或主输入框 `/btw` 均可打开可关闭、可拖拽调整高度的浮动面板；使用最近对话的紧凑上下文回答，禁工具、不 resume 主会话、不写入主对话、不新增 Claude 会话文件 |
| 检查点 / 回退 | ✅ | ✅ | 用户消息「回退代码到此处」：先 dry-run 预览文件数/增删行，确认后调用 SDK `rewindFiles` 恢复工作区；运行中点击先确认停止当前回合；需 `FILE_CHECKPOINTING=1`（默认开），不复制 file-history 到 Fork；对话级 rewind 仍未做 |
| 终端集成 | ✅ | ⏳ | 有意不做；避免把控制台变成无结构终端 |
| 文件树/编辑器 | ✅（部分版本） | ⏳ | 暂时后置；保持核心精简 |
| Git 面板 | 第三方/插件 | ⏳ | 后置 |
| MCP / 插件管理 | ✅ | 🟡 | MCP 状态、工具、错误、重连、当前会话启停；子代理只读列表。插件市场、hooks、MCP 认证仍由 CLI 管理，不做配置文件编辑 |
| 多模型供应商 | 取决于 CLI | ✅ | 读取 user/project/local settings 顶层 `model` 并解析 `ANTHROPIC_DEFAULT_*_MODEL`；runtime 显式传模型避免 env 覆盖；聊天页模型面板支持别名/自定义 ID，设置修改刷新即生效 |
| 手机/平板 | ❌ | ✅ | 响应式 + 抽屉侧栏 + 底部输入区 |
| 亮/暗主题 | ✅ | ✅ | CSS token 切换，本地记忆 |
| 中英文界面 | 取决于插件/CLI | ✅ | 内置中文/English 字典与切换；按浏览器持久化，登录页/侧栏/设置均可切换 |
| 页面刷新不中断 | ❌（IDE 重载会断） | ✅ | 服务端常驻 + 事件回放 |
| 多标签同时附着 | ❌ | ✅ | 同一会话多 WebSocket 订阅 |
| 语音输入 | ❌（插件有语音相关能力但非通用） | ✅（点击听写，三种实时） | Gemini Live / OpenAI Realtime / OpenAI 分段 / 火山引擎流式 / 浏览器；配置在设置页，停止后立即收尾 |

## 升级跟进流程

1. 更新 VSCode 插件或 CLI 后运行：
   ```bash
   node scripts/check-upstream.mjs
   claude --help
   ```
2. 对照插件 `package.json` 与 `extension.js` 的协议关键字（只做能力核对，不复制代码/素材）：
   ```bash
   grep -rhoE -- '--[a-z-]+|can_use_tool|control_request|--input-format|--include-partial-messages' \
     ~/.vscode-server/extensions/anthropic.claude-code-*/extension.js | sort -u
   ```
3. 对照 SDK 类型：
   ```bash
   grep -nE 'export declare type (SDKMessage|CanUseTool|PermissionResult)|new SDK message|getContextUsage|supportedCommands' \
     node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts
   ```
4. 若新增事件/控制方法：
   - 在 `server/src/types.ts` 增加 UI 事件；
   - 在 `runtime.ts` 映射；
   - 在 `Chat.vue` / `MessageItem.vue` 渲染；
   - 更新本矩阵与 `docs/ARCHITECTURE.md`。
5. 回归：一次文本回合、一次 Write 审批 + 页面刷新、一次长 Bash 实时状态、一次 `/` 与 `@` 菜单。

**边界**：这是独立实现，不复用插件的 webview 代码或图片资源；仅依据 CLI/SDK 的公开协议与 UX 观察。
