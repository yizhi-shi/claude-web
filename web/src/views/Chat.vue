<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, api, websocketUrl } from '../api';
import AppShell from '../components/AppShell.vue';
import ChatHeader from '../components/ChatHeader.vue';
import ChatSettingsPopover from '../components/ChatSettingsPopover.vue';
import Icon from '../components/Icon.vue';
import MessageItem from '../components/MessageItem.vue';
import PermissionPanel from '../components/PermissionPanel.vue';
import PlanPanel from '../components/PlanPanel.vue';
import QuestionPanel from '../components/QuestionPanel.vue';
import TaskDrawer from '../components/TaskDrawer.vue';
import VoiceControl from '../components/VoiceControl.vue';
import { ChatAccumulator } from '../chatModel';
import { t, translateServerMessage } from '../i18n';
import { appConfig, loadConfig, refreshSessions, toast } from '../store';
import type {
  AttachmentRef,
  EffortLevel,
  ExtensionsView,
  McpServerView,
  PendingPermissionView,
  PendingPlanView,
  PendingQuestionView,
  PermissionMode,
  SessionRuntimeState,
  SettingsTab,
  StoredEvent,
} from '../types';
import {
  basename,
  effortLabel,
  formatCost,
  formatDuration,
  formatTokens,
  prettyPath,
  renderMarkdown,
  resolveModelName,
} from '../utils';

const route = useRoute();
const router = useRouter();

const sessionId = computed(() => String(route.params.id ?? ''));
const events = ref<StoredEvent[]>([]);
const state = ref<SessionRuntimeState | null>(null);
const lastSeq = ref(0);
const firstSeq = ref(0);
const hasMoreEarlier = ref(false);
const loadingEarlier = ref(false);
const loading = ref(true);
const error = ref('');
const connected = ref(false);
const reconnecting = ref(false);
const sending = ref(false);
const permissionBusy = ref(false);
const pending = ref<PendingPermissionView | null>(null);
const resolvedRequests = new Set<string>();
const pendingQuestion = ref<PendingQuestionView | null>(null);
const pendingPlan = ref<PendingPlanView | null>(null);
const questionBusy = ref(false);
const planBusy = ref(false);
const forking = ref(false);
const rewindBusy = ref(false);
const resolvedQuestions = new Set<string>();
const resolvedPlans = new Set<string>();
const draft = ref('');
const DRAFT_PREFIX = 'cw.draft.';
let draftSaveTimer: number | undefined;
const voiceControlRef = ref<{ cancel: () => void } | null>(null);
const messagesEl = ref<HTMLDivElement | null>(null);
const threadEl = ref<HTMLDivElement | null>(null);
let threadObserver: ResizeObserver | null = null;
const textareaRef = ref<HTMLTextAreaElement | null>(null);
const stickToBottom = ref(true);
const now = ref(Date.now());
const settingsOpen = ref(false);
const modeBusy = ref(false);
const modelBusy = ref(false);
const settingsTab = ref<SettingsTab>('model');
const contextRefreshing = ref(false);
const tasksOpen = ref(false);
const taskBusy = ref('');
const notificationsEnabled = ref(
  typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted',
);
const findOpen = ref(false);
const findQuery = ref('');
const findMatches = ref<HTMLElement[]>([]);
const findIndex = ref(0);
const findInputRef = ref<HTMLInputElement | null>(null);
const helpOpen = ref(false);
const extensionsView = ref<ExtensionsView | null>(null);
const extensionsLoading = ref(false);
const extensionsError = ref('');
const mcpBusy = ref('');
const stopping = ref(false);
const stopSlow = ref(false);
let stopSlowTimer: number | undefined;

interface DraftAttachment extends AttachmentRef {
  uploading?: boolean;
  previewUrl?: string;
}

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

const attachments = ref<DraftAttachment[]>([]);
const uploadingCount = ref(0);
const fileInputRef = ref<HTMLInputElement | null>(null);
const dragActive = ref(false);
let dragDepth = 0;

interface SideExchange {
  requestId: string;
  question: string;
  answer: string;
  thinking: string;
  status: 'running' | 'done' | 'error' | 'canceled';
  error?: string;
  costUsd?: number;
  durationMs?: number;
}

const sideOpen = ref(false);
const sideDraft = ref('');
const sideBusy = ref(false);
const sideExchanges = ref<SideExchange[]>([]);
const sideListRef = ref<HTMLDivElement | null>(null);
const sideInputRef = ref<HTMLTextAreaElement | null>(null);
const sidePanelRef = ref<HTMLElement | null>(null);
const sideHeight = ref<number | null>(null);
const sideWidth = ref<number | null>(null);
const sideResizing = ref(false);
const SIDE_HEIGHT_KEY = 'cw.side.height';
const SIDE_WIDTH_KEY = 'cw.side.width';
const SIDE_HEIGHT_MIN = 220;
const SIDE_WIDTH_MIN = 300;
let sideDrag: {
  mode: 'height' | 'width';
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  handle: HTMLElement;
  pointerId: number;
} | null = null;

function sideHeightMax(): number {
  if (typeof window === 'undefined') return 720;
  return Math.max(SIDE_HEIGHT_MIN, Math.min(Math.round(window.innerHeight * 0.82), window.innerHeight - 160));
}

function clampSideHeight(value: number): number {
  return Math.min(sideHeightMax(), Math.max(SIDE_HEIGHT_MIN, Math.round(value)));
}

function readSideHeight(): number | null {
  try {
    const raw = Number(window.localStorage.getItem(SIDE_HEIGHT_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampSideHeight(raw) : null;
  } catch {
    return null;
  }
}

function persistSideHeight(): void {
  try {
    if (sideHeight.value === null) window.localStorage.removeItem(SIDE_HEIGHT_KEY);
    else window.localStorage.setItem(SIDE_HEIGHT_KEY, String(Math.round(sideHeight.value)));
  } catch {
    // localStorage can be unavailable in private mode
  }
}

function sideWidthMax(): number {
  if (typeof window === 'undefined') return 960;
  const available = window.innerWidth - 32;
  return Math.max(SIDE_WIDTH_MIN, Math.min(Math.round(window.innerWidth * 0.72), 960, available));
}

function clampSideWidth(value: number): number {
  return Math.min(sideWidthMax(), Math.max(SIDE_WIDTH_MIN, Math.round(value)));
}

function readSideWidth(): number | null {
  try {
    const raw = Number(window.localStorage.getItem(SIDE_WIDTH_KEY));
    return Number.isFinite(raw) && raw > 0 ? clampSideWidth(raw) : null;
  } catch {
    return null;
  }
}

function persistSideWidth(): void {
  try {
    if (sideWidth.value === null) window.localStorage.removeItem(SIDE_WIDTH_KEY);
    else window.localStorage.setItem(SIDE_WIDTH_KEY, String(Math.round(sideWidth.value)));
  } catch {
    // localStorage can be unavailable in private mode
  }
}

function persistSideSize(): void {
  persistSideHeight();
  persistSideWidth();
}

function onSideResizeMove(event: PointerEvent): void {
  if (!sideDrag) return;
  if (sideDrag.mode === 'height') {
    sideHeight.value = clampSideHeight(
      sideDrag.startHeight + sideDrag.startY - event.clientY,
    );
    return;
  }
  sideWidth.value = clampSideWidth(
    sideDrag.startWidth + sideDrag.startX - event.clientX,
  );
}

function finishSideResize(): void {
  if (!sideDrag) return;
  const { handle, pointerId } = sideDrag;
  try {
    if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
  } catch {
    // pointer capture may already be gone
  }
  sideDrag = null;
  sideResizing.value = false;
  document.body.style.userSelect = '';
  document.body.style.cursor = '';
  window.removeEventListener('pointermove', onSideResizeMove);
  window.removeEventListener('pointerup', finishSideResize);
  window.removeEventListener('pointercancel', finishSideResize);
  persistSideSize();
}

function startSideResize(event: PointerEvent, mode: 'height' | 'width'): void {
  if (event.button !== 0 || !sidePanelRef.value) return;
  const panel = sidePanelRef.value;
  const handle = event.currentTarget as HTMLElement;
  const rect = panel.getBoundingClientRect();
  event.preventDefault();
  sideDrag = {
    mode,
    startX: event.clientX,
    startY: event.clientY,
    startWidth: rect.width,
    startHeight: rect.height,
    handle,
    pointerId: event.pointerId,
  };
  sideResizing.value = true;
  if (mode === 'height') sideHeight.value = clampSideHeight(sideDrag.startHeight);
  else sideWidth.value = clampSideWidth(sideDrag.startWidth);
  try {
    handle.setPointerCapture?.(event.pointerId);
  } catch {
    // ignore
  }
  document.body.style.userSelect = 'none';
  document.body.style.cursor = mode === 'width' ? 'ew-resize' : 'ns-resize';
  window.addEventListener('pointermove', onSideResizeMove);
  window.addEventListener('pointerup', finishSideResize);
  window.addEventListener('pointercancel', finishSideResize);
}

function onSideResizeKey(event: KeyboardEvent): void {
  const step = event.shiftKey ? 48 : 24;
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    sideHeight.value = clampSideHeight((sideHeight.value ?? sidePanelRef.value?.getBoundingClientRect().height ?? 320) + step);
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    sideHeight.value = clampSideHeight((sideHeight.value ?? sidePanelRef.value?.getBoundingClientRect().height ?? 320) - step);
  } else if (event.key === 'Home') {
    event.preventDefault();
    sideHeight.value = sideHeightMax();
  } else if (event.key === 'End') {
    event.preventDefault();
    sideHeight.value = SIDE_HEIGHT_MIN;
  } else {
    return;
  }
  persistSideHeight();
}

function onSideWidthResizeKey(event: KeyboardEvent): void {
  const step = event.shiftKey ? 64 : 32;
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    sideWidth.value = clampSideWidth((sideWidth.value ?? sidePanelRef.value?.getBoundingClientRect().width ?? 380) + step);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    sideWidth.value = clampSideWidth((sideWidth.value ?? sidePanelRef.value?.getBoundingClientRect().width ?? 380) - step);
  } else if (event.key === 'Home') {
    event.preventDefault();
    sideWidth.value = sideWidthMax();
  } else if (event.key === 'End') {
    event.preventDefault();
    sideWidth.value = SIDE_WIDTH_MIN;
  } else {
    return;
  }
  persistSideWidth();
}

function resetSideHeight(): void {
  sideHeight.value = null;
  persistSideHeight();
}

function resetSideWidth(): void {
  sideWidth.value = null;
  persistSideWidth();
}

const sidePanelStyle = computed(() => {
  const style: Record<string, string> = {};
  if (sideHeight.value !== null) style.height = `${sideHeight.value}px`;
  if (sideWidth.value !== null) style['--side-width'] = `${sideWidth.value}px`;
  return Object.keys(style).length > 0 ? style : undefined;
});

function onSideWindowResize(): void {
  if (sideHeight.value !== null) {
    sideHeight.value = clampSideHeight(sideHeight.value);
  }
  if (sideWidth.value !== null) {
    sideWidth.value = clampSideWidth(sideWidth.value);
  }
}

function clearStopTimers(): void {
  if (stopSlowTimer) {
    window.clearTimeout(stopSlowTimer);
    stopSlowTimer = undefined;
  }
}

function clearStopState(): void {
  clearStopTimers();
  stopping.value = false;
  stopSlow.value = false;
}

function markStopping(): void {
  clearStopTimers();
  stopping.value = true;
  stopSlow.value = false;
  stopSlowTimer = window.setTimeout(() => {
    stopSlow.value = true;
  }, 2_500);
  // The server may keep the turn alive until a long-running tool exits; the
  // run strip exposes a force-stop button after 2.5s.
}

const menuType = ref<'none' | 'slash' | 'file'>('none');
const menuQuery = ref('');
const menuIndex = ref(0);
const tokenStart = ref(0);
const fileSuggestions = ref<string[]>([]);
const menuLoading = ref(false);

interface WebCommandInfo {
  name: string;
  usage: string;
  description: string;
}

/** Commands handled by the Web UI instead of being sent to the CLI. */
const webCommands: WebCommandInfo[] = [
  { name: 'model', usage: '/model [name]', description: '打开模型选择，或直接切换模型' },
  { name: 'context', usage: '/context', description: '打开上下文用量面板' },
  { name: 'usage', usage: '/usage', description: '查看会话用量、费用与上下文' },
  { name: 'status', usage: '/status', description: '查看会话状态与运行信息' },
  { name: 'permissions', usage: '/permissions', description: '切换权限模式' },
  { name: 'config', usage: '/config', description: '打开 Web 会话设置' },
  { name: 'mcp', usage: '/mcp', description: '查看 MCP 服务器状态、重连、启停' },
  { name: 'agents', usage: '/agents', description: '查看当前可用的子代理' },
  { name: 'help', usage: '/help', description: '查看 Web 命令帮助' },
];
const webCommandNames = new Set(webCommands.map((command) => command.name));
const webCommandAliases = new Set(['list-agents']);
const builtinCommands: Array<{ name: string; description: string }> = [
  { name: 'btw', description: '旁问：基于当前上下文提问，不打断主对话' },
  { name: 'clear', description: '清空当前上下文，开始新对话' },
  { name: 'compact', description: '压缩上下文，保留摘要' },
  { name: 'context', description: '查看上下文用量（Web 面板）' },
  { name: 'usage', description: '查看会话用量与费用（Web 面板）' },
  { name: 'model', description: '切换模型（Web 面板）' },
  { name: 'permissions', description: '切换权限模式（Web 面板）' },
  { name: 'status', description: '查看会话状态（Web 面板）' },
  { name: 'config', description: '打开会话设置（Web 面板）' },
  { name: 'mcp', description: 'MCP 服务器状态与启停（Web 面板）' },
  { name: 'agents', description: '查看可用子代理（Web 面板）' },
  { name: 'list-agents', description: '查看可用子代理（Web 面板）' },
  { name: 'help', description: '查看 Web 命令帮助' },
  { name: 'init', description: '为项目生成 CLAUDE.md' },
  { name: 'review', description: '审查当前改动' },
];

interface MenuItem {
  id: string;
  label: string;
  description: string;
  insert: string;
  kind: 'command' | 'skill' | 'file';
}

const chat = reactive(new ChatAccumulator());
const items = computed(() => chat.visibleItems());
const title = computed(() => state.value?.title || t('新会话'));
const status = computed(() => state.value?.status ?? 'idle');
const modelLabel = computed(() => {
  const models = appConfig.value?.models;
  const raw = state.value?.model?.trim() || models?.configured || models?.resolved;
  return resolveModelName(models, raw) || t('默认模型');
});
const modelTitle = computed(() => {
  const models = appConfig.value?.models;
  const parts: string[] = [];
  if (models?.configured) parts.push(t('设置：{model}', { model: models.configured }));
  if (models?.resolved && models.resolved !== models.configured) {
    parts.push(t('解析：{model}', { model: models.resolved }));
  }
  const sessionModel = state.value?.model?.trim();
  if (sessionModel && models?.resolved && sessionModel !== models.resolved) {
    parts.push(t('当前会话：{model}', { model: sessionModel }));
  }
  return parts.join(' · ');
});
const running = computed(() => status.value === 'running' || status.value === 'waiting_permission');
const modeLabel = computed(() =>
  t(
    appConfig.value?.permissionModes.find((mode) => mode.value === state.value?.permissionMode)
      ?.label ??
      state.value?.permissionMode ??
      '',
  ),
);
const contextPercent = computed(() =>
  Math.round(state.value?.contextUsage?.percentage ?? 0),
);
const contextTitle = computed(() => {
  const usage = state.value?.contextUsage;
  if (!usage) return '';
  return t('上下文 {used} / {max}', { used: formatTokens(usage.totalTokens), max: formatTokens(usage.maxTokens) });
});
const elapsedText = computed(() => {
  const started = state.value?.turnStartedAt;
  if (!started) return '';
  return formatDuration(now.value - started);
});
const activeTasks = computed(
  () => state.value?.tasks.filter((task) => task.status === 'running' || task.status === 'pending') ?? [],
);
const activeToolList = computed(() => state.value?.activeTools ?? []);
const runtimeLabel = computed(() => {
  if (pendingQuestion.value) return t('等待你的回答');
  if (pendingPlan.value) return t('计划待确认');
  if (state.value?.statusDetail) return state.value.statusDetail;
  if (activeToolList.value.length > 0) {
    const names = activeToolList.value.map((tool) => tool.name).slice(0, 3);
    return t('正在执行 {names}', { names: `${names.join(', ')}${activeToolList.value.length > 3 ? '…' : ''}` });
  }
  if (state.value?.currentTool) return t('正在执行 {name}', { name: state.value.currentTool.name });
  if (status.value === 'waiting_permission') return t('等待你的批准');
  return t('Claude 正在处理');
});
const examples = computed(() => [t('总结这个项目的结构'), t('运行测试并修复失败项'), t('解释最近一次 git 提交')]);
function loadDraft(): void {
  try {
    draft.value = window.localStorage.getItem(`${DRAFT_PREFIX}${sessionId.value}`) ?? '';
  } catch {
    draft.value = '';
  }
}

function persistDraft(): void {
  try {
    const key = `${DRAFT_PREFIX}${sessionId.value}`;
    if (draft.value.trim()) window.localStorage.setItem(key, draft.value);
    else window.localStorage.removeItem(key);
  } catch {
    // localStorage can be unavailable in private mode.
  }
}

watch(
  () => sessionId.value,
  () => loadDraft(),
  { immediate: true },
);

watch(draft, () => {
  if (draftSaveTimer) window.clearTimeout(draftSaveTimer);
  if (!draft.value.trim()) {
    persistDraft();
    return;
  }
  draftSaveTimer = window.setTimeout(persistDraft, 300);
});

function clearFindHit(): void {
  for (const node of findMatches.value) node.classList.remove('find-hit');
}

function focusFindMatch(): void {
  clearFindHit();
  const match = findMatches.value[findIndex.value];
  if (!match) return;
  match.classList.add('find-hit');
  match.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function refreshFind(): void {
  clearFindHit();
  findMatches.value = [];
  findIndex.value = 0;
  const query = findQuery.value.trim().toLowerCase();
  if (!query || !threadEl.value) return;
  findMatches.value = [...threadEl.value.querySelectorAll<HTMLElement>('.msg')].filter((node) =>
    (node.textContent ?? '').toLowerCase().includes(query),
  );
  findIndex.value = 0;
  focusFindMatch();
}

function stepFind(direction: 1 | -1): void {
  if (findMatches.value.length === 0) {
    refreshFind();
    if (findMatches.value.length === 0) return;
  }
  findIndex.value =
    (findIndex.value + direction + findMatches.value.length) % findMatches.value.length;
  focusFindMatch();
}

function openFind(): void {
  findOpen.value = true;
  void nextTick(() => {
    findInputRef.value?.focus();
    findInputRef.value?.select();
  });
}

function closeFind(): void {
  clearFindHit();
  findOpen.value = false;
  findQuery.value = '';
  findMatches.value = [];
  void nextTick(() => textareaRef.value?.focus());
}

function jumpPrompt(direction: 1 | -1): void {
  if (!messagesEl.value || !threadEl.value) return;
  const nodes = [...threadEl.value.querySelectorAll<HTMLElement>('.msg-user')];
  if (nodes.length === 0) return;
  const containerTop = messagesEl.value.getBoundingClientRect().top;
  const current = messagesEl.value.scrollTop + 30;
  const offsets = nodes.map(
    (node) => node.getBoundingClientRect().top - containerTop + messagesEl.value!.scrollTop,
  );
  let target = -1;
  if (direction === 1) {
    target = offsets.findIndex((top) => top > current);
    if (target < 0) target = 0;
  } else {
    for (let index = offsets.length - 1; index >= 0; index -= 1) {
      if (offsets[index]! < current - 30) {
        target = index;
        break;
      }
    }
    if (target < 0) target = offsets.length - 1;
  }
  messagesEl.value.scrollTo({ top: Math.max(0, offsets[target]! - 24), behavior: 'smooth' });
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    openFind();
    return;
  }
  if (event.key === 'Escape' && findOpen.value) {
    event.preventDefault();
    closeFind();
  }
}

const hasAttention = computed(
  () => !!(pending.value || pendingQuestion.value || pendingPlan.value),
);

function updateDocumentTitle(): void {
  const label = hasAttention.value
    ? `(!) ${title.value}`
    : status.value === 'running' || status.value === 'waiting_permission'
      ? `● ${title.value}`
      : title.value;
  document.title = `${label} · Claude Code Web`;
}

function notify(titleText: string, body: string): void {
  if (!notificationsEnabled.value || !document.hidden) return;
  try {
    new Notification(titleText, { body, tag: sessionId.value });
  } catch {
    // Notification can fail under stricter browser policies.
  }
}

async function enableNotifications(): Promise<void> {
  if (!('Notification' in window)) {
    toast(t('当前浏览器不支持桌面通知'), 'error');
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    notificationsEnabled.value = permission === 'granted';
    toast(
      permission === 'granted' ? t('桌面通知已开启') : t('未获得通知权限'),
      permission === 'granted' ? 'success' : 'error',
    );
  } catch {
    toast(t('无法开启桌面通知'), 'error');
  }
}

async function stopTask(taskId: string): Promise<void> {
  if (taskBusy.value) return;
  taskBusy.value = taskId;
  try {
    await api.stopTask(sessionId.value, taskId);
    toast(t('已请求停止任务'));
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('停止任务失败'), 'error');
  } finally {
    taskBusy.value = '';
  }
}

watch(
  [title, status, pending, pendingQuestion, pendingPlan],
  () => updateDocumentTitle(),
  { immediate: true },
);

watch(status, (next, previous) => {
  if (next === 'waiting_permission' && previous !== 'waiting_permission') {
    notify(t('{title} 需要你的批准', { title: title.value }), t('打开会话处理审批。'));
  } else if (next === 'idle' && (previous === 'running' || previous === 'waiting_permission')) {
    notify(t('{title} 已完成', { title: title.value }), t('回合已完成。'));
  }
});


watch(status, (value) => {
  if (value !== 'running' && value !== 'waiting_permission') clearStopState();
});

const slashCommands = computed(() => {
  const skills = new Set((state.value?.skills ?? []).map((item) => item.replace(/^\//, '')));
  const builtinMap = new Map(builtinCommands.map((item) => [item.name, item.description]));
  const seen = new Set<string>();
  const out: Array<{ name: string; description: string; kind: 'command' | 'skill' }> = [];

  for (const command of builtinCommands) {
    if (seen.has(command.name)) continue;
    seen.add(command.name);
    out.push({ name: command.name, description: t(command.description), kind: 'command' });
  }

  for (const detail of state.value?.commandDetails ?? []) {
    const name = detail.name.replace(/^\//, '');
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      description:
        (detail.description ?? '').replace(/\s*\((user|project|plugin)\)\s*$/, '') ||
        (builtinMap.get(name) ? t(builtinMap.get(name) as string) : '') ||
        t('命令'),
      kind: skills.has(name) ? 'skill' : 'command',
    });
  }

  const fromState = (state.value?.slashCommands ?? []).map((item) => item.replace(/^\//, ''));
  for (const name of [...fromState, ...skills]) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      description: (builtinMap.get(name) ? t(builtinMap.get(name) as string) : '') || (skills.has(name) ? t('技能') : t('命令')),
      kind: skills.has(name) ? 'skill' : 'command',
    });
  }

  return out;
});

const menuItems = computed<MenuItem[]>(() => {
  if (menuType.value === 'slash') {
    const query = menuQuery.value.toLowerCase();
    return slashCommands.value
      .filter((item) => item.name.toLowerCase().includes(query))
      .slice(0, 14)
      .map((item) => ({
        id: `${item.kind}:${item.name}`,
        label: `/${item.name}`,
        description: item.description,
        insert: `/${item.name} `,
        kind: item.kind,
      }));
  }
  if (menuType.value === 'file') {
    return fileSuggestions.value.map((file) => {
      const index = file.lastIndexOf('/');
      return {
        id: `file:${file}`,
        label: basename(file),
        description: index > 0 ? file.slice(0, index) : '.',
        insert: `@${file} `,
        kind: 'file' as const,
      };
    });
  }
  return [];
});

let ws: WebSocket | null = null;
let reconnectTimer: number | undefined;
let heartbeatTimer: number | undefined;
let reconnectAttempt = 0;
let mounted = true;
let fileTimer: number | undefined;
let fileSeq = 0;
let clockTimer: number | undefined;

function cleanupSocket(): void {
  if (heartbeatTimer) {
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = undefined;
  }
  if (ws) {
    const socket = ws;
    ws = null;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // ignore
    }
  }
}

function startHeartbeat(): void {
  if (heartbeatTimer) window.clearInterval(heartbeatTimer);
  heartbeatTimer = window.setInterval(() => {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ping' }));
    }
  }, 25_000);
}

function scheduleReconnect(): void {
  if (!mounted) return;
  reconnecting.value = true;
  const delay = Math.min(6000, 800 * 1.7 ** reconnectAttempt);
  reconnectAttempt += 1;
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  reconnectTimer = window.setTimeout(() => void connect(), delay);
}

async function connect(): Promise<void> {
  if (!mounted || !sessionId.value) return;
  cleanupSocket();
  const socket = new WebSocket(websocketUrl());
  ws = socket;
  socket.onopen = () => {
    connected.value = true;
    reconnecting.value = false;
    reconnectAttempt = 0;
    startHeartbeat();
    socket.send(
      JSON.stringify({ type: 'attach', sessionId: sessionId.value, lastSeq: lastSeq.value }),
    );
  };
  socket.onmessage = (event) => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(String(event.data)) as Record<string, unknown>;
    } catch {
      return;
    }
    handleSocketMessage(message);
  };
  socket.onclose = () => {
    if (ws !== socket) return;
    connected.value = false;
    markSideDisconnected();
    cleanupSocket();
    scheduleReconnect();
  };
  socket.onerror = () => {
    try {
      socket.close();
    } catch {
      // ignore
    }
  };
}

function handleSocketMessage(message: Record<string, unknown>): void {
  const type = message.type;
  if (type === 'snapshot') {
    if (message.state) state.value = message.state as SessionRuntimeState;
    const incoming = (message.events as StoredEvent[] | undefined) ?? [];
    for (const event of incoming) pushEvent(event);
    derivePending();
    void refreshSessions();
    scrollToBottom();
    return;
  }
  if (type === 'state') {
    if (message.state) state.value = message.state as SessionRuntimeState;
    derivePending();
    return;
  }
  if (type === 'event') {
    if (message.event) pushEvent(message.event as StoredEvent);
    return;
  }
  if (type === 'side.delta') {
    const exchange = sideExchanges.value.find(
      (item) => item.requestId === String(message.requestId ?? ''),
    );
    if (exchange && exchange.status === 'running') {
      const text = String(message.text ?? '');
      if (message.kind === 'thinking') exchange.thinking += text;
      else exchange.answer += text;
      if (sideOpen.value) void nextTick(scrollSideToBottom);
    }
    return;
  }
  if (type === 'side.done') {
    const exchange = sideExchanges.value.find(
      (item) => item.requestId === String(message.requestId ?? ''),
    );
    if (exchange) {
      exchange.status = 'done';
      if (typeof message.answer === 'string' && message.answer) {
        exchange.answer = message.answer;
      }
      if (typeof message.costUsd === 'number') exchange.costUsd = message.costUsd;
      if (typeof message.durationMs === 'number') exchange.durationMs = message.durationMs;
    }
    sideBusy.value = false;
    void nextTick(scrollSideToBottom);
    return;
  }
  if (type === 'side.error') {
    const exchange = sideExchanges.value.find(
      (item) => item.requestId === String(message.requestId ?? ''),
    );
    const text = String(message.message ?? t('旁问失败'));
    if (exchange) {
      exchange.status = text === '旁问已取消' ? 'canceled' : 'error';
      exchange.error = text;
    } else {
      toast(text, 'error');
    }
    sideBusy.value = false;
    return;
  }
  if (type === 'side.started') return;
  if (type === 'error') {
    const text = translateServerMessage(String(message.message ?? t('连接出错')));
    toast(text, 'error');
    if (text.includes('不存在') || /not found/i.test(text)) error.value = text;
    return;
  }
}

function pushEvent(event: StoredEvent): void {
  if (!event || typeof event.seq !== 'number' || event.seq <= lastSeq.value) return;
  events.value.push(event);
  chat.apply(event);
  lastSeq.value = event.seq;
  applySideEffects(event);
  if (stickToBottom.value) scrollToBottom();
}

function applySideEffects(event: StoredEvent): void {
  const current = state.value;
  if (!current) return;
  if (event.type === 'session.init') {
    current.model = event.model ?? current.model;
    current.cwd = event.cwd || current.cwd;
    current.claudeSessionId = event.sessionId;
    current.claudeVersion = event.claudeVersion ?? current.claudeVersion;
    current.permissionMode = (event.permissionMode as PermissionMode) ?? current.permissionMode;
    current.slashCommands = event.slashCommands ?? current.slashCommands;
    current.skills = event.skills ?? current.skills;
    current.tools = event.tools ?? current.tools;
    return;
  }
  if (event.type === 'session.status') {
    current.status = event.status;
    current.statusDetail = event.detail;
    if (event.status === 'idle' || event.status === 'stopped') void refreshSessions();
    return;
  }
  if (event.type === 'session.meta') {
    // `model: undefined` is meaningful: it restores the CLI default.
    current.model = event.model;
    current.permissionMode = event.permissionMode ?? current.permissionMode;
    current.costUsd = event.costUsd ?? current.costUsd;
    return;
  }
  if (event.type === 'permission.request') {
    resolvedRequests.delete(event.requestId);
    pending.value = event as unknown as PendingPermissionView;
    return;
  }
  if (event.type === 'permission.resolved') {
    resolvedRequests.add(event.requestId);
    if (pending.value?.requestId === event.requestId) pending.value = null;
    if (event.decision === 'timeout') toast(t('审批超时，已自动拒绝'), 'error');
    return;
  }
  if (event.type === 'question.request') {
    resolvedQuestions.delete(event.requestId);
    pendingQuestion.value = event as unknown as PendingQuestionView;
    return;
  }
  if (event.type === 'question.resolved') {
    resolvedQuestions.add(event.requestId);
    if (pendingQuestion.value?.requestId === event.requestId) pendingQuestion.value = null;
    if (event.timedOut) toast(t('问答超时，已让 Claude 自行判断'), 'info');
    return;
  }
  if (event.type === 'plan.request') {
    resolvedPlans.delete(event.requestId);
    pendingPlan.value = event as unknown as PendingPlanView;
    return;
  }
  if (event.type === 'plan.resolved') {
    resolvedPlans.add(event.requestId);
    if (pendingPlan.value?.requestId === event.requestId) pendingPlan.value = null;
    if (event.timedOut) toast(t('计划确认超时，已按拒绝处理'), 'info');
    return;
  }
  if (event.type === 'turn.result') {
    current.status = 'idle';
    current.statusDetail = undefined;
    current.turnStartedAt = undefined;
    current.costUsd = event.costUsd ?? current.costUsd;
    void refreshSessions();
    return;
  }
  if (event.type === 'notice' && event.level === 'error') {
    toast(event.text, 'error');
  }
}

function derivePending(): void {
  const map = new Map<string, PendingPermissionView>();
  for (const event of events.value) {
    if (event.type === 'permission.request') {
      if (!resolvedRequests.has(event.requestId)) {
        map.set(event.requestId, event as unknown as PendingPermissionView);
      }
    } else if (event.type === 'permission.resolved') {
      resolvedRequests.add(event.requestId);
      map.delete(event.requestId);
    }
  }
  const fromState = state.value?.pendingPermissions ?? [];
  const candidate = fromState.find((item) => !resolvedRequests.has(item.requestId));
  pending.value = candidate ?? [...map.values()].at(-1) ?? null;

  const questions = new Map<string, PendingQuestionView>();
  const plans = new Map<string, PendingPlanView>();
  for (const event of events.value) {
    if (event.type === 'question.request') {
      if (!resolvedQuestions.has(event.requestId)) {
        questions.set(event.requestId, event as unknown as PendingQuestionView);
      }
    } else if (event.type === 'question.resolved') {
      resolvedQuestions.add(event.requestId);
      questions.delete(event.requestId);
    } else if (event.type === 'plan.request') {
      if (!resolvedPlans.has(event.requestId)) {
        plans.set(event.requestId, event as unknown as PendingPlanView);
      }
    } else if (event.type === 'plan.resolved') {
      resolvedPlans.add(event.requestId);
      plans.delete(event.requestId);
    }
  }
  const stateQuestion = (state.value?.pendingQuestions ?? []).find(
    (item) => !resolvedQuestions.has(item.requestId),
  );
  pendingQuestion.value = stateQuestion ?? [...questions.values()].at(-1) ?? null;
  const statePlan = state.value?.pendingPlan;
  pendingPlan.value =
    statePlan && !resolvedPlans.has(statePlan.requestId)
      ? statePlan
      : [...plans.values()].at(-1) ?? null;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  events.value = [];
  chat.reset();
  state.value = null;
  lastSeq.value = 0;
  firstSeq.value = 0;
  hasMoreEarlier.value = false;
  pending.value = null;
  pendingQuestion.value = null;
  pendingPlan.value = null;
  resolvedRequests.clear();
  resolvedQuestions.clear();
  resolvedPlans.clear();
  extensionsView.value = null;
  extensionsError.value = '';
  stickToBottom.value = true;
  await loadConfig(true);
  try {
    const result = await api.events(sessionId.value, 0, {
      limit: 240,
      tail: true,
      compact: true,
    });
    events.value = result.events;
    for (const event of result.events) chat.apply(event);
    chat.finalize();
    // History omits token deltas. Attach from the last renderable event so the
    // WS replay rebuilds any in-flight partial assistant text.
    lastSeq.value = result.events.length > 0 ? result.events[result.events.length - 1].seq : 0;
    firstSeq.value = result.firstSeq;
    hasMoreEarlier.value = result.hasMore;
    state.value = result.state;
    derivePending();
    await nextTick();
    scrollToBottom(true);
    await connect();
  } catch (err) {
    error.value = err instanceof ApiError ? translateServerMessage(err.message) : t('无法载入会话');
  } finally {
    loading.value = false;
  }
}

async function loadEarlier(): Promise<void> {
  if (loadingEarlier.value || !hasMoreEarlier.value) return;
  loadingEarlier.value = true;
  const container = messagesEl.value;
  const previousHeight = container?.scrollHeight ?? 0;
  try {
    const result = await api.events(sessionId.value, 0, {
      before: firstSeq.value,
      limit: 200,
      tail: true,
      compact: true,
    });
    const existing = new Set(events.value.map((event) => event.seq));
    const incoming = result.events.filter((event) => !existing.has(event.seq));
    events.value = [...incoming, ...events.value];
    chat.reset();
    for (const event of events.value) chat.apply(event);
    chat.finalize();
    firstSeq.value = result.firstSeq;
    hasMoreEarlier.value = result.hasMore;
    await nextTick();
    if (container) container.scrollTop += container.scrollHeight - previousHeight;
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('加载历史失败'), 'error');
  } finally {
    loadingEarlier.value = false;
  }
}

/**
 * Forking and code rewind both need an idle session. The buttons used to be
 * silently disabled while a turn ran — exactly when people reach for them.
 * Ask first, stop the turn, and wait for the runtime to settle.
 */
async function stopTurnForAction(): Promise<boolean> {
  if (!running.value) return true;
  if (!window.confirm(t('当前回合正在运行。停止它并继续？（未完成的回答会中断）'))) return false;
  await interrupt();
  const deadline = Date.now() + 20_000;
  while (running.value && Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 250));
  }
  if (running.value) {
    toast(t('回合仍在停止中，请稍后再试'), 'error');
    return false;
  }
  return true;
}

async function forkFromMessage(messageId?: string): Promise<void> {
  if (forking.value) return;
  if (!state.value?.claudeSessionId) {
    toast(t('会话还没有可复制的 Claude 记录'), 'error');
    return;
  }
  forking.value = true;
  try {
    if (!(await stopTurnForAction())) return;
    const forked = await api.forkSession(sessionId.value, messageId);
    settingsOpen.value = false;
    toast(t('已创建分支会话'), 'info');
    await refreshSessions();
    await router.push(`/s/${forked.id}`);
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('创建分支失败'), 'error');
  } finally {
    forking.value = false;
  }
}

async function rewindFromMessage(messageId: string): Promise<void> {
  if (rewindBusy.value) return;
  rewindBusy.value = true;
  try {
    if (!(await stopTurnForAction())) return;
    const preview = await api.rewindSession(sessionId.value, messageId, true);
    if (!preview.canRewind) {
      toast(
        preview.error
          ? translateServerMessage(preview.error)
          : t('该消息没有可回退的文件检查点'),
        'error',
      );
      return;
    }
    const files = preview.filesChanged?.length ?? 0;
    if (files === 0) {
      toast(t('没有需要回退的文件'), 'info');
      return;
    }
    const message = t(
      '将回退 {files} 个文件（+{ins} −{del}），此操作会修改工作区。继续？',
      {
        files,
        ins: preview.insertions ?? 0,
        del: preview.deletions ?? 0,
      },
    );
    if (!window.confirm(message)) return;
    const result = await api.rewindSession(sessionId.value, messageId, false);
    const reverted = result.filesChanged?.length || files;
    toast(t('已回退 {files} 个文件', { files: reverted }), 'success');
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('回退失败'), 'error');
  } finally {
    rewindBusy.value = false;
  }
}

async function reload(): Promise<void> {
  cleanupSocket();
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  reconnecting.value = false;
  connected.value = false;
  await load();
}

function scrollToBottom(force = false): void {
  void nextTick(() => {
    const el = messagesEl.value;
    if (!el) return;
    if (force || stickToBottom.value) el.scrollTop = el.scrollHeight;
  });
}

function onScroll(): void {
  const el = messagesEl.value;
  if (!el) return;
  stickToBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  if (
    el.scrollTop < 80 &&
    el.scrollHeight > el.clientHeight + 200 &&
    hasMoreEarlier.value &&
    !loadingEarlier.value
  ) {
    void loadEarlier();
  }
}

function resizeComposer(): void {
  const el = textareaRef.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(220, Math.max(44, el.scrollHeight))}px`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error(t('读取文件失败')));
    reader.readAsDataURL(file);
  });
}

async function addFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  const room = MAX_ATTACHMENTS - attachments.value.length;
  if (room <= 0) {
    toast(t('单条消息最多 {n} 个附件', { n: MAX_ATTACHMENTS }), 'error');
    return;
  }
  if (files.length > room) {
    toast(t('单条消息最多 {n} 个附件，已忽略多余文件', { n: MAX_ATTACHMENTS }), 'info');
  }

  for (const file of files.slice(0, room)) {
    if (file.size === 0) {
      toast(t('{name} 是空文件，已跳过', { name: file.name || t('文件') }), 'error');
      continue;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      toast(t('{name} 超过 10 MB，已跳过', { name: file.name || t('文件') }), 'error');
      continue;
    }

    const isImage = IMAGE_TYPES.has(file.type);
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
    const displayName = file.name || (isImage ? t('粘贴的图片') : t('粘贴的文件'));
    attachments.value.push({
      id: tempId,
      name: displayName,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      kind: isImage ? 'image' : 'file',
      uploading: true,
      previewUrl,
    });
    uploadingCount.value += 1;
    try {
      const dataBase64 = await fileToBase64(file);
      const { attachment } = await api.uploadAttachment(sessionId.value, {
        name: displayName,
        mimeType: file.type || 'application/octet-stream',
        dataBase64,
      });
      const index = attachments.value.findIndex((item) => item.id === tempId);
      if (index >= 0) {
        attachments.value[index] = { ...attachment, previewUrl };
      } else if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    } catch (err) {
      const index = attachments.value.findIndex((item) => item.id === tempId);
      if (index >= 0) attachments.value.splice(index, 1);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      toast(err instanceof ApiError ? translateServerMessage(err.message) : t('{name} 上传失败', { name: displayName }), 'error');
    } finally {
      uploadingCount.value = Math.max(0, uploadingCount.value - 1);
    }
  }
}

function pickFiles(): void {
  fileInputRef.value?.click();
}

function onFilePicked(event: Event): void {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  void addFiles(files);
  void nextTick(() => textareaRef.value?.focus());
}

function onPaste(event: ClipboardEvent): void {
  const items = event.clipboardData?.items;
  if (!items) return;
  const files: File[] = [];
  let hasText = false;
  for (const item of Array.from(items)) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) files.push(file);
    } else if (item.kind === 'string' && item.type === 'text/plain') {
      hasText = true;
    }
  }
  if (files.length === 0) return;
  // Keep the normal text paste when the clipboard carries both text and files.
  if (!hasText) event.preventDefault();
  void addFiles(files);
}

function hasDraggedFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

function onDragEnter(event: DragEvent): void {
  if (!hasDraggedFiles(event)) return;
  dragDepth += 1;
  dragActive.value = true;
}

function onDragOver(event: DragEvent): void {
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
}

function onDragLeave(): void {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragActive.value = false;
}

function onDrop(event: DragEvent): void {
  dragDepth = 0;
  dragActive.value = false;
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (files.length > 0) void addFiles(files);
}

function removeAttachment(id: string): void {
  const index = attachments.value.findIndex((item) => item.id === id);
  if (index < 0) return;
  const [removed] = attachments.value.splice(index, 1);
  if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
}

function clearAttachments(): void {
  for (const attachment of attachments.value) {
    if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
  }
  attachments.value = [];
}

function scrollSideToBottom(): void {
  const el = sideListRef.value;
  if (el) el.scrollTop = el.scrollHeight;
}

function toggleSide(): void {
  sideOpen.value = !sideOpen.value;
  if (sideOpen.value) {
    void nextTick(() => {
      sideInputRef.value?.focus();
      scrollSideToBottom();
    });
  }
}

function askSide(): void {
  const text = sideDraft.value.trim().replace(/^\/btw(?:\s+|$)/, '').trim();
  if (!text || sideBusy.value) return;
  if (ws?.readyState !== WebSocket.OPEN) {
    toast(t('连接已断开，暂时无法旁问'), 'error');
    return;
  }
  const requestId = `side-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  sideExchanges.value.push({
    requestId,
    question: text,
    answer: '',
    thinking: '',
    status: 'running',
  });
  sideBusy.value = true;
  sideDraft.value = '';
  sideOpen.value = true;
  ws.send(JSON.stringify({ type: 'side.question', requestId, text }));
  void nextTick(scrollSideToBottom);
}

function cancelSide(): void {
  const current = sideExchanges.value.find((item) => item.status === 'running');
  if (!current) return;
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'side.cancel', requestId: current.requestId }));
  }
}

function onSideKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    askSide();
  }
}

function markSideDisconnected(): void {
  const current = sideExchanges.value.find((item) => item.status === 'running');
  if (!current) return;
  current.status = 'error';
  current.error = t('连接中断，旁问未完成');
  sideBusy.value = false;
}

const canSend = computed(
  () =>
    !sending.value &&
    uploadingCount.value === 0 &&
    (!!draft.value.trim() || attachments.value.length > 0),
);

async function send(): Promise<void> {
  if (!canSend.value) return;
  // Sending ends dictation: the composer text at click time is the message,
  // and stopping here closes the microphone instead of leaving it recording.
  voiceControlRef.value?.cancel();
  finishVoiceEdit();
  const text = draft.value.trim();
  const attachmentIds = attachments.value.map((attachment) => attachment.id);

  if (handleWebCommand(text)) return;

  // `/btw` is a Web-side side question, not a CLI command. Route it to the
  // panel instead of sending the literal text into the main conversation.
  if (/^\/btw(?:\s|$)/.test(text)) {
    if (attachmentIds.length > 0) {
      toast(t('旁问暂不支持附件，请先移除附件'), 'error');
      return;
    }
    const question = text.replace(/^\/btw(?:\s+|$)/, '').trim();
    draft.value = '';
    await nextTick();
    resizeComposer();
    sideOpen.value = true;
    sideDraft.value = question;
    if (question) askSide();
    else void nextTick(() => sideInputRef.value?.focus());
    return;
  }

  sending.value = true;
  closeMenu();
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'user.message', text, attachments: attachmentIds }));
    } else {
      await api.sendMessage(sessionId.value, text, attachmentIds);
    }
    draft.value = '';
    clearAttachments();
    await nextTick();
    resizeComposer();
    stickToBottom.value = true;
    scrollToBottom(true);
    // Clicking Send moves focus to the button; keep typing ready right away.
    void nextTick(() => textareaRef.value?.focus());
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('发送失败'), 'error');
  } finally {
    sending.value = false;
  }
}

async function interrupt(): Promise<void> {
  if (stopping.value) return;
  markStopping();
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'interrupt' }));
    } else {
      await api.interrupt(sessionId.value);
    }
    // Do not wait for the next state push to give feedback: the SDK may need
    // a moment to unwind a tool, and a silent button feels broken.
    toast(t('已请求停止当前回合…'), 'info', 1800);
  } catch (err) {
    clearStopState();
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('停止失败'), 'error');
  }
}

async function forceStop(): Promise<void> {
  if (!window.confirm(t('强制结束后台进程？聊天记录会保留，下次发送会自动恢复。'))) return;
  settingsOpen.value = false;
  try {
    const next = await api.stopSession(sessionId.value);
    state.value = next;
    clearStopState();
    toast(t('已强制结束后台进程'));
    await refreshSessions();
    await reload();
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('强制结束失败'), 'error');
  }
}

async function respond(decision: 'allow_once' | 'allow_session' | 'deny'): Promise<void> {
  const request = pending.value;
  if (!request || permissionBusy.value) return;
  permissionBusy.value = true;
  resolvedRequests.add(request.requestId);
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'permission.response',
          requestId: request.requestId,
          decision,
        }),
      );
    } else {
      await api.respondPermission(sessionId.value, request.requestId, decision);
    }
    pending.value = null;
    if (decision === 'deny') toast(t('已拒绝这次操作'));
  } catch (err) {
    resolvedRequests.delete(request.requestId);
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('审批失败'), 'error');
  } finally {
    permissionBusy.value = false;
  }
}

async function answerQuestion(answers: Record<string, string>): Promise<void> {
  const request = pendingQuestion.value;
  if (!request || questionBusy.value) return;
  questionBusy.value = true;
  resolvedQuestions.add(request.requestId);
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'question.response',
          requestId: request.requestId,
          answers,
        }),
      );
    } else {
      await api.respondQuestion(sessionId.value, request.requestId, answers);
    }
    pendingQuestion.value = null;
  } catch (err) {
    resolvedQuestions.delete(request.requestId);
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('提交回答失败'), 'error');
  } finally {
    questionBusy.value = false;
  }
}

async function skipQuestion(): Promise<void> {
  const request = pendingQuestion.value;
  if (!request || questionBusy.value) return;
  questionBusy.value = true;
  resolvedQuestions.add(request.requestId);
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'question.response', requestId: request.requestId, skipped: true }));
    } else {
      await api.respondQuestion(sessionId.value, request.requestId, undefined, true);
    }
    pendingQuestion.value = null;
  } catch (err) {
    resolvedQuestions.delete(request.requestId);
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('跳过失败'), 'error');
  } finally {
    questionBusy.value = false;
  }
}

async function decidePlan(approved: boolean, feedback?: string): Promise<void> {
  const request = pendingPlan.value;
  if (!request || planBusy.value) return;
  planBusy.value = true;
  resolvedPlans.add(request.requestId);
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'plan.response',
          requestId: request.requestId,
          approved,
          feedback,
        }),
      );
    } else {
      await api.respondPlan(sessionId.value, request.requestId, approved, feedback);
    }
    pendingPlan.value = null;
    toast(approved ? t('已批准计划，开始执行') : t('已退回计划，继续完善'));
  } catch (err) {
    resolvedPlans.delete(request.requestId);
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('计划确认失败'), 'error');
  } finally {
    planBusy.value = false;
  }
}

async function chooseMode(mode: PermissionMode): Promise<void> {
  if (modeBusy.value) return;
  modeBusy.value = true;
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'set.permissionMode', mode }));
    } else {
      await api.setMode(sessionId.value, mode);
    }
    if (state.value) state.value.permissionMode = mode;
    toast(t('权限模式已更新'));
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('切换失败'), 'error');
  } finally {
    modeBusy.value = false;
  }
}

function openSessionPanel(tab: SettingsTab = settingsTab.value): void {
  helpOpen.value = false;
  settingsTab.value = tab;
  settingsOpen.value = true;
  if (tab === 'info') void refreshContextNow();
  if (tab === 'extensions') void loadExtensions();
}

function toggleSessionSettings(): void {
  if (settingsOpen.value) settingsOpen.value = false;
  else openSessionPanel(settingsTab.value);
}

function selectSettingsTab(tab: SettingsTab): void {
  settingsTab.value = tab;
  if (tab === 'model') void loadConfig(true);
  if (tab === 'info') void refreshContextNow();
  if (tab === 'extensions') void loadExtensions();
}

async function refreshContextNow(): Promise<void> {
  if (contextRefreshing.value) return;
  contextRefreshing.value = true;
  try {
    const result = await api.contextUsage(sessionId.value);
    if (result.contextUsage && state.value) {
      state.value.contextUsage = result.contextUsage;
    }
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('读取上下文用量失败'), 'error');
  } finally {
    contextRefreshing.value = false;
  }
}

async function loadExtensions(): Promise<void> {
  if (extensionsLoading.value) return;
  const target = sessionId.value;
  extensionsLoading.value = true;
  extensionsError.value = '';
  try {
    const view = await api.extensions(target);
    if (sessionId.value === target) extensionsView.value = view;
  } catch (err) {
    if (sessionId.value === target) {
      if (err instanceof ApiError && err.status === 404) {
        // 服务端进程可能还是旧构建（路由未注册）。此时不能说“会话未运行”，
        // 否则用户会误以为需要发消息；实际需要重启 claude-web 服务。
        extensionsView.value = null;
        extensionsError.value = t('扩展接口不可用：服务端版本过旧或尚未重启，请重启 claude-web 服务后再试。');
      } else {
        extensionsError.value = err instanceof ApiError ? translateServerMessage(err.message) : t('读取扩展失败');
      }
    }
  } finally {
    extensionsLoading.value = false;
  }
}

function refreshExtensions(): void {
  void loadExtensions();
}

async function toggleMcp(server: McpServerView): Promise<void> {
  if (mcpBusy.value) return;
  const enabled = server.status === 'disabled';
  mcpBusy.value = server.name;
  try {
    extensionsView.value = await api.toggleMcp(sessionId.value, server.name, enabled);
    toast(t(enabled ? '已启用 MCP：{name}' : '已停用 MCP：{name}', { name: server.name }), 'success');
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('切换 MCP 失败'), 'error');
  } finally {
    mcpBusy.value = '';
  }
}

async function reconnectMcp(server: McpServerView): Promise<void> {
  if (mcpBusy.value) return;
  mcpBusy.value = server.name;
  try {
    extensionsView.value = await api.reconnectMcp(sessionId.value, server.name);
    toast(t('已请求重连 MCP：{name}', { name: server.name }), 'success');
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('重连 MCP 失败'), 'error');
  } finally {
    mcpBusy.value = '';
  }
}

async function applyEffort(level: EffortLevel | null): Promise<void> {
  if (modelBusy.value) return;
  modelBusy.value = true;
  try {
    const result = await api.setEffort(sessionId.value, level);
    if (state.value) state.value.effort = (result.effort as EffortLevel | null) ?? undefined;
    toast(level ? t('推理强度已切换为 {level}', { level: effortLabel(level) }) : t('已恢复默认推理强度'), 'success');
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('切换推理强度失败'), 'error');
  } finally {
    modelBusy.value = false;
  }
}

async function applyModel(value: string): Promise<void> {
  if (modelBusy.value) return;
  const model = value === 'default' ? '' : value.trim();
  modelBusy.value = true;
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'set.model', model }));
    } else {
      await api.setModel(sessionId.value, model);
    }
    toast(model ? t('模型切换请求已发送：{model}', { model }) : t('已请求恢复默认模型'), 'success');
    settingsOpen.value = false;
  } catch (err) {
    toast(err instanceof ApiError ? translateServerMessage(err.message) : t('切换模型失败'), 'error');
  } finally {
    modelBusy.value = false;
  }
}

/**
 * Web-native system/config commands. Returning true means the text was
 * handled locally and must not be sent to the CLI (which would otherwise
 * render a `<synthetic>` assistant message).
 */
function handleWebCommand(text: string): boolean {
  const match = text.match(/^\/([a-zA-Z0-9_-]+)(?:[ \t]+([^\n]*))?$/);
  if (!match) return false;
  const name = match[1].toLowerCase();
  const arg = (match[2] ?? '').trim();
  if (!webCommandNames.has(name) && !webCommandAliases.has(name)) return false;

  if (attachments.value.length > 0) {
    toast(t('该命令不支持附件，请先移除附件'), 'error');
    return true;
  }

  switch (name) {
    case 'model':
      if (!arg) {
        openSessionPanel('model');
      } else {
        void applyModel(arg);
      }
      break;
    case 'context':
      openSessionPanel('info');
      break;
    case 'usage':
    case 'status':
      openSessionPanel('info');
      break;
    case 'permissions':
      openSessionPanel('permission');
      break;
    case 'config':
      openSessionPanel('model');
      toast(t('Web 端可配置模型、权限与会话状态；其他 CLI 配置请使用设置页或终端'), 'info', 3600);
      break;
    case 'mcp':
    case 'agents':
    case 'list-agents':
      openSessionPanel('extensions');
      if (arg) {
        toast(t('Web 面板用于查看/重连/启停；添加、认证等子命令请在终端执行'), 'info', 3600);
      }
      break;
    case 'help':
      settingsOpen.value = false;
      helpOpen.value = true;
      break;
    default:
      return false;
  }

  draft.value = '';
  closeMenu();
  void nextTick(() => {
    resizeComposer();
    textareaRef.value?.focus();
  });
  return true;
}

async function stopRuntime(): Promise<void> {
  settingsOpen.value = false;
  await forceStop();
}

function closeMenu(): void {
  menuType.value = 'none';
  menuQuery.value = '';
  menuIndex.value = 0;
  fileSuggestions.value = [];
}

function scheduleFileSearch(query: string): void {
  if (fileTimer) window.clearTimeout(fileTimer);
  if (draftSaveTimer) window.clearTimeout(draftSaveTimer);
  const seq = ++fileSeq;
  fileTimer = window.setTimeout(async () => {
    const cwd = state.value?.cwd;
    if (!cwd) return;
    menuLoading.value = true;
    try {
      const result = await api.searchFiles(cwd, query);
      if (seq !== fileSeq || menuType.value !== 'file') return;
      fileSuggestions.value = result.files;
      menuIndex.value = 0;
    } catch {
      fileSuggestions.value = [];
    } finally {
      if (seq === fileSeq) menuLoading.value = false;
    }
  }, 160);
}

function detectMenu(): void {
  const el = textareaRef.value;
  if (!el) return;
  const caret = el.selectionStart ?? 0;
  const before = draft.value.slice(0, caret);
  const match = before.match(/(?:^|\s)([/@])([^\s]*)$/);
  if (!match) {
    closeMenu();
    return;
  }
  const symbol = match[1];
  const query = match[2] ?? '';
  tokenStart.value = caret - query.length - 1;
  menuIndex.value = 0;
  if (symbol === '/') {
    menuType.value = 'slash';
    menuQuery.value = query;
    fileSuggestions.value = [];
  } else {
    menuType.value = 'file';
    menuQuery.value = query;
    scheduleFileSearch(query);
  }
}

function insertMenu(index: number): void {
  const item = menuItems.value[index];
  const el = textareaRef.value;
  if (!item || !el) return;
  const caret = el.selectionStart ?? draft.value.length;
  const before = draft.value.slice(0, tokenStart.value);
  const after = draft.value.slice(caret);
  draft.value = `${before}${item.insert}${after}`;
  const position = before.length + item.insert.length;
  closeMenu();
  void nextTick(() => {
    el.focus();
    el.setSelectionRange(position, position);
    resizeComposer();
  });
}

function openSymbol(symbol: '/' | '@'): void {
  const el = textareaRef.value;
  if (!el) return;
  const caret = el.selectionStart ?? draft.value.length;
  draft.value = `${draft.value.slice(0, caret)}${symbol}${draft.value.slice(caret)}`;
  void nextTick(() => {
    el.focus();
    el.setSelectionRange(caret + 1, caret + 1);
    resizeComposer();
    detectMenu();
  });
}

function moveMenu(delta: number): void {
  const count = menuItems.value.length;
  if (count === 0) return;
  menuIndex.value = (menuIndex.value + delta + count) % count;
}

function onKeydown(event: KeyboardEvent): void {
  if (menuType.value !== 'none' && menuItems.value.length > 0) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveMenu(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      // If the user already typed the full slash command name, Enter should
      // execute it instead of only completing `/model ` with a trailing space.
      if (event.key === 'Enter' && menuType.value === 'slash' && menuQuery.value) {
        const exact = menuItems.value.find(
          (item) =>
            item.kind !== 'file' &&
            item.label.toLowerCase() === `/${menuQuery.value.toLowerCase()}`,
        );
        if (exact) {
          event.preventDefault();
          void send();
          return;
        }
      }
      event.preventDefault();
      insertMenu(menuIndex.value);
      return;
    }
  }
  if (event.key === 'Escape' && menuType.value !== 'none') {
    event.preventDefault();
    closeMenu();
    return;
  }
  if (event.key === 'Escape' && voiceActive.value && !event.isComposing) {
    event.preventDefault();
    voiceControlRef.value?.cancel();
    return;
  }
  if (event.key === 'Escape' && running.value && !event.isComposing) {
    event.preventDefault();
    void interrupt();
    return;
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    // Touch keyboards use Enter for a newline; the Send button sends.
    if (prefersTapToSend()) return;
    event.preventDefault();
    void send();
  }
}

function onInput(): void {
  resizeComposer();
  detectMenu();
}

function useExample(text: string): void {
  draft.value = text;
  void nextTick(() => {
    textareaRef.value?.focus();
    resizeComposer();
  });
}

interface VoiceEdit {
  start: number;
  spacer: string;
  applied: string;
}

let voiceEdit: VoiceEdit | null = null;
const voiceActive = ref(false);
const composerPlaceholder = computed(() =>
  voiceActive.value
    ? t('正在听写…')
    : t('给 Claude 一个任务，输入 / 命令、@ 文件，或粘贴/拖入附件…'),
);
const composerHint = computed(() => {
  if (voiceActive.value) return t('正在听写 · Enter 发送 · Esc 取消');
  if (running.value) return t('Enter 发送 · Shift+Enter 换行 · Esc 停止');
  return t('Enter 发送 · Shift+Enter 换行');
});
// Touch keyboards get a newline on Enter; the Send button sends instead.
const coarsePointer =
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

function prefersTapToSend(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

function onVoiceStart(): void {
  voiceActive.value = true;
  beginVoiceEdit();
  // The mic button is replaced by the capture bar, which drops focus to the
  // body; keep the textarea focused so streamed partials and Escape work.
  void nextTick(() => textareaRef.value?.focus());
}

function onVoiceEnd(): void {
  voiceActive.value = false;
  finishVoiceEdit();
}

function beginVoiceEdit(): void {
  const el = textareaRef.value;
  voiceEdit = { start: el?.selectionStart ?? draft.value.length, spacer: '', applied: '' };
}

function renderVoiceDraft(text: string): void {
  if (!voiceEdit) return;
  const clean = text.trim();
  const current = draft.value;

  if (!voiceEdit.applied) {
    // First insertion: use the current caret in case the user typed while the
    // Live setup was in flight.
    const el = textareaRef.value;
    const caret = Math.min(el?.selectionStart ?? voiceEdit.start, current.length);
    const before = current.slice(0, caret);
    const spacer = before && !/\s$/.test(before) ? ' ' : '';
    voiceEdit.start = caret;
    voiceEdit.spacer = spacer;
    voiceEdit.applied = `${spacer}${clean}`;
    draft.value = `${before}${voiceEdit.applied}${current.slice(caret)}`;
    resizeComposer();
    return;
  }

  // The user may have typed after the dictation segment. Replace only the
  // applied segment instead of appending the final text after their edit.
  let at = voiceEdit.start;
  if (current.slice(at, at + voiceEdit.applied.length) !== voiceEdit.applied) {
    at = current.indexOf(voiceEdit.applied);
  }
  if (at < 0) {
    // The segment was edited/deleted beyond recognition; fall back to the
    // normal insertion path rather than overwriting unrelated text.
    voiceEdit = null;
    return;
  }
  const previousLength = voiceEdit.applied.length;
  const next = `${voiceEdit.spacer}${clean}`;
  voiceEdit.start = at;
  voiceEdit.applied = next;
  draft.value = `${current.slice(0, at)}${next}${current.slice(at + previousLength)}`;
  resizeComposer();
}

function renderVoicePartial(text: string): void {
  if (!voiceEdit) beginVoiceEdit();
  renderVoiceDraft(text);
}

function finishVoiceEdit(): void {
  const edit = voiceEdit;
  voiceEdit = null;
  if (!edit) return;
  void nextTick(() => {
    const el = textareaRef.value;
    const position = edit.start + edit.applied.length;
    el?.focus();
    el?.setSelectionRange(position, position);
    resizeComposer();
  });
}

function insertVoiceText(text: string): void {
  const clean = text.trim();
  if (!clean) return;
  if (voiceEdit) {
    renderVoiceDraft(clean);
    // Gemini Live may finalize one utterance while the same capture session
    // continues with the next one. Keep the anchor until VoiceControl emits
    // `end`; otherwise the next partial starts a new anchor at the caret and
    // repeats the finalized prefix.
    if (voiceEdit) return;
    // Anchor was lost because the user edited over it; fall through to a
    // normal insertion so the final text is not dropped.
  }
  const el = textareaRef.value;
  const caret = el?.selectionStart ?? draft.value.length;
  const prefix = draft.value.slice(0, caret);
  const suffix = draft.value.slice(caret);
  const spacer = prefix && !/\s$/.test(prefix) ? ' ' : '';
  draft.value = `${prefix}${spacer}${clean}${suffix}`;
  void nextTick(() => {
    const position = prefix.length + spacer.length + clean.length;
    el?.focus();
    el?.setSelectionRange(position, position);
    resizeComposer();
  });
}

watch(
  () => route.params.id,
  () => {
    sideOpen.value = false;
    sideDraft.value = '';
    sideBusy.value = false;
    sideExchanges.value = [];
    settingsOpen.value = false;
    helpOpen.value = false;
    extensionsView.value = null;
    extensionsError.value = '';
    if (route.name === 'chat') void reload();
  },
);

function onVisibility(): void {
  if (document.visibilityState === 'visible' && !connected.value && !loading.value) {
    void connect();
  }
}

onMounted(async () => {
  mounted = true;
  sideHeight.value = readSideHeight();
  sideWidth.value = readSideWidth();
  window.addEventListener('resize', onSideWindowResize);
  clockTimer = window.setInterval(() => (now.value = Date.now()), 1000);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('keydown', onGlobalKeydown);
  if (typeof ResizeObserver !== 'undefined' && threadEl.value) {
    threadObserver = new ResizeObserver(() => {
      if (stickToBottom.value) scrollToBottom();
    });
    threadObserver.observe(threadEl.value);
  }
  await load();
});

onUnmounted(() => {
  mounted = false;
  finishSideResize();
  window.removeEventListener('resize', onSideWindowResize);
  cleanupSocket();
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  if (fileTimer) window.clearTimeout(fileTimer);
  if (clockTimer) window.clearInterval(clockTimer);
  threadObserver?.disconnect();
  threadObserver = null;
  document.title = 'Claude Code Web';
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('keydown', onGlobalKeydown);
});
</script>

<template>
  <AppShell flush>
    <div
      class="chat-page"
      @dragenter.prevent="onDragEnter"
      @dragover.prevent="onDragOver"
      @dragleave.prevent="onDragLeave"
      @drop.prevent="onDrop"
    >
      <div v-if="dragActive" class="drop-overlay">
        <Icon name="paperclip" :size="22" />
        <span>{{ t('松开即可添加附件') }}</span>
      </div>
      <ChatHeader
        :title="title"
        :status="status"
        :state="state"
        :mode-label="modeLabel"
        :model-label="modelLabel"
        :model-title="modelTitle"
        :context-percent="contextPercent"
        :context-title="contextTitle"
        :side-open="sideOpen"
        :elapsed-text="elapsedText"
        :task-count="activeTasks.length + activeToolList.length"
        @back="router.push('/')"
        @toggle-side="toggleSide"
        @toggle-settings="toggleSessionSettings"
        @toggle-tasks="tasksOpen = true"
      />

      <div v-if="findOpen" class="find-bar">
        <Icon name="search" :size="15" />
        <input
          ref="findInputRef"
          v-model="findQuery"
          class="find-input"
          :placeholder="t('在会话中查找…')"
          spellcheck="false"
          @input="refreshFind"
          @keydown.enter.prevent="stepFind($event.shiftKey ? -1 : 1)"
          @keydown.esc.prevent="closeFind"
        />
        <span class="find-count">
          {{ findQuery.trim() ? (findMatches.length ? `${findIndex + 1}/${findMatches.length}` : t('无匹配')) : '' }}
        </span>
        <button class="icon-btn tiny" :title="t('上一处')" :disabled="findMatches.length === 0" @click="stepFind(-1)">
          <Icon name="chevronUp" :size="15" />
        </button>
        <button class="icon-btn tiny" :title="t('下一处')" :disabled="findMatches.length === 0" @click="stepFind(1)">
          <Icon name="chevronDown" :size="15" />
        </button>
        <span class="find-sep" />
        <button class="find-jump" :title="t('上一条提问')" @click="jumpPrompt(-1)">
          <Icon name="chevronUp" :size="14" />
          <span>{{ t('上一条') }}</span>
        </button>
        <button class="find-jump" :title="t('下一条提问')" @click="jumpPrompt(1)">
          <Icon name="chevronDown" :size="14" />
          <span>{{ t('下一条') }}</span>
        </button>
        <button class="icon-btn tiny" :title="t('关闭')" @click="closeFind">
          <Icon name="x" :size="15" />
        </button>
      </div>

      <div v-if="reconnecting && !connected" class="conn-banner">
        <span class="spinner tiny" />
        {{ t('连接中断，正在重连… 后台任务仍在服务端运行') }}
      </div>

      <div
        v-if="running || activeTasks.length || state?.statusDetail"
        class="run-strip"
        :class="{ waiting: status === 'waiting_permission' }"
      >
        <span v-if="status === 'running'" class="spinner tiny" />
        <Icon v-else-if="status === 'waiting_permission'" name="shield" :size="14" />
        <span class="run-label">{{ runtimeLabel }}</span>
        <span v-if="elapsedText" class="run-elapsed">{{ elapsedText }}</span>
        <button
          v-for="task in activeTasks"
          :key="task.id"
          type="button"
          class="task-chip"
          :title="task.description"
          @click="tasksOpen = true"
        >
          <Icon name="spark" :size="12" />
          {{ task.description }}
          <span v-if="task.lastToolName" class="task-tool">{{ task.lastToolName }}</span>
        </button>
        <span class="run-spacer" />
        <span v-if="stopping && stopSlow" class="run-slow">{{ t('工具仍在退出') }}</span>
        <button
          v-if="stopSlow"
          class="run-stop force"
          :title="t('强制结束后台进程')"
          @click="forceStop"
        >
          {{ t('强制结束') }}
        </button>
        <button
          v-if="running"
          class="run-stop"
          :disabled="stopping"
          :title="t('停止当前回合（Esc）')"
          @click="interrupt"
        >
          <span v-if="stopping" class="spinner tiny" />
          <Icon v-else name="stop" :size="12" />
          {{ stopping ? t('停止中…') : t('停止') }}
        </button>
      </div>

      <div ref="messagesEl" class="chat-scroll" @scroll="onScroll">
        <div ref="threadEl" class="chat-thread">
          <button
            v-if="hasMoreEarlier && !loading"
            class="load-earlier"
            :disabled="loadingEarlier"
            @click="loadEarlier"
          >
            <span v-if="loadingEarlier" class="spinner tiny" />
            {{ loadingEarlier ? t('加载中…') : t('加载更早的消息') }}
          </button>

          <div v-if="loading" class="thread-loading">
            <span class="spinner" />
            {{ t('正在载入会话…') }}
          </div>

          <div v-else-if="error" class="thread-error">
            <span class="empty-mark"><Icon name="alert" :size="26" /></span>
            <h3>{{ t('无法打开会话') }}</h3>
            <p>{{ error }}</p>
            <button class="btn secondary" @click="router.push('/')">{{ t('返回会话列表') }}</button>
          </div>

          <div v-else-if="items.length === 0" class="chat-empty">
            <span class="empty-mark large"><Icon name="brand" :size="34" /></span>
            <h2>{{ t('开始和 Claude 对话') }}</h2>
            <p>{{ t('当前目录：') }}<code>{{ prettyPath(state?.cwd ?? '') }}</code></p>
            <div class="example-row">
              <button v-for="example in examples" :key="example" class="example-chip" @click="useExample(example)">
                {{ example }}
              </button>
            </div>
            <p class="empty-hint">
              {{ t('输入') }} <code>/</code> {{ t('选择命令或技能，输入') }} <code>@</code> {{ t('引用文件；敏感操作会先请你批准。') }}
            </p>
          </div>

          <MessageItem
            v-for="item in items"
            :key="item.key"
            :item="item"
            :session-id="sessionId"
            :forking="forking"
            :rewinding="rewindBusy"
            :turn-running="running"
            @fork="forkFromMessage"
            @rewind="rewindFromMessage"
          />
          <div class="thread-bottom" />
        </div>

        <button v-if="!stickToBottom" class="scroll-bottom" @click="scrollToBottom(true)">
          <Icon name="chevronDown" :size="16" />
          {{ t('回到底部') }}
        </button>
      </div>

      <div class="composer-wrap">
        <div class="composer-inner">
        <QuestionPanel
          v-if="pendingQuestion"
          :question="pendingQuestion"
          :busy="questionBusy"
          :timeout-minutes="appConfig?.permissionTimeoutMinutes"
          @submit="answerQuestion"
          @skip="skipQuestion"
        />
        <PlanPanel
          v-else-if="pendingPlan"
          :plan="pendingPlan"
          :busy="planBusy"
          :timeout-minutes="appConfig?.permissionTimeoutMinutes"
          @decide="decidePlan"
        />
        <PermissionPanel
          v-else-if="pending"
          :permission="pending"
          :busy="permissionBusy"
          :timeout-minutes="appConfig?.permissionTimeoutMinutes"
          @respond="respond"
        />

        <div class="composer" :class="{ 'voice-active': voiceActive }">
          <div v-if="menuType !== 'none'" class="suggest-menu">
            <div class="suggest-head">
              <span>{{ menuType === 'slash' ? t('命令与技能') : t('引用文件') }}</span>
              <span v-if="menuLoading" class="spinner tiny" />
              <button class="icon-btn tiny" :title="t('关闭')" @click="closeMenu">
                <Icon name="x" :size="13" />
              </button>
            </div>
            <button
              v-for="(menuItem, index) in menuItems"
              :key="menuItem.id"
              class="suggest-item"
              :class="{ active: index === menuIndex }"
              @mousedown.prevent="insertMenu(index)"
            >
              <span class="suggest-icon">
                <Icon
                  :name="menuItem.kind === 'file' ? 'file' : menuItem.kind === 'skill' ? 'spark' : 'command'"
                  :size="15"
                />
              </span>
              <span class="suggest-copy">
                <span class="suggest-label">{{ menuItem.label }}</span>
                <span class="suggest-desc">{{ menuItem.description }}</span>
              </span>
              <span class="suggest-insert">{{ menuItem.insert.trim() }}</span>
            </button>
            <div v-if="menuItems.length === 0 && !menuLoading" class="suggest-empty">
              {{ t('没有匹配项') }}
            </div>
          </div>

          <div v-if="attachments.length > 0" class="composer-attachments">
            <div
              v-for="attachment in attachments"
              :key="attachment.id"
              class="attachment-chip"
              :class="{ uploading: attachment.uploading, image: attachment.kind === 'image' }"
              :title="attachment.name"
            >
              <img
                v-if="attachment.kind === 'image' && attachment.previewUrl"
                :src="attachment.previewUrl"
                alt=""
                class="attachment-thumb"
              />
              <span v-else class="attachment-file-icon"><Icon name="file" :size="15" /></span>
              <span class="attachment-copy">
                <span class="attachment-name">{{ attachment.name }}</span>
                <span class="attachment-size">{{ formatBytes(attachment.size) }}</span>
              </span>
              <span v-if="attachment.uploading" class="spinner tiny" />
              <button
                class="icon-btn tiny attachment-remove"
                :title="t('移除附件')"
                @click="removeAttachment(attachment.id)"
              >
                <Icon name="x" :size="12" />
              </button>
            </div>
          </div>

          <textarea
            ref="textareaRef"
            v-model="draft"
            class="composer-input"
            rows="1"
            :placeholder="composerPlaceholder"
            :enterkeyhint="coarsePointer ? 'enter' : 'send'"
            spellcheck="false"
            @input="onInput"
            @keydown="onKeydown"
            @paste="onPaste"
          />

          <div class="composer-bar">
            <div class="composer-tools">
              <button class="tool-btn" :title="t('命令与技能')" @click="openSymbol('/')">
                <Icon name="command" :size="16" />
                <span>{{ t('命令') }}</span>
              </button>
              <button class="tool-btn" :title="t('引用文件')" @click="openSymbol('@')">
                <Icon name="at" :size="16" />
                <span>{{ t('文件') }}</span>
              </button>
              <button class="tool-btn" :title="t('添加附件（图片或文件）')" @click="pickFiles">
                <Icon name="paperclip" :size="16" />
                <span>{{ t('附件') }}</span>
              </button>
              <input
                ref="fileInputRef"
                type="file"
                multiple
                class="file-input-hidden"
                @change="onFilePicked"
              />
              <button class="tool-btn" :title="t('会话内查找（Ctrl+F）')" @click="openFind">
                <Icon name="search" :size="16" />
                <span>{{ t('查找') }}</span>
              </button>
              <VoiceControl
                ref="voiceControlRef"
                @start="onVoiceStart"
                @partial="renderVoicePartial"
                @text="insertVoiceText"
                @end="onVoiceEnd"
              />
            </div>
            <span class="composer-hint">{{ composerHint }}</span>
            <span class="composer-spacer" />
            <span v-if="running && !stopping" class="queue-hint">{{ t('消息会追加到当前会话') }}</span>
            <button
              v-if="running"
              class="btn ghost small composer-stop"
              :disabled="stopping"
              :title="t('停止当前回合（Esc）')"
              @click="interrupt"
            >
              <span v-if="stopping" class="spinner tiny" />
              <Icon v-else name="stop" :size="13" />
              {{ stopping ? t('停止中…') : t('停止') }}
            </button>
            <button class="btn primary send-btn" :disabled="!canSend" @click="send">
              <Icon name="send" :size="15" />
              {{ running ? t('追加发送') : t('发送') }}
            </button>
          </div>
        </div>
        </div>
      </div>

      <TaskDrawer
        :open="tasksOpen"
        :tasks="state?.tasks ?? []"
        :active-tools="activeToolList"
        :current-tool="state?.currentTool"
        :status-detail="state?.statusDetail"
        :stopping="stopping"
        :busy-task="taskBusy"
        :notifications-enabled="notificationsEnabled"
        @close="tasksOpen = false"
        @stop="stopTask"
        @stop-turn="interrupt"
        @enable-notifications="enableNotifications"
      />

      <aside
        v-if="sideOpen"
        ref="sidePanelRef"
        class="side-panel"
        :class="{ resizing: sideResizing }"
        :style="sidePanelStyle"
      >
        <div
          class="side-resize-handle"
          role="separator"
          aria-orientation="horizontal"
          :aria-label="t('调整旁问高度')"
          tabindex="0"
          :title="t('拖动调整高度，双击还原')"
          @pointerdown="startSideResize($event, 'height')"
          @keydown="onSideResizeKey"
          @dblclick="resetSideHeight"
        >
          <span class="side-resize-grip" />
        </div>
        <div
          class="side-resize-handle-x"
          role="separator"
          aria-orientation="vertical"
          :aria-label="t('调整旁问宽度')"
          tabindex="0"
          :title="t('左右拖动调整宽度，双击还原')"
          @pointerdown="startSideResize($event, 'width')"
          @keydown="onSideWidthResizeKey"
          @dblclick="resetSideWidth"
        >
          <span class="side-resize-grip-x" />
        </div>
        <header class="side-head">
          <span class="side-title"><Icon name="spark" :size="14" />{{ t('旁问') }}</span>
          <span class="side-note">{{ t('当前上下文 · 不写入主对话') }}</span>
          <button class="icon-btn tiny" :title="t('关闭旁问')" @click="sideOpen = false">
            <Icon name="x" :size="13" />
          </button>
        </header>

        <div ref="sideListRef" class="side-list">
          <p v-if="sideExchanges.length === 0" class="side-empty">
            {{ t('在当前任务运行中问一个快速问题。旁问会读取已经落盘的对话上下文，不能调用工具，也不会打断当前回合或写入主对话。') }}
          </p>
          <div
            v-for="exchange in sideExchanges"
            :key="exchange.requestId"
            class="side-exchange"
          >
            <div class="side-question">{{ exchange.question }}</div>
            <details v-if="exchange.thinking" class="side-thinking">
              <summary>{{ t('思考过程') }}</summary>
              <pre>{{ exchange.thinking }}</pre>
            </details>
            <div
              v-if="exchange.answer"
              class="side-answer markdown"
              v-html="renderMarkdown(exchange.answer)"
            />
            <div v-else-if="exchange.status === 'running'" class="side-wait">
              <span class="spinner tiny" />
              {{ t('正在回答…') }}
            </div>
            <div v-if="exchange.status === 'error'" class="side-error">
              <Icon name="alert" :size="13" />
              <span>{{ exchange.error || t('旁问失败') }}</span>
            </div>
            <div v-else-if="exchange.status === 'canceled'" class="side-canceled">{{ t('已取消') }}</div>
            <div v-if="exchange.status === 'done'" class="side-meta">
              <span v-if="formatCost(exchange.costUsd)">{{ formatCost(exchange.costUsd) }}</span>
              <span v-if="formatDuration(exchange.durationMs)">{{ formatDuration(exchange.durationMs) }}</span>
              <span>{{ t('未写入主对话') }}</span>
            </div>
          </div>
        </div>

        <div class="side-compose">
          <textarea
            ref="sideInputRef"
            v-model="sideDraft"
            class="side-input"
            rows="2"
            :placeholder="t('问一个旁支问题…（Enter 发送，Shift+Enter 换行）')"
            :disabled="sideBusy"
            @keydown="onSideKeydown"
          />
          <div class="side-actions">
            <span class="side-hint">{{ t('基于当前上下文') }}</span>
            <button v-if="sideBusy" class="btn ghost small" @click="cancelSide">{{ t('取消') }}</button>
            <button
              class="btn primary small"
              :disabled="!sideDraft.trim() || sideBusy || !connected"
              @click="askSide"
            >
              {{ t('提问') }}
            </button>
          </div>
        </div>
      </aside>

      <ChatSettingsPopover
        v-if="settingsOpen"
        :state="state"
        :app-config="appConfig"
        :tab="settingsTab"
        :model-busy="modelBusy"
        :mode-busy="modeBusy"
        :context-refreshing="contextRefreshing"
        :extensions-view="extensionsView"
        :extensions-loading="extensionsLoading"
        :extensions-error="extensionsError"
        :mcp-busy="mcpBusy"
        :forking="forking"
        :running="running"
        :mode-label="modeLabel"
        @close="settingsOpen = false"
        @update:tab="selectSettingsTab"
        @apply-model="applyModel"
        @apply-mode="chooseMode"
        @apply-effort="applyEffort"
        @refresh-context="refreshContextNow"
        @refresh-extensions="refreshExtensions"
        @reconnect-mcp="reconnectMcp"
        @toggle-mcp="toggleMcp"
        @fork="forkFromMessage()"
        @stop="stopRuntime"
      />

      <div v-if="helpOpen" class="popover-backdrop" @click="helpOpen = false" />
      <div v-if="helpOpen" class="session-popover help-popover">
        <div class="popover-head">
          <span>Web 命令</span>
          <button class="icon-btn tiny" @click="helpOpen = false">
            <Icon name="x" :size="15" />
          </button>
        </div>
        <p class="popover-note">
          这些命令由 Web 原生处理，不会发送给 CLI，也不会产生 <code>&lt;synthetic&gt;</code> 对话。
          其他 <code>/命令</code> 和 Skill 仍交给 Claude Code 执行。
        </p>
        <div class="help-list">
          <div v-for="command in webCommands" :key="command.name" class="help-item">
            <code>{{ command.usage }}</code>
            <span>{{ command.description }}</span>
          </div>
        </div>
        <p class="popover-note">输入 <code>/</code> 浏览全部命令，输入 <code>@</code> 引用文件。</p>
      </div>
    </div>
  </AppShell>
</template>
