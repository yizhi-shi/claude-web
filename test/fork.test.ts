import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function writeClaudeSession(
  claudeDir: string,
  cwd: string,
  sessionId: string,
  users: Array<{ uuid: string; text: string }>,
): string {
  const projectDir = path.join(claudeDir, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(projectDir, { recursive: true });
  const base = {
    isSidechain: false,
    userType: 'external',
    entrypoint: 'cli',
    cwd,
    sessionId,
    version: '2.1.330',
    gitBranch: '',
  };
  const rows: Array<Record<string, unknown>> = [];
  let parentUuid: string | null = null;
  for (const [index, user] of users.entries()) {
    rows.push({
      ...base,
      parentUuid,
      type: 'user',
      promptId: `p${index + 1}`,
      message: { role: 'user', content: [{ type: 'text', text: user.text }] },
      uuid: user.uuid,
      timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, index * 2)).toISOString(),
      permissionMode: 'default',
    });
    const assistantUuid = crypto.randomUUID();
    rows.push({
      ...base,
      parentUuid: user.uuid,
      type: 'assistant',
      message: {
        id: `msg_${index + 1}`,
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: `answer ${index + 1}` }],
        model: 'test-model',
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: {},
      },
      uuid: assistantUuid,
      timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, index * 2 + 1)).toISOString(),
    });
    parentUuid = assistantUuid;
  }
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  fs.writeFileSync(file, rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
  return file;
}

test('forkSession copies visible history, attachments and tool images', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-web-fork-'));
  const dataDir = path.join(root, 'data');
  const workspace = path.join(root, 'workspace');
  const home = path.join(root, 'home');
  const claudeDir = path.join(home, '.claude');
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(claudeDir, { recursive: true });

  process.env.HOME = home;
  process.env.CLAUDE_CONFIG_DIR = claudeDir;
  process.env.DATA_DIR = dataDir;
  process.env.ALLOWED_ROOTS = workspace;
  process.env.DEFAULT_WORKSPACE = workspace;

  const { SessionManager } = await import('../server/src/manager.ts');
  const { SessionIndex } = await import('../server/src/sessionIndex.ts');
  const { TranscriptStore } = await import('../server/src/transcript.ts');
  const { AttachmentStore } = await import('../server/src/attachments.ts');
  const { ToolImageStore } = await import('../server/src/toolImages.ts');
  const { HttpError, nowIso } = await import('../server/src/util.ts');

  try {
    const index = new SessionIndex(dataDir);
    const transcript = new TranscriptStore(path.join(dataDir, 'transcripts'));
    const attachments = new AttachmentStore(path.join(dataDir, 'attachments'));
    const toolImages = new ToolImageStore(path.join(dataDir, 'tool-images'));
    const manager = new SessionManager(index, transcript, attachments, toolImages);

    const sourceId = 'fork-source';
    const claudeId = crypto.randomUUID();
    const firstUser = crypto.randomUUID();
    const secondUser = crypto.randomUUID();
    writeClaudeSession(claudeDir, workspace, claudeId, [
      { uuid: firstUser, text: 'first question' },
      { uuid: secondUser, text: 'second question' },
    ]);
    index.upsert({
      id: sourceId,
      claudeSessionId: claudeId,
      cwd: workspace,
      title: 'Source',
      model: 'test-model',
      permissionMode: 'default',
      createdAt: nowIso(),
      updatedAt: nowIso(),
      status: 'idle',
    });

    const attachment = attachments.save(sourceId, {
      name: 'pixel.png',
      mimeType: 'image/png',
      dataBase64: PNG_BASE64,
    });
    const [toolImage] = toolImages.saveFromContent(sourceId, [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG_BASE64 } },
    ]);
    assert.ok(toolImage);

    const sourceEvents = transcript.appendMany(sourceId, [
      {
        type: 'user.message',
        id: firstUser,
        text: 'first question',
        attachments: [attachment],
      },
      { type: 'assistant.delta', messageId: 'm1', text: 'answer' },
      { type: 'assistant.message', messageId: 'm1', blocks: [{ type: 'text', text: 'answer 1' }] },
      { type: 'tool.result', toolUseId: 'tool-1', content: 'image', images: [toolImage] },
      { type: 'user.message', id: secondUser, text: 'second question' },
      { type: 'assistant.message', messageId: 'm2', blocks: [{ type: 'text', text: 'answer 2' }] },
    ]);

    const full = await manager.forkSession(sourceId);
    assert.equal(full.title, 'Source (fork)');
    assert.equal(full.cwd, workspace);
    assert.equal(full.model, 'test-model');
    assert.equal(full.permissionMode, 'default');
    assert.ok(full.claudeSessionId);
    assert.notEqual(full.claudeSessionId, claudeId);
    assert.ok(index.get(full.id));

    const forkDir = path.join(claudeDir, 'projects', workspace.replace(/[^A-Za-z0-9]/g, '-'));
    assert.equal(fs.existsSync(path.join(forkDir, `${full.claudeSessionId}.jsonl`)), true);

    const fullHistory = transcript.readWindow(full.id, { tail: true, limit: 1000, compact: true });
    assert.deepEqual(
      fullHistory.map((event) => event.type),
      sourceEvents.filter((event) => event.type !== 'assistant.delta').map((event) => event.type),
    );
    assert.deepEqual(
      fullHistory.map((event) => event.ts),
      sourceEvents.filter((event) => event.type !== 'assistant.delta').map((event) => event.ts),
    );
    assert.equal(fullHistory[0].seq, 1);
    assert.equal(attachments.read(full.id, attachment.id).meta.name, 'pixel.png');
    assert.equal(toolImages.read(full.id, toolImage.id).meta.name, toolImage.name);

    const partial = await manager.forkSession(sourceId, firstUser);
    const partialHistory = transcript.readWindow(partial.id, {
      tail: true,
      limit: 1000,
      compact: true,
    });
    const last = partialHistory.at(-1);
    assert.equal(partialHistory.length, 1);
    assert.equal(last?.type, 'user.message');
    if (last?.type === 'user.message') {
      assert.equal(last.id, firstUser);
      assert.deepEqual(last.attachments?.map((item) => item.id), [attachment.id]);
    }
    assert.equal(attachments.read(partial.id, attachment.id).meta.name, 'pixel.png');

    await assert.rejects(
      () => manager.forkSession(sourceId, crypto.randomUUID()),
      (error: unknown) => error instanceof HttpError && error.statusCode === 404,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
