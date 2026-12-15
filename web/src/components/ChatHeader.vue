<script setup lang="ts">
import { t } from '../i18n';
import type { SessionRuntimeState } from '../types';
import { formatCost, prettyPath, statusLabel, statusTone } from '../utils';
import Icon from './Icon.vue';
import RestartButton from './RestartButton.vue';

defineProps<{
  title: string;
  status: string;
  state: SessionRuntimeState | null;
  modeLabel: string;
  modelLabel: string;
  modelTitle: string;
  contextPercent: number;
  contextTitle: string;
  sideOpen: boolean;
  elapsedText: string;
  taskCount?: number;
}>();

const emit = defineEmits<{
  back: [];
  'toggle-side': [];
  'toggle-settings': [];
  'toggle-tasks': [];
}>();
</script>

<template>
  <header class="chat-head">
    <div class="chat-head-top">
      <div class="chat-head-left">
        <button class="icon-btn back-mobile" :title="t('返回')" @click="emit('back')">
          <Icon name="arrowLeft" :size="19" />
        </button>
        <div class="chat-title-line">
          <h1>{{ title }}</h1>
          <span class="status-pill" :class="statusTone(status)">
            <span class="status-dot" :class="statusTone(status)" />
            {{ statusLabel(status) }}
          </span>
          <span v-if="elapsedText" class="elapsed-chip">{{ elapsedText }}</span>
        </div>
      </div>

      <div class="chat-head-actions">
        <button
          class="meta-chip task-entry"
          :class="{ active: (taskCount ?? 0) > 0 }"
          :title="t('后台任务')"
          @click="emit('toggle-tasks')"
        >
          <Icon name="activity" :size="13" />
          <span>{{ t('任务') }}</span>
          <span v-if="(taskCount ?? 0) > 0" class="task-entry-count">{{ taskCount }}</span>
        </button>
        <button
          class="meta-chip side-entry"
          :class="{ active: sideOpen }"
          :title="t('旁问：基于当前上下文回答，不打断当前任务')"
          @click="emit('toggle-side')"
        >
          <Icon name="spark" :size="13" />
          <span>{{ t('旁问') }}</span>
        </button>
        <button class="icon-btn" :title="t('会话设置')" @click="emit('toggle-settings')">
          <Icon name="settings" :size="18" />
        </button>
        <RestartButton class="chat-restart" />
      </div>
    </div>

    <div class="chat-head-bottom">
      <div class="chat-path">
        <Icon name="folder" :size="13" />
        <span>{{ prettyPath(state?.cwd ?? '') }}</span>
        <span v-if="state?.costUsd" class="dot-sep">·</span>
        <span v-if="state?.costUsd" class="cost-chip">{{ formatCost(state.costUsd) }}</span>
      </div>
      <div class="chat-head-meta">
        <div v-if="contextPercent > 0" class="context-meter" :title="contextTitle">
          <span class="context-bar"><span :style="{ width: `${Math.min(100, contextPercent)}%` }" /></span>
          <span>{{ t('上下文 {n}%', { n: contextPercent }) }}</span>
        </div>
        <span class="meta-chip model-chip" :title="modelTitle">{{ modelLabel }}</span>
        <span
          class="meta-chip mode"
          :class="{ danger: state?.permissionMode === 'bypassPermissions' }"
        >{{ modeLabel }}</span>
      </div>
    </div>
  </header>
</template>
