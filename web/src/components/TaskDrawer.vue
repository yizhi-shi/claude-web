<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { t } from '../i18n';
import type { TaskView } from '../types';
import { formatTokens } from '../utils';
import Icon from './Icon.vue';

const props = defineProps<{
  open: boolean;
  tasks: TaskView[];
  activeTools?: { name: string; toolUseId?: string; startedAt: number; elapsedSeconds?: number; detail?: string }[];
  currentTool?: { name: string; toolUseId?: string; startedAt: number; elapsedSeconds?: number; detail?: string };
  statusDetail?: string;
  stopping?: boolean;
  busyTask?: string;
  notificationsEnabled?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  stop: [taskId: string];
  'stop-turn': [];
  'enable-notifications': [];
}>();

const filter = ref<'active' | 'done'>('active');
const now = ref(Date.now());
let timer: number | undefined;

const activeTasks = computed(() =>
  props.tasks.filter((task) => task.status === 'running' || task.status === 'pending'),
);
const activeToolItems = computed(() => {
  const tools = props.activeTools ?? [];
  if (tools.length > 0) return tools;
  return props.currentTool ? [props.currentTool] : [];
});
const activeCount = computed(() => activeTasks.value.length + activeToolItems.value.length);
const doneTasks = computed(() =>
  props.tasks.filter((task) => task.status !== 'running' && task.status !== 'pending'),
);
const visible = computed(() => (filter.value === 'active' ? activeTasks.value : doneTasks.value));

const labels: Record<string, string> = {
  pending: '等待中',
  running: '进行中',
  completed: '已完成',
  failed: '失败',
  killed: '已停止',
  paused: '已暂停',
};

function toolDuration(tool: { startedAt: number; elapsedSeconds?: number }): string {
  if (typeof tool.elapsedSeconds === 'number') return `${Math.round(tool.elapsedSeconds)}s`;
  return duration({ startedAt: tool.startedAt, status: 'running' } as TaskView);
}

function duration(task: TaskView): string {
  const end = task.endTime ?? (task.status === 'running' || task.status === 'pending' ? now.value : undefined);
  if (!end) return '';
  const seconds = Math.max(0, Math.round((end - task.startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

onMounted(() => {
  timer = window.setInterval(() => {
    if (props.open) now.value = Date.now();
  }, 1000);
});

onUnmounted(() => {
  if (timer) window.clearInterval(timer);
});
</script>

<template>
  <div v-if="open" class="task-backdrop" @click="emit('close')" />
  <aside v-if="open" class="task-drawer" role="dialog" aria-modal="true" :aria-label="t('后台任务')">
    <div class="task-head">
      <div>
        <h2>{{ t('后台任务') }}</h2>
        <p>{{ t('子代理、后台命令与工作流') }}</p>
      </div>
      <button class="icon-btn" :title="t('关闭')" @click="emit('close')">
        <Icon name="x" :size="17" />
      </button>
    </div>

    <div class="task-tabs" role="tablist">
      <button
        class="task-tab"
        :class="{ active: filter === 'active' }"
        role="tab"
        :aria-selected="filter === 'active'"
        @click="filter = 'active'"
      >
        {{ t('进行中') }}
        <span v-if="activeCount" class="task-count">{{ activeCount }}</span>
      </button>
      <button
        class="task-tab"
        :class="{ active: filter === 'done' }"
        role="tab"
        :aria-selected="filter === 'done'"
        @click="filter = 'done'"
      >
        {{ t('已完成') }}
        <span v-if="doneTasks.length" class="task-count">{{ doneTasks.length }}</span>
      </button>
    </div>

    <div class="task-list">
      <section v-if="filter === 'active' && activeToolItems.length > 0" class="task-running-tools">
        <div class="task-section-title">{{ t('当前正在执行') }}</div>
        <div v-for="tool in activeToolItems" :key="tool.toolUseId ?? tool.name" class="task-tool-row">
          <span class="task-dot running" />
          <span class="task-tool-name">
            {{ tool.name }}
            <small v-if="tool.detail">{{ tool.detail }}</small>
          </span>
          <span class="task-tool-time">{{ toolDuration(tool) }}</span>
        </div>
        <p v-if="statusDetail" class="task-summary">{{ statusDetail }}</p>
        <button class="mini-action danger" :disabled="stopping" @click="emit('stop-turn')">
          {{ stopping ? t('停止中…') : t('停止当前回合') }}
        </button>
      </section>

      <article v-for="task in visible" :key="task.id" class="task-card" :class="task.status">
        <div class="task-card-head">
          <span class="task-dot" :class="task.status" />
          <div class="task-card-title">
            <strong>{{ task.description }}</strong>
            <span v-if="task.subagentType" class="task-agent">{{ task.subagentType }}</span>
          </div>
          <span class="task-status">{{ t(labels[task.status] ?? task.status) }}</span>
        </div>
        <div class="task-card-meta">
          <span>{{ duration(task) }}</span>
          <span v-if="task.lastToolName" class="task-tool">{{ task.lastToolName }}</span>
          <span v-if="task.usage?.totalTokens">{{ t('{n} token', { n: formatTokens(task.usage.totalTokens) }) }}</span>
          <span v-if="task.usage?.toolUses">{{ task.usage.toolUses }} {{ t('次工具') }}</span>
        </div>
        <p v-if="task.summary" class="task-summary">{{ task.summary }}</p>
        <p v-if="task.error" class="task-error">{{ task.error }}</p>
        <div
          v-if="task.status === 'running' || task.status === 'pending'"
          class="task-card-actions"
        >
          <button
            class="mini-action danger"
            :disabled="busyTask === task.id"
            @click="emit('stop', task.id)"
          >
            {{ busyTask === task.id ? t('停止中…') : t('停止任务') }}
          </button>
        </div>
      </article>

      <div v-if="visible.length === 0 && (filter === 'done' || activeToolItems.length === 0)" class="task-empty">
        <Icon name="activity" :size="22" />
        <p>{{ filter === 'active' ? t('当前没有运行中的任务') : t('还没有已完成的任务') }}</p>
      </div>
    </div>

    <div class="task-foot">
      <span v-if="notificationsEnabled" class="task-notify on">
        <Icon name="check" :size="13" />
        {{ t('完成通知已开启') }}
      </span>
      <button v-else class="mini-action" @click="emit('enable-notifications')">
        <Icon name="bell" :size="13" />
        {{ t('开启完成通知') }}
      </button>
    </div>
  </aside>
</template>
