import type { UiEvent } from './types.js';

export interface CompactionSummary {
  beforeBytes: number;
  afterBytes: number;
  totalEvents: number;
  keptEvents: number;
  droppedDeltas: number;
  keptDeltas: number;
  invalidLines: number;
}

export interface CompactionResult {
  text: string;
  summary: CompactionSummary;
}

/**
 * Remove token deltas that a later final assistant.message supersedes. Deltas
 * from interrupted turns are kept, so a partial answer is not silently lost.
 * Lines that are not valid UI events are preserved verbatim.
 */
export function compactTranscriptText(raw: string): CompactionResult {
  const lines = raw.split('\n');
  const finalMessages = new Set<string>();
  const parsed = new Map<number, UiEvent>();
  let invalidLines = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    try {
      const event = JSON.parse(line) as UiEvent;
      if (!event || typeof event.seq !== 'number' || typeof event.type !== 'string') {
        invalidLines += 1;
        continue;
      }
      parsed.set(i, event);
      if (
        event.type === 'assistant.message' &&
        event.final === true &&
        typeof event.messageId === 'string'
      ) {
        finalMessages.add(event.messageId);
      }
    } catch {
      invalidLines += 1;
    }
  }

  const kept: string[] = [];
  let droppedDeltas = 0;
  let keptDeltas = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const event = parsed.get(i);
    if (!event) {
      // Keep raw lines we do not understand; compaction must not discard data.
      kept.push(line);
      continue;
    }
    if (event.type !== 'assistant.delta') {
      kept.push(line);
      continue;
    }
    if (typeof event.messageId === 'string' && finalMessages.has(event.messageId)) {
      droppedDeltas += 1;
      continue;
    }
    keptDeltas += 1;
    kept.push(line);
  }

  const text = kept.length > 0 ? `${kept.join('\n')}\n` : '';
  return {
    text,
    summary: {
      beforeBytes: Buffer.byteLength(raw),
      afterBytes: Buffer.byteLength(text),
      totalEvents: parsed.size,
      keptEvents: kept.length,
      droppedDeltas,
      keptDeltas,
      invalidLines,
    },
  };
}
