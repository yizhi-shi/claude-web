<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, api } from '../api';
import { locale, t, toggleLocale, translateServerMessage } from '../i18n';
import {
  appConfig,
  authState,
  loadConfig,
  refreshSessions,
  refreshUpdateStatus,
  sessions,
  theme,
  toast,
  toggleTheme,
  updateStatus,
} from '../store';
import type { SessionSummary } from '../types';
import { formatRelative, prettyPath, statusLabel, statusTone } from '../utils';
import Icon from './Icon.vue';
import RestartButton from './RestartButton.vue';

defineProps<{ flush?: boolean }>();

const route = useRoute();
const router = useRouter();
const mobileOpen = ref(false);
const loggingOut = ref(false);
let pollTimer: number | undefined;

const activeId = computed(() => (route.params.id as string | undefined) ?? '');
const visibleSessions = computed(() => sessions.value.slice(0, 60));
const version = computed(() => appConfig.value?.versions.claudeWeb ?? '—');
const managing = ref(false);
const selected = ref(new Set<string>());
const renamingId = ref<string | null>(null);
const renameTitle = ref('');
const deleting = ref(false);
const selectedCount = computed(() => selected.value.size);
const allVisibleSelected = computed(
  () =>
    visibleSessions.value.length > 0 &&
    visibleSessions.value.every((item) => selected.value.has(item.id)),
);

function toggleManage(): void {
  managing.value = !managing.value;
  selected.value = new Set();
  renamingId.value = null;
}

function toggleSelected(id: string): void {
  const next = new Set(selected.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selected.value = next;
}

function toggleSelectAll(): void {
  selected.value = allVisibleSelected.value
    ? new Set()
    : new Set(visibleSessions.value.map((item) => item.id));
}

function onRowClick(item: SessionSummary): void {
  if (managing.value) {
    toggleSelected(item.id);
    return;
  }
  void router.push(`/s/${item.id}`);
}

function beginRename(item: SessionSummary): void {
  if (deleting.value) return;
  managing.value = false;
  selected.value = new Set();
  renamingId.value = item.id;
  renameTitle.value = item.title === '新会话' ? t('新会话') : item.title;
  void nextTick(() => {
    const input = document.querySelector<HTMLInputElement>('.session-rename-input');
    input?.focus();
    input?.select();
  });
}

function cancelRename(): void {
  renamingId.value = null;
  renameTitle.value = '';
}

async function commitRename(item: SessionSummary): Promise<void> {
  if (renamingId.value !== item.id) return;
  const title = renameTitle.value.trim();
  if (!title) {
    toast(t('会话标题不能为空'), 'error');
    return;
  }
  if (title === item.title) {
    cancelRename();
    return;
  }
  try {
    await api.renameSession(item.id, title);
    cancelRename();
    toast(t('已重命名'));
    await refreshSessions();
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('重命名失败'), 'error');
  }
}

async function removeSessions(ids: string[]): Promise<void> {
  if (deleting.value || ids.length === 0) return;
  deleting.value = true;
  try {
    const result = await api.deleteSessions(ids);
    if (result.deleted.length > 0) {
      toast(t('已删除 {n} 个会话', { n: result.deleted.length }));
    }
    if (result.missing.length > 0) {
      toast(t('{n} 个会话未能删除', { n: result.missing.length }), 'error');
    }
    const activeDeleted = ids.includes(activeId.value);
    selected.value = new Set();
    managing.value = false;
    cancelRename();
    await refreshSessions();
    if (activeDeleted) await router.push('/');
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('删除失败'), 'error');
  } finally {
    deleting.value = false;
  }
}

async function deleteOne(item: SessionSummary): Promise<void> {
  if (deleting.value) return;
  const title = item.title === '新会话' ? t('新会话') : item.title;
  if (
    !window.confirm(
      t('删除会话「{title}」？Web 聊天记录和附件会被移除；Claude 原始会话文件保留。', {
        title,
      }),
    )
  ) {
    return;
  }
  await removeSessions([item.id]);
}

async function deleteSelected(): Promise<void> {
  if (deleting.value || selected.value.size === 0) return;
  if (
    !window.confirm(
      t(
        '删除 {n} 个会话？正在运行的会话会先停止；Web 聊天记录和附件会被移除；Claude 原始会话文件保留。',
        { n: selected.value.size },
      ),
    )
  ) {
    return;
  }
  await removeSessions([...selected.value]);
}

function goUpdates(): void {
  mobileOpen.value = false;
  void router.push({ path: '/settings', hash: '#update' });
}

function isActive(id: string): boolean {
  return activeId.value === id;
}

async function logout(): Promise<void> {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await api.logout();
  } catch {
    // local state still wins
  }
  authState.user = null;
  authState.checked = true;
  mobileOpen.value = false;
  await router.replace('/login');
  loggingOut.value = false;
}

function tick(): void {
  if (document.visibilityState === 'visible') void refreshSessions();
}

function goNewSession(): void {
  mobileOpen.value = false;
  void router.push({ path: '/', query: { new: '1' } });
}

watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false;
    void refreshSessions();
  },
);

onMounted(() => {
  void refreshSessions();
  void loadConfig();
  void refreshUpdateStatus();
  pollTimer = window.setInterval(tick, 20_000);
  document.addEventListener('visibilitychange', tick);
});

onUnmounted(() => {
  if (pollTimer) window.clearInterval(pollTimer);
  document.removeEventListener('visibilitychange', tick);
});
</script>

<template>
  <div class="shell" :class="{ flush }">
    <div v-if="mobileOpen" class="sidebar-backdrop" @click="mobileOpen = false" />
    <aside class="sidebar" :class="{ open: mobileOpen }">
      <div class="brand">
        <span class="brand-mark"><Icon name="brand" :size="30" /></span>
        <span class="brand-text">Claude Code <em>Web</em></span>
        <button class="icon-btn sidebar-close" :title="t('关闭菜单')" @click="mobileOpen = false">
          <Icon name="x" :size="18" />
        </button>
      </div>

      <button class="new-chat" @click="goNewSession">
        <Icon name="plus" :size="17" />
        {{ t('新建会话') }}
      </button>

      <div class="side-section">
        <div class="side-heading">
          <span>{{ t('最近会话') }}</span>
          <div class="side-heading-actions">
            <button
              class="icon-btn tiny"
              :class="{ active: managing }"
              :title="managing ? t('完成') : t('管理会话')"
              @click="toggleManage"
            >
              <Icon :name="managing ? 'check' : 'list'" :size="14" />
            </button>
            <button class="icon-btn tiny" :title="t('刷新')" @click="refreshSessions()">
              <Icon name="refresh" :size="14" />
            </button>
          </div>
        </div>

        <div v-if="managing" class="session-batch">
          <button type="button" class="session-batch-all" @click="toggleSelectAll">
            <span class="session-check" :class="{ on: allVisibleSelected }">
              <Icon v-if="allVisibleSelected" name="check" :size="12" />
            </span>
            {{ allVisibleSelected ? t('取消全选') : t('全选') }}
          </button>
          <span class="session-batch-count">{{ t('已选 {n} 个', { n: selectedCount }) }}</span>
          <button
            type="button"
            class="mini-action danger"
            :disabled="selectedCount === 0 || deleting"
            @click="deleteSelected"
          >
            {{ deleting ? t('删除中…') : t('删除') }}
          </button>
        </div>

        <nav class="session-nav">
          <div
            v-for="item in visibleSessions"
            :key="item.id"
            class="session-row-wrap"
            :class="{ selected: selected.has(item.id) }"
          >
            <button
              v-if="managing"
              type="button"
              class="session-check session-check-btn"
              :class="{ on: selected.has(item.id) }"
              role="checkbox"
              :aria-checked="selected.has(item.id)"
              @click.stop="toggleSelected(item.id)"
            >
              <Icon v-if="selected.has(item.id)" name="check" :size="12" />
            </button>
            <div v-if="renamingId === item.id" class="session-item editing">
              <span class="status-dot" :class="statusTone(item.status)" />
              <span class="session-lines">
                <input
                  v-model="renameTitle"
                  class="session-rename-input"
                  maxlength="120"
                  spellcheck="false"
                  @keydown.enter.prevent="commitRename(item)"
                  @keydown.esc.prevent="cancelRename"
                  @blur="commitRename(item)"
                  @click.stop
                />
                <span class="session-sub">{{ prettyPath(item.cwd) }}</span>
              </span>
            </div>
            <a
              v-else
              :href="`/s/${item.id}`"
              class="session-item"
              :class="{ active: isActive(item.id) }"
              @click.prevent="onRowClick(item)"
            >
              <span class="status-dot" :class="statusTone(item.status)" />
              <span class="session-lines">
                <span class="session-title">{{ item.title === '新会话' ? t('新会话') : item.title }}</span>
                <span class="session-sub">{{ prettyPath(item.cwd) }}</span>
              </span>
              <span class="session-time">{{ formatRelative(item.updatedAt) }}</span>
            </a>
            <div v-if="!managing && renamingId !== item.id" class="session-row-actions">
              <button
                type="button"
                class="icon-btn tiny"
                :title="t('重命名')"
                :disabled="deleting"
                @click.stop.prevent="beginRename(item)"
              >
                <Icon name="edit" :size="13" />
              </button>
              <button
                type="button"
                class="icon-btn tiny danger-text"
                :title="t('删除')"
                :disabled="deleting"
                @click.stop.prevent="deleteOne(item)"
              >
                <Icon name="trash" :size="13" />
              </button>
            </div>
          </div>
          <div v-if="visibleSessions.length === 0" class="side-empty">
            {{ t('还没有会话。点上方「新建会话」开始。') }}
          </div>
        </nav>
      </div>

      <div class="side-footer">
        <div class="side-footer-row">
          <router-link to="/settings" class="side-action">
            <Icon name="settings" :size="16" />
            {{ t('设置') }}
          </router-link>
          <button class="icon-btn" :title="theme === 'dark' ? t('浅色模式') : t('深色模式')" @click="toggleTheme">
            <Icon :name="theme === 'dark' ? 'sun' : 'moon'" :size="16" />
          </button>
          <button class="icon-btn" :title="locale === 'zh' ? 'English' : '中文'" @click="toggleLocale">
            <Icon name="globe" :size="16" />
          </button>
          <button class="icon-btn" :title="t('退出登录')" :disabled="loggingOut" @click="logout">
            <Icon name="logout" :size="16" />
          </button>
        </div>
        <div class="side-version">
          <button
            class="version-link"
            type="button"
            :title="
              updateStatus?.updateAvailable
                ? t('发现新版本 v{version}', { version: updateStatus.latestVersion ?? '' })
                : t('检查系统更新')
            "
            @click="goUpdates"
          >
            v{{ version }}
            <span v-if="updateStatus?.updateAvailable" class="update-dot" aria-hidden="true" />
          </button>
          <span>{{ authState.user?.username }}</span>
        </div>
      </div>
    </aside>

    <div class="shell-body">
      <header class="mobile-bar">
        <button class="icon-btn" :title="t('菜单')" @click="mobileOpen = true">
          <Icon name="menu" :size="20" />
        </button>
        <span class="mobile-title">
          <Icon name="brand" :size="22" />
          Claude Code Web
        </span>
        <RestartButton />
        <button class="icon-btn" :title="t('新建会话')" @click="goNewSession">
          <Icon name="plus" :size="20" />
        </button>
      </header>
      <main class="shell-main">
        <slot />
      </main>
    </div>
  </div>
</template>
