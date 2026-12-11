import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { audit } from './audit.js';
import { config } from './config.js';
import { errorMessage, HttpError } from './util.js';

export interface RestartPlan {
  mode: 'command' | 'systemd';
  command: string;
  args: string[];
  service: string;
  delaySeconds: number;
}

export interface RestartPlanOptions {
  command?: string;
  scope?: 'user' | 'system';
  serviceName?: string;
  delayMs?: number;
  pathEnv?: string;
  now?: number;
}

function findInPath(bin: string, pathEnv: string): string | undefined {
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, bin);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // keep looking
    }
  }
  return undefined;
}

/**
 * Build the command that will restart the web service. The actual restart is
 * delegated to a transient systemd unit (`systemd-run`), because a process
 * inside `claude-web.service` cannot reliably run `systemctl restart` on its
 * own unit: systemd stops the whole cgroup before the command can finish.
 * The transient unit lives outside our cgroup and survives the stop.
 */
export function buildRestartPlan(options: RestartPlanOptions = {}): RestartPlan {
  const command = (options.command ?? config.restartCommand).trim();
  const service = (options.serviceName ?? config.restartServiceName) || 'claude-web.service';
  const delaySeconds = Math.max(1, Math.round((options.delayMs ?? config.restartDelayMs) / 1000));
  if (command) {
    return {
      mode: 'command',
      command: '/bin/sh',
      args: ['-c', command],
      service,
      delaySeconds,
    };
  }
  const scope = options.scope ?? config.restartSystemdScope;
  const scopeFlags = scope === 'user' ? ['--user'] : [];
  const systemdRun = findInPath('systemd-run', options.pathEnv ?? process.env.PATH ?? '') ?? 'systemd-run';
  const restart = ['systemctl', ...scopeFlags, 'restart', service].join(' ');
  const unit = `claude-web-restart-${options.now ?? Date.now()}`;
  return {
    mode: 'systemd',
    command: systemdRun,
    args: [
      ...scopeFlags,
      '--collect',
      '--no-block',
      `--unit=${unit}`,
      '/bin/bash',
      '-c',
      `sleep ${delaySeconds}; ${restart}`,
    ],
    service,
    delaySeconds,
  };
}

/**
 * Schedule a restart and return immediately. The response reaches the browser
 * during the delay, then systemd stops the service and starts it again.
 */
export function scheduleServiceRestart(
  input: { requestedBy?: string; ip?: string } = {},
): RestartPlan {
  const plan = buildRestartPlan();
  if (plan.mode === 'systemd') {
    const scopeFlags = config.restartSystemdScope === 'user' ? ['--user'] : [];
    try {
      execFileSync('systemctl', [...scopeFlags, 'cat', plan.service], {
        timeout: 5_000,
        stdio: 'ignore',
      });
    } catch {
      throw new HttpError(
        409,
        `未找到 systemd 服务 ${plan.service}，请在终端手动重启（可设置 RESTART_SERVICE_NAME）`,
      );
    }
  }
  try {
    const child = spawn(plan.command, plan.args, {
      detached: true,
      stdio: 'ignore',
      env: process.env,
    });
    child.on('error', (error) => {
      // eslint-disable-next-line no-console
      console.error('[claude-web] failed to schedule restart:', error);
    });
    child.unref();
  } catch (error) {
    throw new HttpError(500, `无法调度重启：${errorMessage(error)}`);
  }
  audit(
    'service.restart',
    {
      requestedBy: input.requestedBy,
      mode: plan.mode,
      service: plan.service,
      delaySeconds: plan.delaySeconds,
    },
    input.ip,
  );
  return plan;
}
