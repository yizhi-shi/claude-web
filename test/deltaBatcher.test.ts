import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { DeltaBatcher, type DeltaBatch } from '../server/src/deltaBatcher.ts';

function makeBatcher(flushMs = 10, maxChars = 4096): { batcher: DeltaBatcher; out: DeltaBatch[] } {
  const out: DeltaBatch[] = [];
  return {
    out,
    batcher: new DeltaBatcher({ flushMs, maxChars, emit: (batch) => out.push(batch) }),
  };
}

test('coalesces token deltas into one event per window', async () => {
  const { batcher, out } = makeBatcher();
  batcher.push('m1', 0, 'text', '你');
  batcher.push('m1', 1, 'text', '好');
  assert.equal(out.length, 0);
  await sleep(40);
  assert.deepEqual(out, [{ messageId: 'm1', index: 1, kind: 'text', text: '你好' }]);
  batcher.clear();
});

test('flushes early at the character cap', () => {
  const { batcher, out } = makeBatcher(10, 5);
  batcher.push('m1', 0, 'text', '12345');
  assert.equal(out.length, 1);
  assert.equal(out[0].text, '12345');
  batcher.clear();
});

test('text and thinking stay separate; flushFor emits before the final message', () => {
  const { batcher, out } = makeBatcher(10_000);
  batcher.push('m1', 0, 'text', 'text');
  batcher.push('m1', 0, 'thinking', 'think');
  batcher.flushFor('m1');
  assert.deepEqual(
    out.map((batch) => [batch.kind, batch.text]),
    [
      ['text', 'text'],
      ['thinking', 'think'],
    ],
  );
  assert.equal(batcher.flushFor('m1'), undefined);
  batcher.clear();
});

test('flushAll emits every pending message and clears timers', async () => {
  const { batcher, out } = makeBatcher();
  batcher.push('m1', 0, 'text', 'a');
  batcher.push('m2', 0, 'text', 'b');
  batcher.flushAll();
  assert.equal(out.length, 2);
  await sleep(25);
  assert.equal(out.length, 2);
  batcher.clear();
});
