import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactTranscriptText } from '../server/src/transcriptCompaction.ts';

function line(event: Record<string, unknown>): string {
  return JSON.stringify(event);
}

test('drops deltas superseded by a final assistant message', () => {
  const raw = [
    line({ type: 'user.message', id: 'u1', text: 'hi', seq: 1, ts: 1 }),
    line({ type: 'assistant.delta', messageId: 'm1', kind: 'text', text: 'a', seq: 2, ts: 2 }),
    line({ type: 'assistant.delta', messageId: 'm1', kind: 'text', text: 'b', seq: 3, ts: 3 }),
    line({ type: 'assistant.message', messageId: 'm1', blocks: [{ type: 'text', text: 'ab' }], final: true, seq: 4, ts: 4 }),
    line({ type: 'assistant.delta', messageId: 'm2', kind: 'text', text: 'partial', seq: 5, ts: 5 }),
    line({ type: 'turn.result', isError: false, seq: 6, ts: 6 }),
  ].join('\n');
  const { text, summary } = compactTranscriptText(`${raw}\n`);
  assert.equal(summary.droppedDeltas, 2);
  assert.equal(summary.keptDeltas, 1);
  assert.match(text, /partial/);
  assert.doesNotMatch(text, /"text":"a"/);
  const kept = text.trim().split('\n').map((item) => JSON.parse(item));
  assert.deepEqual(
    kept.map((event) => event.seq),
    [1, 4, 5, 6],
  );
  assert.ok(summary.afterBytes < summary.beforeBytes);
});

test('preserves unknown lines and does not treat non-final messages as settled', () => {
  const raw = [
    'not-json',
    line({ type: 'assistant.delta', messageId: 'm1', kind: 'text', text: 'x', seq: 1, ts: 1 }),
    line({ type: 'assistant.message', messageId: 'm1', blocks: [], final: false, seq: 2, ts: 2 }),
  ].join('\n');
  const { text, summary } = compactTranscriptText(`${raw}\n`);
  assert.equal(summary.invalidLines, 1);
  assert.equal(summary.droppedDeltas, 0);
  assert.match(text, /not-json/);
  assert.match(text, /"text":"x"/);
});
