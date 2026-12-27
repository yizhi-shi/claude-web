<script setup lang="ts">
import { computed, ref } from 'vue';
import { locale, t } from '../i18n';
import type {
  AppConfig,
  EffortLevel,
  ExtensionsView,
  McpServerView,
  PermissionMode,
  SessionRuntimeState,
  SettingsTab,
} from '../types';
import { effortLabel, formatCost, formatTokens, prettyPath, resolveModelName, statusLabel } from '../utils';
import Icon from './Icon.vue';

const props = defineProps<{
  state: SessionRuntimeState | null;
  appConfig: AppConfig | null;
  tab: SettingsTab;
  modelBusy: boolean;
  modeBusy: boolean;
  contextRefreshing: boolean;
  extensionsView: ExtensionsView | null;
  extensionsLoading: boolean;
  extensionsError: string;
  mcpBusy: string;
  forking: boolean;
  running: boolean;
  modeLabel: string;
}>();

const emit = defineEmits<{
  close: [];
  'update:tab': [tab: SettingsTab];
  'apply-model': [value: string];
  'apply-mode': [mode: PermissionMode];
  'apply-effort': [level: EffortLevel | null];
  'refresh-context': [];
  'refresh-extensions': [];
  'reconnect-mcp': [server: McpServerView];
  'toggle-mcp': [server: McpServerView];
  fork: [];
  stop: [];
}>();

const settingsTabs: Array<{ value: SettingsTab; label: string }> = [
  { value: 'model', label: '模型' },
  { value: 'permission', label: '权限' },
  { value: 'extensions', label: '扩展' },
  { value: 'info', label: '状态' },
];

interface ModelPreset {
  value: string;
  label: string;
  hint: string;
  detail?: string;
  custom?: boolean;
}

/**
 * Every model tile is derived from settings.json:
 * - "default" follows the top-level model;
 * - one tile per ANTHROPIC_DEFAULT_<ALIAS>_MODEL mapping, labelled with its
 *   _NAME (when present) and pointing at its _DESCRIPTION / model id;
 * - ANTHROPIC_CUSTOM_MODEL_OPTION becomes its own tile.
 * No alias names, targets or display names are hard-coded here.
 */
const modelPresets = computed<ModelPreset[]>(() => {
  const models = props.appConfig?.models;
  const configured = models?.configured || '';
  const resolved = models?.resolved || '';
  const defaultHint =
    configured && resolved && resolved !== configured
      ? `${configured} → ${resolved}`
      : configured || resolved || t('跟随设置');
  const presets: ModelPreset[] = [
    {
      value: 'default',
      label: t('默认'),
      hint: defaultHint,
      detail: t('跟随 settings.json 的默认模型'),
    },
  ];
  for (const entry of models?.aliasList ?? []) {
    presets.push({
      value: entry.alias,
      label: entry.name || entry.alias,
      hint: entry.name ? `${entry.alias} → ${entry.model}` : entry.model,
      detail: entry.description || entry.model,
    });
  }
  if (models?.custom) {
    presets.push({
      value: models.custom,
      label: models.customName || models.custom,
      hint: models.custom,
      detail: models.customDescription || models.custom,
      custom: true,
    });
  }
  return presets;
});

/** Resolve a raw model id / alias to the display name configured in settings.json. */
function modelDisplayName(raw: string | undefined): string {
  return resolveModelName(props.appConfig?.models, raw) || t('默认模型');
}

const customModel = ref(props.state?.modelOverride ?? '');

/** “默认” is active only while the session has no explicit user selection. */
function presetActive(value: string): boolean {
  const override = props.state?.modelOverride;
  if (value === 'default') return !override;
  return !!override && override === value;
}

const effortLevels: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];

function effortHint(level: EffortLevel): string {
  return level === 'max' ? t('最高（默认）') : effortLabel(level);
}

const MCP_SCOPE_LABELS: Record<string, string> = {
  user: '用户',
  project: '项目',
  local: '本地',
  claudeai: 'Claude.ai',
  managed: '托管',
  enterprise: '企业',
  dynamic: '动态',
  plugin: '插件',
  sdk: 'SDK',
  agent: '子代理',
};

/** MCP config scopes arrive as raw English tokens; keep them readable in Chinese. */
function mcpScopeLabel(value: string | undefined): string {
  if (!value) return '';
  if (locale.value === 'en') return value;
  return MCP_SCOPE_LABELS[value] ?? value;
}

const CONTEXT_CATEGORY_LABELS: Record<string, string> = {
  system_prompt: '系统提示词',
  system_tools: '系统工具',
  mcp_tools: 'MCP 工具',
  mcp_instructions: 'MCP 说明',
  mcp_tools_deferred: 'MCP 工具（延迟加载）',
  system_tools_deferred: '系统工具（延迟加载）',
  custom_agents: '自定义子代理',
  memory_files: '记忆文件',
  skills: '技能',
  messages: '消息',
  autocompact_buffer: '自动压缩预留',
  compact_buffer: '压缩预留',
  free_space: '剩余空间',
};

/** Context-usage rows carry a stable id; the English name is only a fallback. */
function contextCategoryLabel(category: { id?: string; name: string }): string {
  const key = category.id ? CONTEXT_CATEGORY_LABELS[category.id] : undefined;
  return key ? t(key) : category.name;
}

const cacheHitPercent = computed(() => {
  const usage = props.state?.usage;
  if (!usage) return 0;
  const read = usage.cacheReadTokens ?? 0;
  const total = (usage.inputTokens ?? 0) + read + (usage.cacheCreationTokens ?? 0);
  return total > 0 ? Math.round((read / total) * 100) : 0;
});

const cacheExpiry = computed(() => {
  const usage = props.state?.usage;
  if (!usage?.at) return '';
  const parts: string[] = [];
  if ((usage.cacheWrite5mTokens ?? 0) > 0) {
    parts.push(`5m ${new Date(usage.at + 5 * 60_000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  }
  if ((usage.cacheWrite1hTokens ?? 0) > 0) {
    parts.push(`1h ${new Date(usage.at + 60 * 60_000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  }
  return parts.join(' · ');
});

function rateLimitLabel(type: string | undefined): string {
  if (type === 'five_hour') return t('5 小时限额');
  if (type === 'seven_day') return t('7 天限额');
  if (type === 'seven_day_opus') return t('7 天 Opus 限额');
  if (type === 'seven_day_sonnet') return t('7 天 Sonnet 限额');
  if (type === 'overage') return t('超额用量');
  return t('用量限额');
}

function rateLimitValue(limit: { utilization?: number; resetsAt?: number }): string {
  const percent = typeof limit.utilization === 'number' ? `${Math.round(limit.utilization * 100)}%` : '—';
  if (!limit.resetsAt) return percent;
  return `${percent} · ${new Date(limit.resetsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function saveModel(): void {
  emit('apply-model', customModel.value);
}

function mcpStatusLabel(status: McpServerView['status']): string {
  return (
    {
      connected: t('已连接'),
      failed: t('失败'),
      'needs-auth': t('需要认证'),
      pending: t('连接中'),
      disabled: t('已停用'),
    }[status] ?? status
  );
}

function mcpTone(status: McpServerView['status']): string {
  if (status === 'connected') return 'on';
  if (status === 'failed') return 'error';
  if (status === 'needs-auth') return 'warn';
  if (status === 'pending') return 'busy';
  return 'off';
}

function mcpToolsPreview(server: McpServerView): string {
  return server.tools.slice(0, 4).map((tool) => tool.name).join('、');
}

function mcpToolsTitle(server: McpServerView): string {
  return server.tools.map((tool) => tool.name).join('\n');
}

function categoryWidth(tokens: number | undefined): string {
  const max = props.state?.contextUsage?.maxTokens ?? 0;
  if (!max || !tokens) return '0%';
  return `${Math.max(1, Math.min(100, Math.round((tokens / max) * 100)))}%`;
}
</script>

<template>
      <div class="popover-backdrop" @click="emit('close')" />
      <div class="session-popover settings-popover">
        <div class="popover-head">
          <span>{{ t('会话设置') }}</span>
          <button class="icon-btn tiny" @click="emit('close')">
            <Icon name="x" :size="15" />
          </button>
        </div>

        <div class="popover-tabs">
          <button
            v-for="option in settingsTabs"
            :key="option.value"
            class="popover-tab"
            :class="{ active: tab === option.value }"
            @click="emit('update:tab', option.value)"
          >
            {{ t(option.label) }}
          </button>
        </div>

        <template v-if="tab === 'model'">
          <div class="popover-current">
            <span class="mini-label">{{ t('当前模型') }}</span>
            <code :title="state?.model || appConfig?.models.configured || ''">{{ modelDisplayName(state?.model || appConfig?.models.configured || appConfig?.models.resolved) }}</code>
          </div>
          <p v-if="appConfig?.models.configured" class="popover-note">
            {{ t('设置：{model}', { model: appConfig.models.configured }) }}
            <template v-if="appConfig.models.resolved && appConfig.models.resolved !== appConfig.models.configured">
              → {{ appConfig.models.resolved }}
            </template>
          </p>
          <div class="model-grid">
            <button
              v-for="preset in modelPresets"
              :key="preset.value"
              class="model-option"
              :class="{ active: presetActive(preset.value), custom: preset.custom }"
              :disabled="modelBusy"
              :title="preset.detail"
              @click="emit('apply-model', preset.value)"
            >
              <span>{{ preset.label }}</span>
              <small>{{ preset.hint }}</small>
            </button>
          </div>
          <label class="popover-field">
            <span class="mini-label">{{ t('自定义模型 ID') }}</span>
            <input
              v-model="customModel"
              class="text-input"
              :placeholder="t('留空使用默认模型')"
              spellcheck="false"
              @keydown.enter.prevent="saveModel"
            />
          </label>
          <button class="btn secondary block" :disabled="modelBusy" @click="saveModel">
            <span v-if="modelBusy" class="spinner tiny" />
            {{ t('应用模型') }}
          </button>
          <p class="popover-note">
            {{ t('模型选项来自 settings.json：ANTHROPIC_DEFAULT_*_MODEL 及其 _NAME / _DESCRIPTION、ANTHROPIC_CUSTOM_MODEL_OPTION；也可填写完整模型 ID 或其他别名。修改 settings.json 后刷新页面即可生效。') }}
          </p>
          <div class="popover-sep" />
          <span class="mini-label">{{ t('推理强度') }}</span>
          <div class="effort-list">
            <button
              v-for="level in effortLevels"
              :key="level"
              class="effort-option"
              :class="{ active: state?.effort === level }"
              :disabled="modelBusy"
              :title="effortHint(level)"
              @click="emit('apply-effort', level)"
            >
              {{ effortLabel(level) }}
            </button>
          </div>
          <p class="popover-note">
            {{ t('仅对支持推理强度的模型生效；最高只作用于当前会话，不写入设置文件。') }}
            <template v-if="appConfig?.defaultEffort">
              {{ t('服务端默认：{level}', { level: effortLabel(appConfig.defaultEffort) }) }}
            </template>
          </p>
        </template>

        <template v-else-if="tab === 'permission'">
          <span class="mini-label">{{ t('权限模式') }}</span>
          <div class="mode-list">
            <button
              v-for="mode in appConfig?.permissionModes ?? []"
              :key="mode.value"
              class="mode-option"
              :class="{
                active: state?.permissionMode === mode.value,
                danger: mode.value === 'bypassPermissions',
              }"
              :disabled="modeBusy"
              @click="emit('apply-mode', mode.value)"
            >
              <span>{{ t(mode.label) }}</span>
              <Icon v-if="state?.permissionMode === mode.value" name="check" :size="14" />
            </button>
          </div>
        </template>

        <template v-else-if="tab === 'extensions'">
          <div class="ext-title">
            <span class="mini-label">{{ t('MCP 服务器') }}</span>
            <button class="mini-link" :disabled="extensionsLoading" @click="emit('refresh-extensions')">
              <span v-if="extensionsLoading" class="spinner tiny" />
              {{ extensionsLoading ? t('读取中…') : t('刷新') }}
            </button>
          </div>
          <p v-if="extensionsError" class="ext-error">{{ extensionsError }}</p>
          <template v-if="extensionsView?.available">
            <div v-if="extensionsView.mcpError" class="ext-error">{{ extensionsView.mcpError }}</div>
            <div v-if="extensionsView.mcpServers.length" class="mcp-list">
              <div v-for="server in extensionsView.mcpServers" :key="server.name" class="mcp-item">
                <div class="mcp-row">
                  <span class="status-dot" :class="mcpTone(server.status)" />
                  <span class="mcp-name" :title="server.name">{{ server.name }}</span>
                  <span class="mcp-status">{{ mcpStatusLabel(server.status) }}</span>
                  <span v-if="server.scope || server.source" class="mcp-scope">{{ mcpScopeLabel(server.scope || server.source) }}</span>
                </div>
                <div class="mcp-meta">
                  <span v-if="server.serverName">
                    {{ server.serverName }}<template v-if="server.serverVersion"> {{ server.serverVersion }}</template>
                  </span>
                  <span>{{ server.tools.length }} 个工具</span>
                </div>
                <div v-if="server.tools.length" class="mcp-tools" :title="mcpToolsTitle(server)">
                  {{ mcpToolsPreview(server) }}
                  <span v-if="server.tools.length > 4">等 {{ server.tools.length }} 个</span>
                </div>
                <div v-if="server.status === 'needs-auth'" class="mcp-warn">
                  {{ t('需要认证：请在终端运行 /mcp 完成登录') }}
                </div>
                <div v-if="server.error" class="mcp-error" :title="server.error">{{ server.error }}</div>
                <div class="mcp-actions">
                  <span v-if="mcpBusy === server.name" class="spinner tiny" />
                  <button
                    v-if="server.status !== 'disabled'"
                    class="mini-action"
                    :disabled="mcpBusy === server.name"
                    @click="emit('reconnect-mcp', server)"
                  >
                    重连
                  </button>
                  <button
                    class="mini-action"
                    :disabled="mcpBusy === server.name"
                    @click="emit('toggle-mcp', server)"
                  >
                    {{ server.status === 'disabled' ? t('启用') : t('停用') }}
                  </button>
                </div>
              </div>
            </div>
            <p v-else class="popover-note">
              当前会话没有 MCP 服务器。可在 ~/.claude.json、项目 .mcp.json 或插件中配置后重新打开会话。
            </p>

            <div class="popover-sep" />
            <div class="ext-title"><span class="mini-label">{{ t('子代理') }}</span></div>
            <div v-if="extensionsView.agentsError" class="ext-error">{{ extensionsView.agentsError }}</div>
            <div v-if="extensionsView.agents.length" class="agent-list">
              <div v-for="agent in extensionsView.agents" :key="agent.name" class="agent-item">
                <div class="agent-row">
                  <span class="agent-name">{{ agent.name }}</span>
                  <span v-if="agent.model" class="agent-model">{{ agent.model }}</span>
                </div>
                <p v-if="agent.description" class="agent-desc">{{ agent.description }}</p>
              </div>
            </div>
            <p v-else class="popover-note">没有可用的子代理列表。</p>
            <p class="popover-note">
              子代理在项目 <code>.claude/agents</code> 或 <code>~/.claude/agents</code>
              中定义；Web 端只读展示。
            </p>
            <div class="popover-sep" />
            <p class="popover-note">
              插件市场、hooks 与 MCP 认证仍由 Claude Code CLI 管理；Web 端不会修改配置文件。
            </p>
          </template>
          <p v-else-if="!extensionsLoading && !extensionsError" class="popover-note">
            会话尚未运行，发送一条消息或重新打开页面后再查看扩展。
          </p>
        </template>

        <template v-else-if="tab === 'info'">
          <div class="popover-info-list">
            <div class="popover-meta">
              <span>状态</span>
              <code>{{ statusLabel(state?.status) }}</code>
            </div>
            <div class="popover-meta">
              <span>模型</span>
              <code>{{ state?.model || '默认模型' }}</code>
            </div>
            <div class="popover-meta">
              <span>权限</span>
              <code>{{ modeLabel || '—' }}</code>
            </div>
            <div class="popover-meta">
              <span>工作目录</span>
              <code :title="state?.cwd ?? ''">{{ prettyPath(state?.cwd ?? '') }}</code>
            </div>
            <div v-if="state?.claudeSessionId" class="popover-meta">
              <span>会话 ID</span>
              <code>{{ state.claudeSessionId.slice(0, 8) }}…</code>
            </div>
            <div class="popover-meta">
              <span>CLI</span>
              <code>{{ state?.claudeVersion ?? appConfig?.versions.cli ?? '—' }}</code>
            </div>
            <div v-if="state?.costUsd" class="popover-meta">
              <span>费用</span>
              <code>{{ formatCost(state.costUsd) }}</code>
            </div>
            <div v-if="state?.usage?.totalTokens" class="popover-meta">
              <span>上回合 token</span>
              <code>{{ formatTokens(state.usage.totalTokens) }}</code>
            </div>
            <div v-if="state?.usage && (state.usage.cacheReadTokens || state.usage.cacheCreationTokens)" class="popover-meta">
              <span>缓存命中</span>
              <code>{{ cacheHitPercent }}%</code>
            </div>
            <div v-if="state?.usage?.cacheReadTokens" class="popover-meta">
              <span>缓存读取</span>
              <code>{{ formatTokens(state.usage.cacheReadTokens) }}</code>
            </div>
            <div v-if="state?.usage && (state.usage.cacheWrite5mTokens || state.usage.cacheWrite1hTokens)" class="popover-meta">
              <span>缓存写入</span>
              <code>
                <template v-if="state.usage.cacheWrite5mTokens">5m {{ formatTokens(state.usage.cacheWrite5mTokens) }}</template>
                <template v-if="state.usage.cacheWrite5mTokens && state.usage.cacheWrite1hTokens"> · </template>
                <template v-if="state.usage.cacheWrite1hTokens">1h {{ formatTokens(state.usage.cacheWrite1hTokens) }}</template>
              </code>
            </div>
            <div v-if="cacheExpiry" class="popover-meta">
              <span>缓存有效期</span>
              <code>{{ cacheExpiry }}</code>
            </div>
            <div v-for="limit in state?.rateLimits ?? []" :key="limit.rateLimitType" class="popover-meta">
              <span>{{ rateLimitLabel(limit.rateLimitType) }}</span>
              <code>{{ rateLimitValue(limit) }}</code>
            </div>
            <div v-if="state?.activeTools?.length" class="popover-meta">
              <span>活动工具</span>
              <code>{{ state.activeTools.map((tool) => tool.name).join('、') }}</code>
            </div>
          </div>

          <div class="popover-sep" />
          <div class="context-title">
            <span class="mini-label">上下文用量</span>
            <button class="mini-link" :disabled="contextRefreshing" @click="emit('refresh-context')">
              <span v-if="contextRefreshing" class="spinner tiny" />
              {{ contextRefreshing ? '读取中…' : '刷新' }}
            </button>
          </div>
          <template v-if="state?.contextUsage">
            <div class="context-summary">
              {{ formatTokens(state.contextUsage.totalTokens) || '—' }} /
              {{ formatTokens(state.contextUsage.maxTokens) || '—' }}
              <span>· {{ Math.round(state.contextUsage.percentage ?? 0) }}%</span>
            </div>
            <div v-if="state.contextUsage.categories?.length" class="context-cats">
              <div v-for="category in state.contextUsage.categories" :key="category.name" class="context-cat">
                <span class="context-cat-name">{{ contextCategoryLabel(category) }}</span>
                <span class="context-cat-bar"><span :style="{ width: categoryWidth(category.tokens) }" /></span>
                <span class="context-cat-value">{{ formatTokens(category.tokens) }}</span>
              </div>
            </div>
          </template>
          <p v-else class="popover-note">暂无上下文数据；发送一条消息后再查看。</p>

          <div class="popover-sep" />
          <button
            class="btn ghost block"
            :disabled="forking || !state?.claudeSessionId"
            :title="
              running
                ? t('先停止当前回合，再复制会话')
                : t('从当前对话末尾创建一个独立分支，原会话不受影响。')
            "
            @click="emit('fork')"
          >
            <span v-if="forking" class="spinner tiny" />
            <Icon v-else name="gitBranch" :size="14" />
            {{ t('复制会话（Fork）') }}
          </button>
          <p class="popover-note">
            {{ t('从当前对话末尾创建一个独立分支，原会话不受影响。') }}
          </p>
          <div class="popover-sep" />
          <button class="btn ghost danger-text block" @click="emit('stop')">结束后台进程</button>
          <p class="popover-note">
            关闭浏览器页面不会停止后台任务；再次打开会自动附着并回放。结束后台进程只停止进程，聊天记录保留。
          </p>
        </template>
      </div>
</template>
