import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readClaudeModelSettings } from '../server/src/claudeSettings.ts';

const keys = [
  'HOME',
  'CLAUDE_CONFIG_DIR',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_CUSTOM_MODEL_OPTION',
  'ANTHROPIC_CUSTOM_MODEL_OPTION_NAME',
  'ANTHROPIC_BASE_URL',
];
const saved: Record<string, string | undefined> = {};
let root = '';
let home = '';
let workspace = '';

function write(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

before(() => {
  for (const key of keys) saved[key] = process.env[key];
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-settings-'));
  home = path.join(root, 'home');
  workspace = path.join(root, 'workspace');
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.mkdirSync(workspace, { recursive: true });
  process.env.HOME = home;
  process.env.CLAUDE_CONFIG_DIR = path.join(home, '.claude');
  for (const key of keys) {
    if (key !== 'HOME' && key !== 'CLAUDE_CONFIG_DIR') delete process.env[key];
  }
});

after(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test('top-level model resolves through ANTHROPIC_DEFAULT_*_MODEL', () => {
  write(path.join(home, '.claude', 'settings.json'), {
    model: 'haiku',
    env: {
      ANTHROPIC_MODEL: 'provider-default',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'haiku-target',
    },
  });
  const settings = readClaudeModelSettings();
  assert.equal(settings.configured, 'haiku');
  assert.equal(settings.resolved, 'haiku-target');
  assert.equal(settings.envModel, 'provider-default');
  assert.equal(settings.source, 'user');
});

test('project and local settings override the user model', () => {
  write(path.join(workspace, '.claude', 'settings.json'), {
    model: 'sonnet',
    env: { ANTHROPIC_DEFAULT_SONNET_MODEL: 'project-sonnet' },
  });
  assert.equal(readClaudeModelSettings(workspace).resolved, 'project-sonnet');
  assert.equal(readClaudeModelSettings(workspace).source, 'project');

  write(path.join(workspace, '.claude', 'settings.local.json'), {
    model: 'opus',
    env: { ANTHROPIC_DEFAULT_OPUS_MODEL: 'local-opus' },
  });
  const local = readClaudeModelSettings(workspace);
  assert.equal(local.configured, 'opus');
  assert.equal(local.resolved, 'local-opus');
  assert.equal(local.source, 'local');
});

test('full model IDs pass through; default falls back to ANTHROPIC_MODEL', () => {
  write(path.join(workspace, '.claude', 'settings.local.json'), { model: 'vendor/model-x' });
  assert.equal(readClaudeModelSettings(workspace).resolved, 'vendor/model-x');
  write(path.join(workspace, '.claude', 'settings.local.json'), { model: 'default' });
  assert.equal(readClaudeModelSettings(workspace).resolved, 'provider-default');
});

test('no configured model falls back to env and then none', () => {
  fs.rmSync(path.join(workspace, '.claude', 'settings.local.json'), { force: true });
  fs.rmSync(path.join(workspace, '.claude', 'settings.json'), { force: true });
  fs.rmSync(path.join(home, '.claude', 'settings.json'), { force: true });
  const fallback = readClaudeModelSettings(workspace);
  assert.equal(fallback.configured, '');
  assert.equal(fallback.source, 'none');
  assert.equal(fallback.resolved, '');
});
