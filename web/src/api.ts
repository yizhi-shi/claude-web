import type {
  AppConfig,
  AttachmentRef,
  ContextUsage,
  DirListing,
  ExtensionsView,
  LoginResponse,
  PermissionDecision,
  PermissionMode,
  ProjectSummary,
  RewindFilesResult,
  SecurityView,
  SessionRuntimeState,
  SessionSummary,
  StoredEvent,
  UpdateJobView,
  UpdateStatusView,
  VoiceConfigView,
  VoiceProviderId,
  VoiceTestResult,
  VoiceTranscribeResult,
  WorkspaceConfigView,
} from './types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly payload?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'claude-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers,
    });
  } catch {
    throw new ApiError(0, '网络连接失败，请检查服务是否在线');
  }
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `请求失败（HTTP ${response.status}）`;
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new CustomEvent('cw:unauthorized'));
    }
    throw new ApiError(response.status, message, payload);
  }
  return payload as T;
}

import type { ThemeMode } from './store';

export interface AuthStatus {
  setupRequired: boolean;
  defaultTheme: ThemeMode;
}

export interface EventsResponse {
  events: StoredEvent[];
  state: SessionRuntimeState;
  lastSeq: number;
  firstSeq: number;
  hasMore: boolean;
}

export const api = {
  authStatus: () => request<AuthStatus>('/api/auth/status'),
  preferences: () => request<{ theme: ThemeMode }>('/api/preferences'),
  updatePreferences: (theme: ThemeMode) =>
    request<{ theme: ThemeMode }>('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify({ theme }),
    }),
  setup: (username: string, password: string) =>
    request<{ user: { username: string } }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  login: (username: string, password: string) =>
    request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  verifyEmail: (challengeId: string, code: string) =>
    request<{ user: { username: string } }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    }),
  resendEmail: (challengeId: string) =>
    request<{
      challengeId: string;
      emailHint: string;
      expiresAt: number;
      resendAfterMs: number;
    }>('/api/auth/resend-email', {
      method: 'POST',
      body: JSON.stringify({ challengeId }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: { username: string } }>('/api/auth/me'),
  changePassword: (current: string, next: string) =>
    request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current, next }),
    }),
  security: () => request<SecurityView>('/api/auth/security'),
  updateSecurity: (payload: {
    enabled?: boolean;
    email?: string;
    currentPassword: string;
  }) =>
    request<SecurityView>('/api/auth/security', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  updateSecurityMail: (payload: {
    host: string;
    port: number;
    security: 'ssl' | 'starttls';
    user: string;
    password?: string;
    from: string;
    fromName: string;
    currentPassword: string;
  }) =>
    request<SecurityView>('/api/auth/security/mail', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testSecurityEmail: (currentPassword: string) =>
    request<{ ok: boolean }>('/api/auth/security/test-email', {
      method: 'POST',
      body: JSON.stringify({ currentPassword }),
    }),

  config: () => request<AppConfig>('/api/config'),
  sessions: (limit = 200) =>
    request<{ sessions: SessionSummary[] }>(`/api/sessions?limit=${limit}`),
  projects: () => request<{ projects: ProjectSummary[] }>('/api/projects/recent'),
  listDirs: (target?: string) =>
    request<DirListing>(`/api/fs/list${target ? `?path=${encodeURIComponent(target)}` : ''}`),
  searchFiles: (cwd: string, q: string, limit = 50) =>
    request<{ files: string[]; truncated: boolean }>(
      `/api/fs/search?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
  mkdir: (parent: string, name: string) =>
    request<{ path: string }>('/api/fs/mkdir', {
      method: 'POST',
      body: JSON.stringify({ parent, name }),
    }),
  workspaces: () => request<WorkspaceConfigView>('/api/workspaces'),
  updateWorkspaces: (payload: { defaultRoot?: string; extraRoots?: string[] }) =>
    request<WorkspaceConfigView>('/api/workspaces', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  updateStatus: () => request<UpdateStatusView>('/api/update/status'),
  updateCheck: () =>
    request<UpdateStatusView>('/api/update/check', { method: 'POST' }),
  updateApply: (payload: { version?: string; force?: boolean }) =>
    request<UpdateJobView>('/api/update/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRollback: () =>
    request<UpdateJobView>('/api/update/rollback', { method: 'POST' }),
  restartService: () =>
    request<{ ok: boolean; mode: string; service: string; delaySeconds: number }>(
      '/api/system/restart',
      { method: 'POST', body: JSON.stringify({ confirm: true }) },
    ),
  createSession: (payload: {
    cwd: string;
    permissionMode?: PermissionMode;
    model?: string;
  }) =>
    request<SessionRuntimeState>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resumeSession: (id: string) =>
    request<SessionRuntimeState>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ resume: id }),
    }),
  session: (id: string) => request<SessionRuntimeState>(`/api/sessions/${encodeURIComponent(id)}`),
  forkSession: (id: string, upToMessageId?: string) =>
    request<SessionRuntimeState>(`/api/sessions/${encodeURIComponent(id)}/fork`, {
      method: 'POST',
      body: JSON.stringify(upToMessageId ? { upToMessageId } : {}),
    }),
  rewindSession: (id: string, userMessageId: string, dryRun = false) =>
    request<RewindFilesResult>(`/api/sessions/${encodeURIComponent(id)}/rewind`, {
      method: 'POST',
      body: JSON.stringify({ userMessageId, dryRun }),
    }),
  renameSession: (id: string, title: string) =>
    request<{ ok: boolean; title?: string }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteSessions: (ids: string[]) =>
    request<{ deleted: string[]; missing: string[] }>('/api/sessions/delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  stopTask: (id: string, taskId: string) =>
    request<{ ok: boolean }>(
      `/api/sessions/${encodeURIComponent(id)}/tasks/${encodeURIComponent(taskId)}/stop`,
      { method: 'POST' },
    ),
  setEffort: (id: string, effort: string | null) =>
    request<{ ok: boolean; effort: string | null }>(
      `/api/sessions/${encodeURIComponent(id)}/effort`,
      { method: 'POST', body: JSON.stringify({ effort }) },
    ),
  events: (
    id: string,
    after = 0,
    options?: { before?: number; limit?: number; tail?: boolean; compact?: boolean },
  ) => {
    const params = new URLSearchParams({ after: String(after) });
    if (options?.before !== undefined) params.set('before', String(options.before));
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.tail) params.set('tail', '1');
    if (options?.compact) params.set('compact', '1');
    return request<EventsResponse>(
      `/api/sessions/${encodeURIComponent(id)}/events?${params.toString()}`,
    );
  },
  contextUsage: (id: string) =>
    request<{ contextUsage?: ContextUsage }>(
      `/api/sessions/${encodeURIComponent(id)}/context`,
    ),
  extensions: (id: string) =>
    request<ExtensionsView>(`/api/sessions/${encodeURIComponent(id)}/extensions`),
  toggleMcp: (id: string, name: string, enabled: boolean) =>
    request<ExtensionsView>(`/api/sessions/${encodeURIComponent(id)}/mcp/toggle`, {
      method: 'POST',
      body: JSON.stringify({ name, enabled }),
    }),
  reconnectMcp: (id: string, name: string) =>
    request<ExtensionsView>(`/api/sessions/${encodeURIComponent(id)}/mcp/reconnect`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  stopSession: (id: string) =>
    request<SessionRuntimeState>(`/api/sessions/${encodeURIComponent(id)}/stop`, {
      method: 'POST',
    }),
  interrupt: (id: string) =>
    request<{ ok: boolean; stopped: boolean }>(
      `/api/sessions/${encodeURIComponent(id)}/interrupt`,
      { method: 'POST' },
    ),
  uploadAttachment: (
    id: string,
    payload: { name: string; mimeType: string; dataBase64: string },
  ) =>
    request<{ attachment: AttachmentRef }>(
      `/api/sessions/${encodeURIComponent(id)}/attachments`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  sendMessage: (id: string, text: string, attachments: string[] = []) =>
    request<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, attachments }),
    }),
  respondPermission: (
    id: string,
    requestId: string,
    decision: PermissionDecision,
    updatedInput?: Record<string, unknown>,
  ) =>
    request<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(id)}/permission`, {
      method: 'POST',
      body: JSON.stringify({ requestId, decision, updatedInput }),
    }),
  respondQuestion: (
    id: string,
    requestId: string,
    answers?: Record<string, string>,
    skipped = false,
  ) =>
    request<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(id)}/question`, {
      method: 'POST',
      body: JSON.stringify({ requestId, answers, skipped }),
    }),
  respondPlan: (id: string, requestId: string, approved: boolean, feedback?: string) =>
    request<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(id)}/plan`, {
      method: 'POST',
      body: JSON.stringify({ requestId, approved, feedback }),
    }),
  setMode: (id: string, mode: PermissionMode) =>
    request<SessionRuntimeState>(`/api/sessions/${encodeURIComponent(id)}/mode`, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),
  setModel: (id: string, model: string) =>
    request<SessionRuntimeState>(`/api/sessions/${encodeURIComponent(id)}/model`, {
      method: 'POST',
      body: JSON.stringify({ model }),
    }),

  voiceConfig: () => request<VoiceConfigView>('/api/voice/config'),
  updateVoiceConfig: (payload: {
    active?: VoiceProviderId;
    providers?: Record<string, Record<string, unknown>>;
  }) =>
    request<VoiceConfigView>('/api/voice/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testVoice: (provider: VoiceProviderId) =>
    request<VoiceTestResult>('/api/voice/test', {
      method: 'POST',
      body: JSON.stringify({ provider }),
    }),
  testVoiceLive: (provider: VoiceProviderId) =>
    request<VoiceTestResult>('/api/voice/live-test', {
      method: 'POST',
      body: JSON.stringify({ provider }),
    }),
  transcribeVoice: (payload: {
    provider?: VoiceProviderId;
    audioBase64: string;
    mimeType: string;
    language?: string;
  }) =>
    request<VoiceTranscribeResult>('/api/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function attachmentUrl(sessionId: string, attachmentId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function toolImageUrl(sessionId: string, imageId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/tool-images/${encodeURIComponent(imageId)}`;
}

export function websocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
