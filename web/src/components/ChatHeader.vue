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
}>();

const emit = defineEmits<{
  back: [];
  'toggle-side': [];
  'toggle-settings': [];
}>();
</script>

<template>
  <header class="chat-head">
    <div class="chat-head-left">
      <button class="icon-btn back-mobile" :title="t('返回')" @click="emit('back')">
        <Icon name="arrowLeft" :size="19" />
      </button>
      <div class="chat-title-wrap">
        <div class="chat-title-line">
          <h1>{{ title }}</h1>
          <span class="status-pill" :class="statusTone(status)">
            <span class="status-dot" :class="statusTone(status)" />
            {{ statusLabel(status) }}
          </span>
          <span v-if="elapsedText" class="elapsed-chip">{{ elapsedText }}</span>
        </div>
        <div class="chat-path">
          <Icon name="folder" :size="13" />
          <span>{{ prettyPath(state?.cwd ?? '') }}</span>
          <span v-if="state?.costUsd" class="dot-sep">·</span>
          <span v-if="state?.costUsd" class="cost-chip">{{ formatCost(state.costUsd) }}</span>
        </div>
      </div>
    </div>

    <div class="chat-head-right">
      <div v-if="contextPercent > 0" class="context-meter" :title="contextTitle">
        <span class="context-bar"><span :style="{ width: `${Math.min(100, contextPercent)}%` }" /></span>
        <span>{{ contextPercent }}%</span>
      </div>
      <span class="meta-chip" :title="modelTitle">{{ modelLabel }}</span>
      <span
        class="meta-chip mode"
        :class="{ danger: state?.permissionMode === 'bypassPermissions' }"
      >{{ modeLabel }}</span>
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
      <RestartButton />
    </div>
  </header>
</template>
