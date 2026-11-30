export type DeltaKind = 'text' | 'thinking';

export interface DeltaBatch {
  messageId: string;
  index: number;
  kind: DeltaKind;
  text: string;
}

export interface DeltaBatcherOptions {
  /** Coalesce at most one event per message/kind per window. */
  flushMs: number;
  /** Flush early when a single buffer grows past this many characters. */
  maxChars?: number;
  emit: (batch: DeltaBatch) => void;
}

const KEY_SEPARATOR = '\u0000';

/**
 * Coalesces token-level assistant deltas before they are written to the
 * transcript. The final assistant.message still contains the full content, so
 * larger delta chunks lose no information while cutting transcript writes and
 * WebSocket frames by an order of magnitude.
 */
export class DeltaBatcher {
  private readonly buffers = new Map<string, DeltaBatch>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly options: DeltaBatcherOptions) {}

  private key(messageId: string, kind: DeltaKind): string {
    return `${messageId}${KEY_SEPARATOR}${kind}`;
  }

  push(messageId: string, index: number, kind: DeltaKind, text: string): void {
    if (!text) return;
    const key = this.key(messageId, kind);
    let batch = this.buffers.get(key);
    if (!batch) {
      batch = { messageId, index, kind, text: '' };
      this.buffers.set(key, batch);
    }
    batch.text += text;
    batch.index = index;

    if (batch.text.length >= (this.options.maxChars ?? 4096)) {
      this.flush(key);
      return;
    }
    if (this.timers.has(key)) return;
    const timer = setTimeout(() => {
      this.timers.delete(key);
      this.flush(key);
    }, Math.max(1, this.options.flushMs));
    timer.unref?.();
    this.timers.set(key, timer);
  }

  /** Emit every buffered delta for a message before its final message. */
  flushFor(messageId: string): void {
    this.flush(this.key(messageId, 'text'));
    this.flush(this.key(messageId, 'thinking'));
  }

  flushAll(): void {
    for (const key of [...this.buffers.keys()]) this.flush(key);
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  /** Drop buffers without emitting; used only after a hard shutdown. */
  clear(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.buffers.clear();
  }

  private flush(key: string): void {
    const timer = this.timers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
    const batch = this.buffers.get(key);
    if (!batch) return;
    this.buffers.delete(key);
    if (batch.text) this.options.emit(batch);
  }
}
