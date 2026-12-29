export const RECENT_CHAT_FEED_CAPACITY = 10;
export const RECENT_CHAT_HEARTBEAT_MS = 3000;

export type { RecentChatEntry } from "../../shared/types.js";
import type { RecentChatEntry } from "../../shared/types.js";

export type RecentChatInput = Omit<RecentChatEntry, "id" | "timestamp"> & {
  timestamp?: number;
};

/** Shared in-memory buffer of the latest chat messages from all adapters. */
export class RecentChatFeed {
  private buffer: Array<RecentChatEntry | undefined> = new Array(RECENT_CHAT_FEED_CAPACITY);
  private writeIndex = 0;
  private count = 0;
  private sequence = 0;
  private receivedAt: number | null = null;

  push(input: RecentChatInput): RecentChatEntry {
    const now = Date.now();
    const entry: RecentChatEntry = {
      id: "recent-chat-" + ++this.sequence,
      timestamp: input.timestamp ?? now,
      platform: input.platform,
      username: input.username,
      message: input.message,
      parsedScore: input.parsedScore,
      accepted: input.accepted,
      reason: input.reason,
    };
    this.buffer[this.writeIndex] = entry;
    this.writeIndex = (this.writeIndex + 1) % RECENT_CHAT_FEED_CAPACITY;
    this.count = Math.min(this.count + 1, RECENT_CHAT_FEED_CAPACITY);
    this.receivedAt = now;
    return { ...entry };
  }

  /** Returns a copy of the entries, oldest to newest. */
  list(): RecentChatEntry[] {
    const result: RecentChatEntry[] = [];
    const start = (this.writeIndex - this.count + RECENT_CHAT_FEED_CAPACITY) % RECENT_CHAT_FEED_CAPACITY;
    for (let i = 0; i < this.count; i++) {
      const entry = this.buffer[(start + i) % RECENT_CHAT_FEED_CAPACITY];
      if (entry) result.push({ ...entry });
    }
    return result;
  }

  clear(): void {
    this.buffer.fill(undefined);
    this.writeIndex = 0;
    this.count = 0;
    this.receivedAt = null;
  }

  /** Local time when any chat message was last received, or null if none. */
  lastReceivedAt(): number | null {
    return this.receivedAt;
  }

  /** Whether a chat message arrived within the 3-second pre-stream check window. */
  isRecent(now = Date.now()): boolean {
    if (this.receivedAt === null) return false;
    const elapsed = now - this.receivedAt;
    return elapsed >= 0 && elapsed <= RECENT_CHAT_HEARTBEAT_MS;
  }
}
