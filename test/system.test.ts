import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveClaudeBin } from '../server/src/config.ts';
import { buildRestartPlan } from '../server/src/system.ts';

test('restart plan honours RESTART_COMMAND', () => {
  const plan = buildRestartPlan({
    command: 'systemctl --user restart claude-web',
    delayMs: 2_000,
    serviceName: 'claude-web.service',
  });
  assert.equal(plan.mode, 'command');
  assert.equal(plan.command, '/bin/sh');
  assert.deepEqual(plan.args, ['-c', 'systemctl --user restart claude-web']);
  assert.equal(plan.service, 'claude-web.service');
  assert.equal(plan.delaySeconds, 2);
});

test('restart plan uses a transient systemd unit outside the service cgroup', () => {
  const plan = buildRestartPlan({
    command: '',
    scope: 'user',
    serviceName: 'claude-web.service',
    delayMs: 1_500,
    pathEnv: '/usr/bin:/bin',
    now: 123,
  });
  assert.equal(plan.mode, 'systemd');
  assert.equal(plan.command, '/usr/bin/systemd-run');
  assert.ok(plan.args.includes('--user'));
  assert.ok(plan.args.includes('--collect'));
  assert.ok(plan.args.includes('--no-block'));
  assert.ok(plan.args.includes('--unit=claude-web-restart-123'));
  assert.equal(plan.args.at(-1), 'sleep 2; systemctl --user restart claude-web.service');
});

test('claude binary resolution prefers a configured working executable', () => {
  const found = resolveClaudeBin({
    configured: '/opt/claude/bin/claude',
    pathEnv: '/usr/bin:/bin',
    homeDir: '/home/tester',
    isExecutable: (file) => file === '/opt/claude/bin/claude' || file === '/usr/bin/claude',
    probe: () => true,
  });
  assert.equal(found, '/opt/claude/bin/claude');
});

test('claude binary resolution falls back when CLAUDE_BIN is stale', () => {
  const found = resolveClaudeBin({
    configured: '/root/.nvm/versions/node/v24/bin/claude',
    pathEnv: '/usr/local/bin:/usr/bin:/bin',
    homeDir: '/home/tester',
    isExecutable: (file) => file === '/usr/local/bin/claude',
    probe: () => true,
  });
  assert.equal(found, '/usr/local/bin/claude');
});

test('claude binary resolution rejects an executable that cannot report a version', () => {
  const found = resolveClaudeBin({
    configured: '/opt/broken/claude',
    pathEnv: '/usr/bin:/bin',
    homeDir: '/home/tester',
    isExecutable: (file) => file === '/opt/broken/claude' || file === '/usr/bin/claude',
    probe: (file) => file === '/usr/bin/claude',
  });
  assert.equal(found, '/usr/bin/claude');
});

test('claude binary resolution returns undefined when nothing works', () => {
  const found = resolveClaudeBin({
    configured: '/missing/claude',
    pathEnv: '/usr/bin:/bin',
    homeDir: '/home/tester',
    isExecutable: () => false,
    probe: () => false,
  });
  assert.equal(found, undefined);
});
