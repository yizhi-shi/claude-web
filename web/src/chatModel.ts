import type { AttachmentRef, ContentBlock, ToolImageRef, UiEvent } from './types';

export interface ToolResultInfo {
  content: string;
  isError?: boolean;
  images?: ToolImageRef[];
}

export interface AssistantItem {
  kind: 'assistant';
  key: string;
  messageId: string;
  parentToolUseId?: string | null;
  blocks: ContentBlock[];
  streamingText: string;
  streamingThinking: string;
  final: boolean;
  ts: number;
  model?: string;
  toolResults: Map<string, ToolResultInfo>;
}

export interface UserItem {
  kind: 'user';
  key: string;
  id: string;
  text: string;
  attachments?: AttachmentRef[];
  queued?: boolean;
  retrying?: boolean;
  failed?: boolean;
  failureReason?: string;
  ts: number;
}

export interface NoticeItem {
  kind: 'notice';
  key: string;
  level: 'info' | 'warn' | 'error';
  text: string;
  ts: number;
}

export interface TurnItem {
  kind: 'turn';
  key: string;
  ts: number;
  isError?: boolean;
  durationMs?: number;
  costUsd?: number;
  text?: string;
}

export type ChatItem = AssistantItem | UserItem | NoticeItem | TurnItem;

function mergeBlocks(target: ContentBlock[], incoming: ContentBlock[]): void {
  for (const block of incoming) {
    if (block.type === 'tool_use' && block.id) {
      const existing = target.find((item) => item.type === 'tool_use' && item.id === block.id);
      if (existing) Object.assign(existing, block);
      else target.push(block);
      continue;
    }
    if (block.type === 'text' && !block.text) continue;
    if (block.type === 'thinking' && !block.thinking) continue;
    target.push(block);
  }
}

function isVisible(item: ChatItem): boolean {
  if (item.kind !== 'assistant') return true;
  const hasText = item.streamingText.trim() || item.blocks.some((block) => (block.text ?? '').trim());
  const hasThinking =
    item.streamingThinking.trim() || item.blocks.some((block) => (block.thinking ?? '').trim());
  const hasTools = item.blocks.some((block) => block.type === 'tool_use');
  return !!(hasText || hasThinking || hasTools);
}

/**
 * Incremental conversation model. The batch builder and the live chat share
 * this class, so loading history and appending a delta cannot drift apart.
 * `items` keeps even empty assistant placeholders; `visibleItems()` filters
 * them once, which is much cheaper than rebuilding every message per token.
 */
export class ChatAccumulator {
  readonly items: ChatItem[] = [];
  private assistantByKey = new Map<string, AssistantItem>();
  private userById = new Map<string, UserItem>();
  private readonly toolResults = new Map<string, ToolResultInfo>();
  private seen = new Set<string>();
  private settledAt = 0;

  reset(): void {
    this.items.length = 0;
    this.assistantByKey.clear();
    this.userById.clear();
    this.toolResults.clear();
    this.seen.clear();
    this.settledAt = 0;
  }

  apply(event: UiEvent): void {
    if (event.type === 'tool.result') {
      this.toolResults.set(event.toolUseId, {
        content: event.content,
        isError: event.isError,
        images: event.images,
      });
      return;
    }

    if (event.type === 'turn.result') {
      this.settledAt = Math.max(this.settledAt, event.ts);
      this.items.push({
        kind: 'turn',
        key: `t:${event.seq}`,
        ts: event.ts,
        isError: event.isError,
        durationMs: event.durationMs,
        costUsd: event.costUsd,
        text: event.text,
      });
      this.settle();
      return;
    }

    if (event.type === 'session.status') {
      if (event.status === 'idle' || event.status === 'stopped' || event.status === 'error') {
        this.settledAt = Math.max(this.settledAt, event.ts);
        this.settle();
      }
      return;
    }

    if (event.type === 'user.message') {
      const key = `u:${event.id}`;
      if (this.seen.has(key)) return;
      this.seen.add(key);
      const item: UserItem = {
        kind: 'user',
        key,
        id: event.id,
        text: event.text,
        attachments: event.attachments,
        queued: event.queued,
        ts: event.ts,
      };
      this.userById.set(event.id, item);
      this.items.push(item);
      return;
    }

    if (event.type === 'user.message.retrying') {
      const item = this.userById.get(event.id);
      if (item) {
        item.queued = true;
        item.retrying = true;
        item.failed = false;
        item.failureReason = undefined;
      }
      return;
    }

    if (event.type === 'user.message.delivered') {
      const item = this.userById.get(event.id);
      if (item) {
        item.queued = false;
        item.retrying = false;
      }
      return;
    }

    if (event.type === 'user.message.failed') {
      const item = this.userById.get(event.id);
      if (item) {
        item.queued = false;
        item.retrying = false;
        item.failed = true;
        item.failureReason = event.reason;
      }
      return;
    }

    if (event.type === 'assistant.message') {
      if (event.parentToolUseId) return;
      const key = `a:${event.messageId}`;
      let item = this.assistantByKey.get(key);
      if (!item) {
        item = {
          kind: 'assistant',
          key,
          messageId: event.messageId,
          parentToolUseId: event.parentToolUseId,
          blocks: [],
          streamingText: '',
          streamingThinking: '',
          final: false,
          ts: event.ts,
          model: event.model,
          toolResults: this.toolResults,
        };
        this.assistantByKey.set(key, item);
        this.items.push(item);
      }
      item.ts = event.ts;
      if (event.model) item.model = event.model;
      if (event.final) {
        item.blocks = [...event.blocks];
        item.final = true;
      } else {
        mergeBlocks(item.blocks, event.blocks);
      }
      return;
    }

    if (event.type === 'assistant.delta') {
      const key = `a:${event.messageId}`;
      let item = this.assistantByKey.get(key);
      if (!item) {
        item = {
          kind: 'assistant',
          key,
          messageId: event.messageId,
          blocks: [],
          streamingText: '',
          streamingThinking: '',
          final: false,
          ts: event.ts,
          toolResults: this.toolResults,
        };
        this.assistantByKey.set(key, item);
        this.items.push(item);
      }
      if (event.kind === 'text') item.streamingText += event.text;
      else item.streamingThinking += event.text;
      return;
    }

    if (event.type === 'notice') {
      this.items.push({
        kind: 'notice',
        key: `n:${event.seq}`,
        level: event.level,
        text: event.text,
        ts: event.ts,
      });
    }
  }

  finalize(): void {
    this.settle();
  }

  visibleItems(): ChatItem[] {
    return this.items.filter(isVisible);
  }

  private settle(): void {
    for (const item of this.assistantByKey.values()) {
      item.toolResults = this.toolResults;
      if (!item.final && this.settledAt > item.ts) item.final = true;
    }
  }
}

export function buildChatItems(events: UiEvent[]): ChatItem[] {
  const accumulator = new ChatAccumulator();
  for (const event of events) accumulator.apply(event);
  accumulator.finalize();
  return accumulator.visibleItems();
}
