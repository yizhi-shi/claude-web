import fs from 'node:fs';
import path from 'node:path';
import type { UiEvent, UiEventInput } from './types.js';

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DELTA_PREFIX = '{"type":"assistant.delta"';
/** Read the tail in 1 MB chunks; big enough to keep syscalls rare, small enough to bound memory. */
const CHUNK_BYTES = 1024 * 1024;

interface AppendOptions {
  /**
   * Keep the event's original timestamp. Forking copies visible history into a
   * new session and should preserve when those messages were actually sent.
   */
  preserveTs?: boolean;
}

function parseEvent(line: string): UiEvent | null {
  try {
    const parsed = JSON.parse(line) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const event = parsed as UiEvent;
    return typeof event.seq === 'number' ? event : null;
  } catch {
    // A torn last line or a line being appended concurrently is not a reason
    // to fail the whole history request.
    return null;
  }
}

export class TranscriptStore {
  private lastSeq = new Map<string, number>();

  constructor(private readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  private assertId(id: string): string {
    if (!ID_RE.test(id)) throw new Error(`invalid session id: ${id}`);
    return id;
  }

  file(id: string): string {
    return path.join(this.dir, `${this.assertId(id)}.jsonl`);
  }

  exists(id: string): boolean {
    try {
      return fs.statSync(this.file(id)).size > 0;
    } catch {
      return false;
    }
  }

  /**
   * Yield complete lines from the end of the file. Chunks are split on raw
   * newline bytes, so a multi-byte UTF-8 character that crosses a chunk
   * boundary is never decoded in two halves.
   */
  private *iterateLinesBackwards(id: string): Generator<string> {
    let fd: number;
    try {
      fd = fs.openSync(this.file(id), 'r');
    } catch {
      return;
    }
    try {
      const size = fs.fstatSync(fd).size;
      let pos = size;
      let carry = Buffer.alloc(0);
      while (pos > 0) {
        const start = Math.max(0, pos - CHUNK_BYTES);
        const length = pos - start;
        const buffer = Buffer.allocUnsafe(length);
        fs.readSync(fd, buffer, 0, length, start);
        const joined = carry.length > 0 ? Buffer.concat([buffer, carry]) : buffer;

        let lineEnd = joined.length;
        for (let i = joined.length - 1; i >= 0; i -= 1) {
          if (joined[i] !== 0x0a) continue;
          if (lineEnd > i + 1) yield joined.subarray(i + 1, lineEnd).toString('utf8');
          lineEnd = i;
        }

        if (start === 0) {
          if (lineEnd > 0) yield joined.subarray(0, lineEnd).toString('utf8');
          carry = Buffer.alloc(0);
        } else {
          // The bytes before the first newline belong to a line whose
          // beginning is in the next (earlier) chunk.
          carry = joined.subarray(0, lineEnd);
        }
        pos = start;
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  private loadLastSeq(id: string): number {
    const cached = this.lastSeq.get(id);
    if (cached !== undefined) return cached;
    let seq = 0;
    for (const line of this.iterateLinesBackwards(id)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parsed = parseEvent(trimmed);
      if (parsed) {
        seq = parsed.seq;
        break;
      }
    }
    this.lastSeq.set(id, seq);
    return seq;
  }

  append(id: string, event: UiEventInput, options?: AppendOptions): UiEvent {
    const seq = this.loadLastSeq(id) + 1;
    const originalTs = (event as Partial<UiEvent>).ts;
    const ts =
      options?.preserveTs && typeof originalTs === 'number' && Number.isFinite(originalTs)
        ? originalTs
        : Date.now();
    const full = { ...event, seq, ts } as UiEvent;
    fs.appendFileSync(this.file(id), `${JSON.stringify(full)}\n`, { mode: 0o600 });
    this.lastSeq.set(id, seq);
    return full;
  }

  appendMany(id: string, events: UiEventInput[], options?: AppendOptions): UiEvent[] {
    const out: UiEvent[] = [];
    for (const event of events) out.push(this.append(id, event, options));
    return out;
  }

  last(id: string): number {
    return this.loadLastSeq(id);
  }

  read(id: string, after = 0, limit = 50_000): UiEvent[] {
    return this.readWindow(id, { after, limit });
  }

  readWindow(
    id: string,
    options: {
      after?: number;
      before?: number;
      limit?: number;
      tail?: boolean;
      /** Skip token-level streaming deltas; they are live-only for history. */
      compact?: boolean;
    },
  ): UiEvent[] {
    const after = options.after ?? 0;
    const before = options.before ?? Number.MAX_SAFE_INTEGER;
    const limit = options.limit ?? 50_000;
    const compact = options.compact === true;

    // History pages and live attach reads start at the end of the file. The
    // forward path stays as the fallback for the oldest-window semantics used
    // by after=0 and for a suffix that does not fit within the page limit.
    if (options.tail === true || (after > 0 && !compact)) {
      const backwards = this.readWindowBackwards(id, {
        after,
        before,
        limit,
        tail: options.tail === true,
        compact,
      });
      if (backwards) return backwards;
    }
    return this.readWindowForward(id, { after, before, limit, tail: options.tail === true, compact });
  }

  private readWindowForward(
    id: string,
    options: { after: number; before: number; limit: number; tail: boolean; compact: boolean },
  ): UiEvent[] {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file(id), 'utf8');
    } catch {
      return [];
    }
    const out: UiEvent[] = [];
    for (const line of raw.split('\n')) {
      if (!line) continue;
      const parsed = parseEvent(line);
      if (!parsed) continue;
      if (parsed.seq <= options.after || parsed.seq >= options.before) continue;
      // A long answer emits thousands of deltas. History paginates renderable
      // events, not tokens, or the newest turn fills every page by itself.
      if (options.compact && parsed.type === 'assistant.delta') continue;
      out.push(parsed);
    }
    if (options.tail) return out.slice(-options.limit);
    return out.slice(0, options.limit);
  }

  /**
   * Returns null when the requested window cannot be answered exactly from the
   * file suffix; the caller then falls back to the forward reader.
   */
  private readWindowBackwards(
    id: string,
    options: { after: number; before: number; limit: number; tail: boolean; compact: boolean },
  ): UiEvent[] | null {
    const out: UiEvent[] = [];
    const needsBoundary = !options.tail && options.after > 0;
    let reachedBoundary = options.after === 0;

    for (const line of this.iterateLinesBackwards(id)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (options.compact && trimmed.startsWith(DELTA_PREFIX)) continue;
      const parsed = parseEvent(trimmed);
      if (!parsed) continue;
      if (needsBoundary && parsed.seq <= options.after) {
        reachedBoundary = true;
        break;
      }
      if (parsed.seq <= options.after || parsed.seq >= options.before) continue;
      out.push(parsed);
      if (out.length > options.limit) return null;
      if (options.tail && out.length === options.limit) break;
    }

    // For an attach read (after>0, no tail), the reverse walk must reach the
    // after boundary to prove it saw every event in the suffix. If the suffix
    // is longer than the page limit, forward pagination is still the correct
    // "first N after seq" behavior.
    if (needsBoundary && !reachedBoundary && out.length === options.limit) return null;
    return out.reverse();
  }

  remove(id: string): void {
    try {
      fs.rmSync(this.file(id), { force: true });
    } catch {
      // ignore
    }
    this.lastSeq.delete(id);
  }
}
