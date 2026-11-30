import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { TranscriptStore } from '../server/src/transcript.ts';
import type { UiEvent, UiEventInput } from '../server/src/types.ts';

const dirs: string[] = [];

function tempStore(): TranscriptStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-web-transcript-'));
  dirs.push(dir);
  return new TranscriptStore(dir);
}

after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function event(index: number): UiEventInput {
  if (index % 10 === 0) {
    return { type: 'assistant.delta', messageId: `m${Math.floor(index / 10)}`, text: 'token' };
  }
  if (index % 10 === 1) {
    return { type: 'user.message', id: `u${index}`, text: `用户 ${index} 你好 😀` };
  }
  if (index % 10 === 2) {
    return {
      type: 'assistant.message',
      messageId: `m${Math.floor(index / 10)}`,
      blocks: [{ type: 'text', text: `回复 ${index} ✅` }],
    };
  }
  return { type: 'tool.result', toolUseId: `t${index}`, content: `结果 ${index}` };
}

function reference(
  events: UiEvent[],
  options: { after?: number; before?: number; limit?: number; tail?: boolean; compact?: boolean },
): UiEvent[] {
  const afterSeq = options.after ?? 0;
  const beforeSeq = options.before ?? Number.MAX_SAFE_INTEGER;
  const limit = options.limit ?? 50_000;
  const out = events.filter(
    (item) =>
      item.seq > afterSeq &&
      item.seq < beforeSeq &&
      !(options.compact && item.type === 'assistant.delta'),
  );
  return options.tail ? out.slice(-limit) : out.slice(0, limit);
}

test('readWindow matches forward semantics for every pagination shape', () => {
  const store = tempStore();
  const events = store.appendMany(
    's1',
    Array.from({ length: 600 }, (_, index) => event(index)),
  );
  const lastSeq = events.at(-1)?.seq ?? 0;
  const firstRenderable = events.find((item) => item.type !== 'assistant.delta')?.seq ?? 1;

  const cases: Array<{
    name: string;
    options: { after?: number; before?: number; limit?: number; tail?: boolean; compact?: boolean };
  }> = [
    { name: 'latest compact page', options: { tail: true, compact: true, limit: 240 } },
    { name: 'latest full page', options: { tail: true, compact: false, limit: 50 } },
    { name: 'latest compact before', options: { before: 400, tail: true, compact: true, limit: 20 } },
    { name: 'empty page', options: { tail: true, compact: true, limit: 1 } },
    { name: 'oldest window (after=0)', options: { after: 0, limit: 30 } },
    { name: 'after near end', options: { after: lastSeq - 30, limit: 100 } },
    { name: 'after near end over limit', options: { after: lastSeq - 30, limit: 10 } },
    { name: 'after mid', options: { after: firstRenderable, limit: 80 } },
    { name: 'tail with after', options: { after: lastSeq - 80, tail: true, limit: 20 } },
    { name: 'tail compact with after', options: { after: lastSeq - 80, tail: true, compact: true, limit: 20 } },
  ];

  for (const item of cases) {
    assert.deepEqual(
      store.readWindow('s1', item.options).map((event) => event.seq),
      reference(events, item.options).map((event) => event.seq),
      item.name,
    );
  }
});

test('lastSeq ignores a torn trailing line and reads backwards', () => {
  const store = tempStore();
  const events = store.appendMany('s1', Array.from({ length: 120 }, (_, index) => event(index)));
  const last = events.at(-1)?.seq ?? 0;
  fs.appendFileSync(store.file('s1'), '{"type":"user.message","seq":999999,', { mode: 0o600 });

  const fresh = new TranscriptStore(path.dirname(store.file('s1')));
  assert.equal(fresh.last('s1'), last);
  assert.equal(
    fresh.readWindow('s1', { tail: true, compact: true, limit: 3 }).at(-1)?.seq,
    last,
  );
});

test('UTF-8 text crossing a 1 MB chunk boundary survives the reverse reader', () => {
  const store = tempStore();
  const long = '汉😀'.repeat(400_000); // deliberately larger than one read chunk
  const events = store.appendMany('s1', [
    { type: 'user.message', id: 'u-big', text: long },
    { type: 'assistant.message', messageId: 'm-big', blocks: [{ type: 'text', text: 'ok ✅' }] },
  ]);
  const page = store.readWindow('s1', { tail: true, compact: true, limit: 2 });
  assert.equal(page.length, 2);
  assert.equal(page[0].seq, events[0].seq);
  assert.equal(page[0].type, 'user.message');
  if (page[0].type === 'user.message') assert.equal(page[0].text, long);
  assert.equal(page[1].type, 'assistant.message');
});

test('appendMany can preserve fork timestamps', () => {
  const store = tempStore();
  const ts = Date.parse('2026-01-02T03:04:05.000Z');
  const [first, second] = store.appendMany(
    's1',
    [
      { type: 'user.message', id: 'u1', text: 'hi', ts } as UiEventInput,
      { type: 'assistant.message', messageId: 'm1', blocks: [], ts: ts + 5 } as UiEventInput,
    ],
    { preserveTs: true },
  );
  assert.equal(first.ts, ts);
  assert.equal(second.ts, ts + 5);
  const fresh = new TranscriptStore(path.dirname(store.file('s1')));
  assert.equal(fresh.last('s1'), 2);
});

test('empty transcript reads are safe', () => {
  const store = tempStore();
  assert.deepEqual(store.readWindow('missing', { tail: true, compact: true, limit: 10 }), []);
  assert.equal(store.last('missing'), 0);
  assert.equal(store.exists('missing'), false);
});
