import type { ChatEvent } from "../../shared/types.js";

export const CROSS_SOURCE_DEDUPE_WINDOW_MS = 2000;

export type ChatDedupeDecision =
  | { drop: false; migrateFromUserId?: string }
  | { drop: true; reason: "duplicate-cross-source" };

interface SeenChat {
  at: number;
  platform: string;
  userId: string;
  message: string;
  anonymous: boolean;
}

function isAnonymousId(userId: string): boolean {
  return userId.startsWith("bili-anon:");
}

function normalizePlatform(platform: string): string {
  return String(platform || "").trim().toLowerCase();
}

/**
 * Guards against counting one danmaku twice when the streamer runs both the built-in
 * (often anonymous) direct connection and the Companion browser extension (real UID).
 *
 * Within a 2s rolling window, for the same (platform, trimmed message):
 *  - exact same (platform, userId, message) again -> drop;
 *  - a real-UID copy arrived, then an anonymous "bili-anon:" copy -> drop the anonymous one;
 *  - an anonymous copy arrived, then a real-UID copy -> keep the real one and migrate the
 *    anonymous vote to the real UID (vote count is not inflated).
 */
export class ChatDeduplicator {
  private seen: SeenChat[] = [];

  constructor(private readonly windowMs = CROSS_SOURCE_DEDUPE_WINDOW_MS) {}

  check(event: ChatEvent, now: number): ChatDedupeDecision {
    this.prune(now);
    const platform = normalizePlatform(event.platform);
    const message = String(event.message ?? "").trim();
    const userId = String(event.userId ?? "").trim();
    const anonymous = isAnonymousId(userId);
    const sameContent = this.seen.filter((item) => item.platform === platform && item.message === message);

    if (sameContent.some((item) => item.userId === userId)) {
      return { drop: true, reason: "duplicate-cross-source" };
    }

    if (anonymous) {
      if (sameContent.some((item) => !item.anonymous)) {
        return { drop: true, reason: "duplicate-cross-source" };
      }
      this.seen.push({ at: now, platform, userId, message, anonymous });
      return { drop: false };
    }

    const anonymousCopies = sameContent.filter((item) => item.anonymous);
    this.seen.push({ at: now, platform, userId, message, anonymous });
    if (anonymousCopies.length === 1) {
      const copy = anonymousCopies[0]!;
      // Consume the anonymous copy so a later real viewer is not migrated onto the same vote.
      this.seen = this.seen.filter((item) => item !== copy);
      return { drop: false, migrateFromUserId: copy.userId };
    }
    // Several different anonymous copies: cannot tell which one is this viewer; never merge strangers.
    return { drop: false };
  }

  reset(): void {
    this.seen = [];
  }

  private prune(now: number): void {
    this.seen = this.seen.filter((item) => now - item.at < this.windowMs && now - item.at >= 0);
  }
}
