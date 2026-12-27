import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ModelSettingSource = 'local' | 'project' | 'user' | 'env' | 'none';

export interface ClaudeModelAlias {
  /** Lower-case alias the CLI understands (haiku, sonnet, opus, …). */
  alias: string;
  /** Model ID or router alias from ANTHROPIC_DEFAULT_<ALIAS>_MODEL. */
  model: string;
  /** Display name from ANTHROPIC_DEFAULT_<ALIAS>_MODEL_NAME, if configured. */
  name: string;
  /** Description from ANTHROPIC_DEFAULT_<ALIAS>_MODEL_DESCRIPTION, if configured. */
  description: string;
}

export interface ClaudeModelSettings {
  /** Raw top-level `model` from the highest-precedence settings file. */
  configured: string;
  /** The model ID an alias resolves to through ANTHROPIC_DEFAULT_*_MODEL. */
  resolved: string;
  /** ANTHROPIC_MODEL, the provider fallback when no top-level model is set. */
  envModel: string;
  source: ModelSettingSource;
  /** Every ANTHROPIC_DEFAULT_<ALIAS>_MODEL mapping, keyed by lower-case alias. */
  aliases: Record<string, string>;
  /** The same mappings with their display name and description, in settings order. */
  aliasList: ClaudeModelAlias[];
  custom: string;
  customName: string;
  customDescription: string;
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

const ALIAS_MODEL = /^ANTHROPIC_DEFAULT_([A-Z0-9_]+)_MODEL$/;
const ALIAS_MODEL_NAME = /^ANTHROPIC_DEFAULT_([A-Z0-9_]+)_MODEL_NAME$/;
const ALIAS_MODEL_DESCRIPTION = /^ANTHROPIC_DEFAULT_([A-Z0-9_]+)_MODEL_DESCRIPTION$/;

function resolveAlias(raw: string, env: Record<string, string>): string {
  const alias = raw.replace(/\[1m\]$/i, '').toLowerCase();
  if (!/^[a-z][a-z0-9_-]*$/.test(alias)) return raw;
  return env[`ANTHROPIC_DEFAULT_${alias.toUpperCase()}_MODEL`] || raw;
}

/**
 * Collect every ANTHROPIC_DEFAULT_<ALIAS>_MODEL entry plus its optional
 * _NAME / _DESCRIPTION companions. Nothing is hard-coded: whatever aliases the
 * settings file maps are exactly the ones the model panel offers.
 */
function collectAliases(env: Record<string, string>): ClaudeModelAlias[] {
  const byAlias = new Map<string, ClaudeModelAlias>();
  for (const [key, value] of Object.entries(env)) {
    if (!value) continue;
    const entry = (alias: string): ClaudeModelAlias => {
      const lower = alias.toLowerCase();
      let item = byAlias.get(lower);
      if (!item) {
        item = { alias: lower, model: '', name: '', description: '' };
        byAlias.set(lower, item);
      }
      return item;
    };
    const model = key.match(ALIAS_MODEL);
    if (model) {
      entry(model[1]).model = value;
      continue;
    }
    const name = key.match(ALIAS_MODEL_NAME);
    if (name) {
      entry(name[1]).name = value;
      continue;
    }
    const description = key.match(ALIAS_MODEL_DESCRIPTION);
    if (description) entry(description[1]).description = value;
  }
  return [...byAlias.values()].filter((item) => item.model);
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
  // Settings win over the service environment. Aliases are matched generically
  // so a provider can map fable (or any future alias) without a code change.
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || env[key]) continue;
    if (
      key === 'ANTHROPIC_MODEL' ||
      key === 'ANTHROPIC_CUSTOM_MODEL_OPTION' ||
      key === 'ANTHROPIC_CUSTOM_MODEL_OPTION_NAME' ||
      key === 'ANTHROPIC_CUSTOM_MODEL_OPTION_DESCRIPTION' ||
      key === 'ANTHROPIC_BASE_URL' ||
      ALIAS_MODEL.test(key) ||
      ALIAS_MODEL_NAME.test(key) ||
      ALIAS_MODEL_DESCRIPTION.test(key)
    ) {
      env[key] = value.trim();
    }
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
  const aliasList = collectAliases(env);

  return {
    configured,
    resolved,
    envModel,
    source,
    aliases: Object.fromEntries(aliasList.map((item) => [item.alias, item.model])),
    aliasList,
    custom: env.ANTHROPIC_CUSTOM_MODEL_OPTION || '',
    customName: env.ANTHROPIC_CUSTOM_MODEL_OPTION_NAME || '',
    customDescription: env.ANTHROPIC_CUSTOM_MODEL_OPTION_DESCRIPTION || '',
    baseUrl: env.ANTHROPIC_BASE_URL || '',
  };
}
