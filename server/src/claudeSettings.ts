import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ModelSettingSource = 'local' | 'project' | 'user' | 'env' | 'none';

export interface ClaudeModelSettings {
  /** Raw top-level `model` from the highest-precedence settings file. */
  configured: string;
  /** The model ID an alias resolves to through ANTHROPIC_DEFAULT_*_MODEL. */
  resolved: string;
  /** ANTHROPIC_MODEL, the provider fallback when no top-level model is set. */
  envModel: string;
  source: ModelSettingSource;
  custom: string;
  customName: string;
  baseUrl: string;
}

interface SettingsFile {
  model?: unknown;
  env?: Record<string, unknown>;
}

function readSettings(file: string): SettingsFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as SettingsFile) : {};
  } catch {
    return {};
  }
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function mergeEnv(files: SettingsFile[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const file of files) {
    for (const [key, value] of Object.entries(file.env ?? {})) {
      if (typeof value === 'string') env[key] = value.trim();
      else if (value !== null && value !== undefined) env[key] = JSON.stringify(value);
    }
  }
  return env;
}

function resolveAlias(raw: string, env: Record<string, string>): string {
  const alias = raw.replace(/\[1m\]$/i, '').toLowerCase();
  if (alias === 'haiku') return env.ANTHROPIC_DEFAULT_HAIKU_MODEL || raw;
  if (alias === 'sonnet') return env.ANTHROPIC_DEFAULT_SONNET_MODEL || raw;
  if (alias === 'opus') return env.ANTHROPIC_DEFAULT_OPUS_MODEL || raw;
  return raw;
}

/**
 * Read the same user/project/local settings cascade Claude Code uses and derive
 * the model a new session would run. Reading happens on demand so edits to
 * settings.json take effect without restarting the web service.
 *
 * Top-level `model` wins over ANTHROPIC_MODEL here. The runtime must pass that
 * model explicitly to the CLI, because the CLI gives the env var higher
 * precedence than the settings file.
 */
export function readClaudeModelSettings(cwd?: string): ClaudeModelSettings {
  const configDir = process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
  const user = readSettings(path.join(configDir, 'settings.json'));
  const project = cwd
    ? readSettings(path.join(cwd, '.claude', 'settings.json'))
    : ({} as SettingsFile);
  const local = cwd
    ? readSettings(path.join(cwd, '.claude', 'settings.local.json'))
    : ({} as SettingsFile);
  const env = mergeEnv([user, project, local]);
  for (const key of [
    'ANTHROPIC_MODEL',
    'ANTHROPIC_DEFAULT_HAIKU_MODEL',
    'ANTHROPIC_DEFAULT_SONNET_MODEL',
    'ANTHROPIC_DEFAULT_OPUS_MODEL',
    'ANTHROPIC_CUSTOM_MODEL_OPTION',
    'ANTHROPIC_CUSTOM_MODEL_OPTION_NAME',
    'ANTHROPIC_BASE_URL',
  ]) {
    if (!env[key] && process.env[key] !== undefined) env[key] = process.env[key]!.trim();
  }

  let configured = '';
  let source: ModelSettingSource = 'none';
  for (const [file, from] of [
    [local, 'local'],
    [project, 'project'],
    [user, 'user'],
  ] as const) {
    const value = stringValue(file.model);
    if (value) {
      configured = value;
      source = from;
      break;
    }
  }

  const envModel = env.ANTHROPIC_MODEL || '';
  const resolved = configured
    ? configured.toLowerCase() === 'default'
      ? envModel || configured
      : resolveAlias(configured, env)
    : envModel;
  if (!configured && envModel) source = 'env';

  return {
    configured,
    resolved,
    envModel,
    source,
    custom: env.ANTHROPIC_CUSTOM_MODEL_OPTION || '',
    customName: env.ANTHROPIC_CUSTOM_MODEL_OPTION_NAME || '',
    baseUrl: env.ANTHROPIC_BASE_URL || '',
  };
}
