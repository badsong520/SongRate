/**
 * SongRate edge-state helpers (design spec: 六大边界状态规范 v7).
 * Pure functions so both the overlay and the unit tests share one definition.
 */

export interface RatingDisplay {
  hasRating: boolean;
  /** One-decimal score, or null when there is no valid rating (never "0.0" for 0 votes). */
  score: string | null;
  voteCount: number;
}

/** Live ratings carry voteCount; settled leaderboard entries carry voterCount. */
interface RatingInput {
  voteCount?: number | null;
  voterCount?: number | null;
  average?: number | null;
}

/** A rating is displayable only with a positive integer vote count and a finite average. */
export function displayRating(item: RatingInput | null | undefined): RatingDisplay {
  const count = Number(item?.voterCount ?? item?.voteCount);
  const avg = item?.average;
  if (!Number.isInteger(count) || count <= 0 || typeof avg !== "number" || !Number.isFinite(avg)) {
    return { hasRating: false, score: null, voteCount: 0 };
  }
  return { hasRating: true, score: Math.min(10, Math.max(0, avg)).toFixed(1), voteCount: count };
}

/** Score text for readouts: "—" when there is no valid rating, never a fake 0.0. */
export function displayScoreText(item: RatingInput | null | undefined): string {
  return displayRating(item).score ?? "—";
}

// ---------------------------------------------------------------- marquee

export const MARQUEE_PAUSE_MS = 2500;
export const MARQUEE_FADE_MS = 180;
export const MARQUEE_FADE_PX = 24;
export const MARQUEE_SPEED_MIN = 28;
export const MARQUEE_SPEED_MAX = 36;
export const MARQUEE_SPEED_DEFAULT = 32;

/** Spec speed band is 28–36 px/s. The product default (36) is kept; out-of-band saved values are clamped into the band. */
export function marqueeSpeedPx(speed: number | null | undefined): number {
  if (typeof speed !== "number" || !Number.isFinite(speed)) return MARQUEE_SPEED_DEFAULT;
  return Math.min(MARQUEE_SPEED_MAX, Math.max(MARQUEE_SPEED_MIN, speed));
}

/** Scroll only when the text is strictly wider than its viewport (no tolerance). */
export function marqueeOverflows(scrollWidth: number, clientWidth: number): boolean {
  return Number.isFinite(scrollWidth) && Number.isFinite(clientWidth) && clientWidth > 0 && scrollWidth > clientWidth;
}

export interface MarqueeFrame {
  /** Horizontal offset in px (<= 0). */
  x: number;
  opacity: number;
  fadeLeft: number;
  fadeRight: number;
  done: boolean;
}

/**
 * One marquee cycle:
 * 0..2500 hold at start → travel at speed → 2500 hold at end → 180 fade out → reset → 180 fade in.
 * Left edge is never faded at the start; right edge fade lifts during the end hold.
 */
export function marqueeFrame(elapsedMs: number, distancePx: number, speed: number): MarqueeFrame {
  const distance = Math.max(0, distancePx);
  const pxPerMs = marqueeSpeedPx(speed) / 1000;
  const travelMs = distance / pxPerMs;
  const t = Math.max(0, elapsedMs);
  const startHoldEnd = MARQUEE_PAUSE_MS;
  const travelEnd = startHoldEnd + travelMs;
  const endHoldEnd = travelEnd + MARQUEE_PAUSE_MS;
  const fadeOutEnd = endHoldEnd + MARQUEE_FADE_MS;
  const fadeInEnd = fadeOutEnd + MARQUEE_FADE_MS;
  const F = MARQUEE_FADE_PX;

  if (t < startHoldEnd) return { x: 0, opacity: 1, fadeLeft: 0, fadeRight: F, done: false };
  if (t < travelEnd) {
    const moved = (t - startHoldEnd) * pxPerMs;
    return { x: moved === 0 ? 0 : -moved, opacity: 1, fadeLeft: Math.min(F, moved), fadeRight: F, done: false };
  }
  if (t < endHoldEnd) {
    const p = (t - travelEnd) / MARQUEE_PAUSE_MS;
    return { x: -distance, opacity: 1, fadeLeft: F, fadeRight: F * (1 - p), done: false };
  }
  if (t < fadeOutEnd) {
    return { x: -distance, opacity: 1 - (t - endHoldEnd) / MARQUEE_FADE_MS, fadeLeft: F, fadeRight: 0, done: false };
  }
  if (t < fadeInEnd) {
    return { x: 0, opacity: (t - fadeOutEnd) / MARQUEE_FADE_MS, fadeLeft: 0, fadeRight: F, done: false };
  }
  return { x: 0, opacity: 1, fadeLeft: 0, fadeRight: F, done: true };
}

// ---------------------------------------------------------------- vote batching

export const VOTE_BATCH_MS = 250;

export interface VoteSnapshot {
  songId: string;
  average: number | null;
  votes: number;
}

/**
 * Fixed 250ms window: the first update opens the window, later updates only replace the
 * latest snapshot (they never postpone the flush). A song change cancels the pending
 * window, drops the old song's pending snapshot and applies the new song immediately.
 */
export function createVoteBatcher(
  render: (snapshot: VoteSnapshot) => void,
  schedule: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms),
  cancel: (handle: unknown) => void = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  windowMs = VOTE_BATCH_MS,
) {
  let timer: unknown = null;
  let latest: VoteSnapshot | null = null;
  let song: string | null = null;
  const flush = () => {
    timer = null;
    if (latest) {
      const value = latest;
      latest = null;
      render(value);
    }
  };
  return {
    push(snapshot: VoteSnapshot) {
      if (song !== null && song !== snapshot.songId) {
        if (timer !== null) cancel(timer);
        timer = null;
        latest = null;
        song = snapshot.songId;
        render(snapshot);
        return;
      }
      song = snapshot.songId;
      latest = snapshot;
      if (timer === null) timer = schedule(flush, windowMs);
    },
    reset(nextSong: string | null = null) {
      if (timer !== null) cancel(timer);
      timer = null;
      latest = null;
      song = nextSong;
    },
    pending() {
      return timer !== null;
    },
  };
}

// ---------------------------------------------------------------- connection hint

/** Overlay shows the warm reconnect hint only after the link has been down this long. */
export const LINK_HINT_DELAY_MS = 1500;

/** Client live-socket retry delays: 1, 2, 4, 8, 16, 30 s, then 30 s. */
export function liveRetryDelayMs(attempt: number): number {
  const n = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(30000, 1000 * 2 ** Math.min(n, 5));
}

// ---------------------------------------------------------------- vote count text

/** 0–9999 raw; 10k–999k; 1m–99m; >= 100,000,000 → 99m+. */
export function compactVoteCount(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n < 10000) return String(n);
  if (n < 1000000) return Math.floor(n / 1000) + "k";
  if (n < 100000000) return Math.floor(n / 1000000) + "m";
  return "99m+";
}
