<script setup lang="ts">
import { ref } from 'vue';
import { ApiError, api } from '../api';
import { t, translateServerMessage } from '../i18n';
import { toast } from '../store';
import Icon from './Icon.vue';

interface HealthPayload {
  ok?: boolean;
  startedAt?: string;
}

const restarting = ref(false);

async function fetchHealth(timeoutMs = 1500): Promise<HealthPayload | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch('/api/health', {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as HealthPayload;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Wait until the service comes back. `startedAt` distinguishes the new process
 * from the old one during the restart delay; `sawDown` covers older servers
 * that do not report it yet.
 */
async function waitForRestart(previous: string | undefined, timeoutMs = 90_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let sawDown = false;
  while (Date.now() < deadline) {
    await sleep(800);
    const current = await fetchHealth();
    if (!current) {
      sawDown = true;
      continue;
    }
    if (!current.ok) continue;
    if (current.startedAt && previous && current.startedAt !== previous) return true;
    if (sawDown) return true;
  }
  return false;
}

async function restart(): Promise<void> {
  if (restarting.value) return;
  if (
    !window.confirm(
      t('重启 Claude Code Web 服务？正在运行的会话会被中断，服务恢复后页面会自动刷新。'),
    )
  ) {
    return;
  }
  restarting.value = true;
  const before = await fetchHealth();
  try {
    await api.restartService();
    toast(t('服务正在重启，请稍候…'), 'info', 6000);
    const ok = await waitForRestart(before?.startedAt);
    if (ok) {
      window.location.reload();
      return;
    }
    toast(t('服务重启超时，请稍后手动刷新页面'), 'error', 8000);
  } catch (error) {
    const fallback = t('重启失败');
    const message =
      error instanceof ApiError
        ? translateServerMessage(error.message) || fallback
        : fallback;
    toast(message, 'error', 6000);
  } finally {
    restarting.value = false;
  }
}
</script>

<template>
  <button
    class="icon-btn"
    :class="{ 'restart-spinning': restarting }"
    :title="restarting ? t('正在重启…') : t('重启服务')"
    :disabled="restarting"
    @click.stop="restart"
  >
    <Icon name="refresh" :size="18" />
  </button>
</template>

<style scoped>
.restart-spinning :deep(svg) {
  animation: restart-spin 1s linear infinite;
}

@keyframes restart-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
