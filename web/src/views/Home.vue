<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import AppShell from '../components/AppShell.vue';
import Icon from '../components/Icon.vue';
import NewSessionPanel from '../components/NewSessionPanel.vue';
import RestartButton from '../components/RestartButton.vue';
import { t } from '../i18n';
import { refreshSessions, sessions } from '../store';
import type { ProjectSummary } from '../types';
import {
  formatCost,
  formatRelative,
  prettyPath,
  statusLabel,
  statusTone,
} from '../utils';

const router = useRouter();
const route = useRoute();
const search = ref('');
const projects = ref<ProjectSummary[]>([]);

const runningCount = computed(
  () =>
    sessions.value.filter(
      (item) => item.status === 'running' || item.status === 'waiting_permission',
    ).length,
);
const projectCount = computed(() => projects.value.length);
const pendingSessions = computed(() =>
  sessions.value.filter(
    (item) => item.status === 'waiting_permission' || item.status === 'error',
  ),
);
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase();
  if (!query) return sessions.value;
  return sessions.value.filter(
    (item) =>
      item.title.toLowerCase().includes(query) ||
      item.cwd.toLowerCase().includes(query),
  );
});

onMounted(async () => {
  await refreshSessions();
  try {
    projects.value = (await api.projects()).projects;
  } catch {
    projects.value = [];
  }
});

function openSession(id: string): void {
  void router.push(`/s/${id}`);
}

watch(
  () => route.query.new,
  (value) => {
    if (!value) return;
    void nextTick(() => {
      document.getElementById('new-session')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  },
  { immediate: true },
);
</script>

<template>
  <AppShell>
    <div class="page home-page">
      <header class="page-head">
        <div>
          <h1>{{ t('会话空间') }}</h1>
          <p class="page-sub">
            {{ t('在浏览器里继续本机的 Claude Code。会话运行在服务端，刷新不会中断任务。') }}
          </p>
        </div>
        <div class="head-meta">
          <RestartButton />
        </div>
      </header>

      <div class="home-status">
        <span class="status-stat" :class="{ live: runningCount > 0 }">
          <Icon name="activity" :size="14" />
          <strong>{{ runningCount }}</strong> {{ t('正在执行') }}
        </span>
        <span class="status-stat">
          <Icon name="list" :size="14" />
          <strong>{{ sessions.length }}</strong> {{ t('会话') }}
        </span>
        <span class="status-stat">
          <Icon name="folder" :size="14" />
          <strong>{{ projectCount }}</strong> {{ t('项目') }}
        </span>
        <span v-if="pendingSessions.length" class="status-stat warn">
          <Icon name="alert" :size="14" />
          <strong>{{ pendingSessions.length }}</strong> {{ t('待处理') }}
        </span>
      </div>

      <section v-if="pendingSessions.length" class="attention-panel" aria-live="polite">
        <div class="attention-copy">
          <span class="attention-icon"><Icon name="alert" :size="16" /></span>
          <div>
            <strong>{{ t('有 {n} 个会话需要你处理', { n: pendingSessions.length }) }}</strong>
            <p>{{ t('等待审批、回答，或需要查看错误后继续。') }}</p>
          </div>
        </div>
        <div class="attention-actions">
          <button
            v-for="item in pendingSessions.slice(0, 3)"
            :key="item.id"
            class="attention-session"
            :title="item.title"
            @click="openSession(item.id)"
          >
            <span class="status-dot" :class="statusTone(item.status)" />
            {{ item.title === '新会话' ? t('新会话') : item.title }}
          </button>
        </div>
      </section>

      <div class="home-grid">
        <section class="panel sessions-panel">
          <div class="panel-heading">
            <div>
              <h2>{{ t('最近的会话') }}</h2>
            </div>
            <div class="search-box">
              <Icon name="search" :size="15" />
              <input v-model="search" :placeholder="t('搜索标题或目录…')" spellcheck="false" />
            </div>
          </div>

          <div class="session-list">
            <button
              v-for="item in filtered"
              :key="item.id"
              class="session-row"
              @click="openSession(item.id)"
            >
              <span class="status-dot" :class="statusTone(item.status)" />
              <span class="session-main">
                <span class="session-title-row">
                  <span class="session-name">{{ item.title === '新会话' ? t('新会话') : item.title }}</span>
                  <span
                    v-if="item.status === 'running' || item.status === 'waiting_permission'"
                    class="live-badge"
                  >{{ t('运行中') }}</span>
                  <span v-else-if="item.source === 'claude'" class="source-badge">{{ t('终端') }}</span>
                </span>
                <span class="session-meta">
                  <span>{{ prettyPath(item.cwd) }}</span>
                  <span class="dot-sep">·</span>
                  <span>{{ formatRelative(item.updatedAt) }}</span>
                  <span v-if="formatCost(item.costUsd)" class="dot-sep">·</span>
                  <span v-if="formatCost(item.costUsd)">{{ formatCost(item.costUsd) }}</span>
                </span>
              </span>
              <span class="session-status">{{ statusLabel(item.status) }}</span>
              <Icon name="chevronRight" :size="16" class="row-arrow" />
            </button>

            <div v-if="filtered.length === 0" class="empty-state">
              <span class="empty-mark"><Icon name="terminal" :size="26" /></span>
              <h3>{{ search ? t('没有匹配的会话') : t('还没有会话') }}</h3>
              <p>{{ search ? t('换个关键词试试。') : t('在右侧选择项目目录，开始第一个会话。') }}</p>
            </div>
          </div>
        </section>

        <NewSessionPanel class="home-new" />
      </div>
    </div>
  </AppShell>
</template>
