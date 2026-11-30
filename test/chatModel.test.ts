import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChatItems, ChatAccumulator, type ChatItem } from '../web/src/chatModel.ts';
import type { UiEvent } from '../web/src/types.ts';

function event(seq: number, value: Record<string, unknown>): UiEvent {
  return { ...value, seq, ts: 1000 + seq } as UiEvent;
}

function normalize(items: ChatItem[]): unknown[] {
  return items.map((item) => {
    if (item.kind === 'assistant') {
      return {
        ...item,
        toolResults: [...item.toolResults.entries()].sort(([a], [b]) => a.localeCompare(b)),
      };
    }
    return item;
  });
}

test('incremental accumulator matches the batch builder', () => {
  const events: UiEvent[] = [
    event(1, { type: 'user.message', id: 'u1', text: 'hello' }),
    event(2, { type: 'assistant.delta', messageId: 'm1', kind: 'text', text: 'hel' }),
    event(3, { type: 'assistant.delta', messageId: 'm1', kind: 'text', text: 'lo' }),
    event(4, { type: 'assistant.message', messageId: 'm1', blocks: [{ type: 'text', text: 'hello' }], final: true }),
    event(5, { type: 'tool.result', toolUseId: 't1', content: 'file' }),
    event(6, { type: 'assistant.message', messageId: 'm2', blocks: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }], final: true }),
    event(7, { type: 'turn.result', isError: false, durationMs: 12 }),
    event(8, { type: 'session.status', status: 'idle' }),
    event(9, { type: 'notice', level: 'info', text: 'done' }),
    event(10, { type: 'user.message', id: 'u2', text: 'second' }),
    event(11, { type: 'user.message.delivered', id: 'u2' }),
    event(12, { type: 'assistant.delta', messageId: 'm3', kind: 'thinking', text: 'think' }),
    event(13, { type: 'turn.result', isError: true }),
  ];

  const batch = normalize(buildChatItems(events));
  const acc = new ChatAccumulator();
  for (const item of events) {
    acc.apply(item);
    const live = normalize(acc.visibleItems());
    assert.deepEqual(live, normalize(buildChatItems(events.slice(0, item.seq))));
  }
  acc.finalize();
  assert.deepEqual(normalize(acc.visibleItems()), batch);
});

test('empty assistant placeholders are hidden until content arrives', () => {
  const acc = new ChatAccumulator();
  acc.apply(event(1, { type: 'user.message', id: 'u1', text: 'q' }));
  acc.apply(event(2, { type: 'assistant.delta', messageId: 'm1', kind: 'text', text: '' }));
  assert.equal(acc.visibleItems().length, 1);
  acc.apply(event(3, { type: 'assistant.delta', messageId: 'm1', kind: 'text', text: 'a' }));
  assert.equal(acc.visibleItems().length, 2);
  acc.apply(event(4, { type: 'turn.result', isError: false }));
  const assistant = acc.visibleItems().find((item) => item.kind === 'assistant');
  assert.equal(assistant?.kind === 'assistant' && assistant.final, true);
});
