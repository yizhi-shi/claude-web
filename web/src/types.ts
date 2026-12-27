// Mirrors server/src/types.ts. Keep the wire contract in sync.
export type PermissionMode =
  | 'default'
  | 'acceptEdits'
  | 'plan'
  | 'bypassPermissions'
  | 'dontAsk'
  | 'auto';

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type RuntimeStatus = 'idle' | 'running' | 'waiting_permission' | 'stopped' | 'error';

export type PermissionDecision = 'allow_once' | 'allow_session' | 'deny';

export interface ContentBlock {
  type: string;
  text?: string;
  thinking?: string;
  signature?: string;
  id?: string;
  name?: string;
  input?: unknown;
  [key: string]: unknown;
}

export interface AttachmentRef {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'file';
}

/** An image returned by a tool; bytes are fetched from the session endpoint. */
export interface ToolImageRef {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface EmailChallenge {
  challengeId: string;
  emailHint: string;
  expiresAt: number;
  resendAfterMs: number;
}

export interface LoginResponse {
  user?: { username: string };
  twoFactorRequired?: boolean;
  challengeId?: string;
  emailHint?: string;
  expiresAt?: number;
  resendAfterMs?: number;
}

export interface MailSettingsView {
  configured: boolean;
  source: 'file' | 'env' | 'none';
  host: string;
  port: number;
  security: 'ssl' | 'starttls';
  user: string;
  from: string;
  fromName: string;
  hasPassword: boolean;
}

export interface SecurityView {
  email: string;
  emailVerificationEnabled: boolean;
  emailConfigured: boolean;
  smtp: MailSettingsView;
}

export interface TaskView {
  id: string;
  description: string;
  subagentType?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'killed' | 'paused';
  startedAt: number;
  updatedAt: number;
  endTime?: number;
  lastToolName?: string;
  summary?: string;
  error?: string;
  isBackgrounded?: boolean;
  usage?: { totalTokens?: number; toolUses?: number; durationMs?: number };
}

export interface TurnUsageView {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  cacheWrite5mTokens?: number;
  cacheWrite1hTokens?: number;
  totalTokens?: number;
  at?: number;
}

export interface RateLimitView {
  status: 'allowed' | 'allowed_warning' | 'rejected';
  rateLimitType?: string;
  utilization?: number;
  resetsAt?: number;
  overageStatus?: 'allowed' | 'allowed_warning' | 'rejected';
  overageResetsAt?: number;
  isUsingOverage?: boolean;
}

export interface ContextUsage {
  totalTokens?: number;
  maxTokens?: number;
  percentage?: number;
  categories?: { id?: string; name: string; tokens: number }[];
}

export interface McpToolView {
  name: string;
  description?: string;
  readOnly?: boolean;
  destructive?: boolean;
}

export interface McpServerView {
  name: string;
  status: 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled';
  scope?: string;
  source?: string;
  serverName?: string;
  serverVersion?: string;
  error?: string;
  tools: McpToolView[];
}

export interface AgentInfoView {
  name: string;
  description: string;
  model?: string;
}

export interface ExtensionsView {
  available: boolean;
  mcpServers: McpServerView[];
  agents: AgentInfoView[];
  mcpError?: string;
  agentsError?: string;
}

export interface PendingPermissionView {
  requestId: string;
  toolUseId?: string;
  toolName: string;
  input: Record<string, unknown>;
  title?: string;
  description?: string;
  suggestions?: unknown[];
  defaultToNo?: boolean;
  suppressAlwaysAllowRule?: boolean;
  autoModeUnchecked?: true;
  createdAt: number;
}

export interface QuestionOption {
  label: string;
  description: string;
  preview?: string;
}

export interface QuestionItem {
  question: string;
  header: string;
  options: QuestionOption[];
  multiSelect: boolean;
}

export interface PendingQuestionView {
  requestId: string;
  toolUseId?: string;
  questions: QuestionItem[];
  createdAt: number;
}

export interface PendingPlanView {
  requestId: string;
  toolUseId?: string;
  plan: string;
  createdAt: number;
}

export interface SessionRuntimeState {
  id: string;
  claudeSessionId?: string;
  cwd: string;
  title?: string;
  model?: string;
  /** The user's explicit selection; absent means "follow the settings default". */
  modelOverride?: string;
  permissionMode: PermissionMode;
  status: RuntimeStatus;
  statusDetail?: string;
  live: boolean;
  createdAt?: string;
  updatedAt?: string;
  costUsd?: number;
  turnStartedAt?: number;
  currentTool?: { name: string; toolUseId?: string; startedAt: number; elapsedSeconds?: number; detail?: string };
  activeTools?: { name: string; toolUseId?: string; startedAt: number; elapsedSeconds?: number; detail?: string }[];
  tasks: TaskView[];
  rateLimits?: RateLimitView[];
  usage?: TurnUsageView;
  effort?: EffortLevel;
  contextUsage?: ContextUsage;
  pendingPermissions: PendingPermissionView[];
  pendingQuestions?: PendingQuestionView[];
  pendingPlan?: PendingPlanView;
  claudeVersion?: string;
  slashCommandCount?: number;
  skillCount?: number;
  slashCommands?: string[];
  commandDetails?: { name: string; description?: string }[];
  skills?: string[];
  tools?: string[];
}

type EventBase = { seq: number; ts: number };

export type UiEvent =
  | (EventBase & {
      type: 'session.init';
      sessionId: string;
      cwd: string;
      model?: string;
      permissionMode?: string;
      tools?: string[];
      claudeVersion?: string;
      skills?: string[];
      slashCommands?: string[];
    })
  | (EventBase & { type: 'session.status'; status: RuntimeStatus; detail?: string })
  | (EventBase & {
      type: 'session.meta';
      model?: string;
      permissionMode?: PermissionMode;
      costUsd?: number;
    })
  | (EventBase & {
      type: 'user.message';
      id: string;
      text: string;
      attachments?: AttachmentRef[];
      /** True when the message was sent while a turn was already running. */
      queued?: boolean;
    })
  | (EventBase & { type: 'user.message.delivered'; id: string })
  | (EventBase & { type: 'user.message.failed'; id: string; reason?: string })
  /** A message lost to a service shutdown is being re-sent after restart. */
  | (EventBase & { type: 'user.message.retrying'; id: string })
  | (EventBase & {
      type: 'assistant.message';
      messageId: string;
      blocks: ContentBlock[];
      model?: string;
      usage?: unknown;
      final?: boolean;
      parentToolUseId?: string | null;
      agentId?: string;
      error?: string;
    })
  | (EventBase & {
      type: 'assistant.delta';
      messageId: string;
      index: number;
      kind: 'text' | 'thinking';
      text: string;
    })
  | (EventBase & {
      type: 'tool.result';
      toolUseId: string;
      content: string;
      isError?: boolean;
      structured?: unknown;
      images?: ToolImageRef[];
    })
  | (EventBase & {
      type: 'permission.request';
      requestId: string;
      toolUseId?: string;
      toolName: string;
      input: Record<string, unknown>;
      title?: string;
      description?: string;
      suggestions?: unknown[];
      defaultToNo?: boolean;
      suppressAlwaysAllowRule?: boolean;
      autoModeUnchecked?: true;
      createdAt: number;
    })
  | (EventBase & {
      type: 'permission.resolved';
      requestId: string;
      decision: PermissionDecision | 'timeout';
      by?: string;
    })
  | (EventBase & {
      type: 'question.request';
      requestId: string;
      toolUseId?: string;
      questions: QuestionItem[];
      createdAt: number;
    })
  | (EventBase & {
      type: 'question.resolved';
      requestId: string;
      answers?: Record<string, string>;
      skipped?: boolean;
      timedOut?: boolean;
      reason?: string;
    })
  | (EventBase & {
      type: 'plan.request';
      requestId: string;
      toolUseId?: string;
      plan: string;
      createdAt: number;
    })
  | (EventBase & {
      type: 'plan.resolved';
      requestId: string;
      approved: boolean;
      feedback?: string;
      timedOut?: boolean;
      reason?: string;
    })
  | (EventBase & {
      type: 'turn.result';
      subtype?: string;
      isError?: boolean;
      text?: string;
      costUsd?: number;
      durationMs?: number;
      numTurns?: number;
      usage?: unknown;
    })
  | (EventBase & { type: 'notice'; level: 'info' | 'warn' | 'error'; text: string });

export interface SessionSummary {
  id: string;
  claudeSessionId?: string;
  cwd: string;
  title: string;
  createdAt?: string;
  updatedAt: string;
  status?: string;
  live: boolean;
  source: 'web' | 'claude';
  costUsd?: number;
}

export interface DirEntry {
  name: string;
  path: string;
  isGit: boolean;
}

export interface DirListing {
  path: string;
  parent: string | null;
  roots: string[];
  entries: DirEntry[];
}

export interface ProjectSummary {
  cwd: string;
  sessions: number;
  lastUpdated: string;
}

export interface AppConfig {
  username: string;
  versions: {
    cli: string;
    sdk: string;
    vscodeExtension: string;
    node: string;
    claudeWeb: string;
  };
  allowedRoots: string[];
  permissionModes: { value: PermissionMode; label: string }[];
  models: {
    current: string;
    configured: string;
    resolved: string;
    envModel: string;
    source: 'local' | 'project' | 'user' | 'env' | 'none';
    aliases: Record<string, string>;
    aliasList: { alias: string; model: string; name: string; description: string }[];
    custom: string;
    customName: string;
    customDescription: string;
    baseUrl: string;
  };
  defaultPermissionMode: PermissionMode;
  defaultEffort?: EffortLevel | null;
  defaultTheme: 'system' | 'dark' | 'light';
  defaultRoot: string;
  idleMinutes: number;
  permissionTimeoutMinutes: number;
  dataDir: string;
}

export interface WorkspaceConfigView {
  defaultRoot: string;
  allowedRoots: string[];
  envRoots: string[];
  extraRoots: string[];
}

export interface StoredEvent extends UiEvent {}

export type SettingsTab = 'model' | 'permission' | 'extensions' | 'info';

export interface RewindFilesResult {
  canRewind: boolean;
  error?: string;
  filesChanged?: string[];
  insertions?: number;
  deletions?: number;
  skippedLinks?: number;
}

export type UpdateInstallMode = 'release' | 'flat' | 'git' | 'off' | 'unsupported';

export interface UpdateReleaseView {
  version: string;
  channel: string;
  publishedAt?: string;
  notesUrl?: string;
  breaking: boolean;
  minVersion?: string;
  platform: string;
  size: number;
  sha256: string;
  includesNodeModules: boolean;
}

export interface UpdateJobView {
  id?: string;
  action: 'apply' | 'rollback';
  phase: string;
  targetVersion?: string;
  previousVersion?: string;
  progress?: number;
  message?: string;
  error?: string;
  startedAt?: string;
  updatedAt?: string;
  finishedAt?: string;
}

export interface UpdateStatusView {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  installMode: UpdateInstallMode;
  canCheck: boolean;
  canApply: boolean;
  disabledReason?: string;
  channel: string;
  checkedAt: string | null;
  release: UpdateReleaseView | null;
  activeSessions: number;
  job: UpdateJobView | null;
  lastResult: UpdateJobView | null;
}

export type VoiceProviderId = 'gemini' | 'openai' | 'volcengine' | 'browser';

export interface VoiceProviderView {
  enabled: boolean;
  model: string;
  baseUrl: string;
  language: string;
  relayEnabled: boolean;
  relayBaseUrl: string;
  appId: string;
  resourceId: string;
  hasApiKey: boolean;
  apiKeyHint: string;
  hasAccessKey: boolean;
  accessKeyHint: string;
  hasRelayAuth: boolean;
  relayAuthHint: string;
  relayAuthHeader: string;
  liveEnabled: boolean;
  liveMode: 'auto' | 'realtime' | 'segment';
  liveModeResolved: 'realtime' | 'segment' | '';
  liveModel: string;
  liveUrl: string;
  hasLiveProxyToken: boolean;
  liveProxyTokenHint: string;
  liveAvailable: boolean;
  liveDetail: string;
}

export interface VoiceConfigView {
  active: VoiceProviderId;
  providers: Record<VoiceProviderId, VoiceProviderView>;
  builtin: Record<
    VoiceProviderId,
    { label: string; models: string[]; docs: string }
  >;
}

export interface VoiceTestResult {
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export interface VoiceTranscribeResult {
  text: string;
  provider: VoiceProviderId;
  model: string;
  latencyMs: number;
}
