import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type ChatEvent,
  type LeaderboardEntry,
  type PlaybackSnapshot,
  type PlaybackState,
  type TrackInfo,
} from "../src/shared/types.js";
import { RatingEngine, getRatingTimingMode, type TimedRatingSettings } from "../src/server/rating/engine.js";
import { SettingsStore } from "../src/server/settingsStore.js";
import { sanitizeLeaderboard } from "../src/server/leaderboardStore.js";

function track(title: string, artist = "FreePD CC0 (Electronic)", source = "web:twitch-cc0-runner"): TrackInfo {
  return {
    id: "web:" + title + "::" + artist,
    title,
    artist,
    album: "CC0 Public Domain (FreePD)",
    coverUrl: null,
    durationMs: 291_160,
    source,
  };
}

function playback(
  item: TrackInfo | null,
  now: number,
  positionMs = 0,
  state: PlaybackState = item ? "playing" : "none",
): PlaybackSnapshot {
  return {
    track: item,
    state,
    positionMs,
    updatedAt: now,
    lyric: { currentLine: null, nextLine: null, hasLyric: false },
  };
}

function vote(userId: string, message: string, timestamp: number): ChatEvent {
  return { platform: "twitch", userId, username: userId, message, timestamp };
}

function live(overrides: Partial<TimedRatingSettings> = {}): TimedRatingSettings {
  return {
    ...DEFAULT_SETTINGS.rating,
    ratingTimingMode: "during-song",
    minPlayDurationSec: 15,
    settlementDurationSec: 30,
    switchCooldownSec: 0,
    ...overrides,
  };
}

const WEST = track("3 am West End");
const NIGHT = track("Night in Venice", "FreePD CC0 (Romance)");
const CHILLIN = track("Be Chillin", "FreePD CC0 (Upbeat)");

describe("fix 1: default rating timing is during-song", () => {
  it("defaults to during-song in DEFAULT_SETTINGS, settings store and engine", () => {
    expect(DEFAULT_SETTINGS.rating.ratingTimingMode).toBe("during-song");
    const dir = mkdtempSync(join(tmpdir(), "songrate-gb41-"));
    expect(new SettingsStore(join(dir, "settings.json"), 0).get().rating.ratingTimingMode).toBe("during-song");
    const legacyFile = join(dir, "legacy.json");
    writeFileSync(legacyFile, JSON.stringify({ rating: { ratingDurationSec: 60 } }));
    expect(new SettingsStore(legacyFile, 0).get().rating.ratingTimingMode).toBe("during-song");
    const unset = { ...DEFAULT_SETTINGS.rating } as TimedRatingSettings;
    delete unset.ratingTimingMode;
    expect(getRatingTimingMode(unset)).toBe("during-song");
  });

  it("keeps after-song selectable", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-gb41-"));
    const store = new SettingsStore(join(dir, "settings.json"), 0);
    expect(store.update({ rating: { ratingTimingMode: "after-song" } }).rating.ratingTimingMode).toBe("after-song");
    expect(getRatingTimingMode(live({ ratingTimingMode: "after-song" }))).toBe("after-song");
  });

  it("opens the rating for the song that is playing (no one-song lag)", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating });
    engine.observePlayback(playback(WEST, 0, 0), 0);
    expect(engine.snapshot(1_000).rating?.track.title).toBe("3 am West End");
    engine.observePlayback(playback(track("Chronos"), 291_000, 0), 291_000);
    expect(engine.snapshot(292_000).rating?.track.title).toBe("Chronos");
  });
});

/** Plays a song in live mode, collects votes, then switches to the next song so it settles. */
function playAndSettle(
  engine: RatingEngine,
  song: TrackInfo,
  next: TrackInfo,
  startAt: number,
  votes: string[],
): number {
  engine.observePlayback(playback(song, startAt, 0), startAt);
  votes.forEach((score, i) => engine.ingestChat(vote("viewer-" + i, score, startAt + 6_000 + i), startAt + 6_000 + i));
  const endAt = startAt + 120_000;
  engine.observePlayback(playback(next, endAt, 0), endAt);
  // Let the settlement display finish.
  engine.snapshot(endAt + 31_000);
  return endAt + 31_000;
}

describe("fix 2: repeated plays of the same song share one leaderboard row", () => {
  it("merges Night in Venice played twice (vote-weighted average, summed votes)", () => {
    const engine = new RatingEngine(live());
    let t = playAndSettle(engine, NIGHT, CHILLIN, 0, ["10"]);
    t = playAndSettle(engine, CHILLIN, NIGHT, t, ["6"]);
    playAndSettle(engine, NIGHT, CHILLIN, t, ["8", "6"]);
    const board = engine.exportLeaderboard();
    expect(board.map((e) => e.track.title)).toEqual(["Night in Venice", "Be Chillin"]);
    expect(board[0]).toMatchObject({ rank: 1, voterCount: 3, average: 8 });
    expect(board[1]).toMatchObject({ rank: 2, voterCount: 1, average: 6 });
    const dist = Object.fromEntries(board[0]!.distribution.map((b) => [b.score, b.count]));
    expect(dist[10]).toBe(1);
    expect(dist[8]).toBe(1);
    expect(dist[6]).toBe(1);
  });

  it("treats title/artist differences in case and surrounding spaces as the same song", () => {
    const engine = new RatingEngine(live());
    let t = playAndSettle(engine, NIGHT, CHILLIN, 0, ["9"]);
    const variant = { ...track("  night in venice ", "freepd cc0 (romance)", "smtc"), id: "smtc-other" };
    playAndSettle(engine, variant, CHILLIN, t, ["7"]);
    const board = engine.exportLeaderboard();
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ voterCount: 2, average: 8 });
  });

  it("keeps songs with the same title but different artists separate", () => {
    const engine = new RatingEngine(live());
    let t = playAndSettle(engine, track("Intro", "Artist A"), CHILLIN, 0, ["9"]);
    playAndSettle(engine, track("Intro", "Artist B"), CHILLIN, t, ["7"]);
    expect(engine.exportLeaderboard()).toHaveLength(2);
  });

  it("merges duplicates already stored on disk when the leaderboard is restored", () => {
    const base: Omit<LeaderboardEntry, "sessionId" | "average" | "voterCount" | "lockedAt" | "track"> = {
      rank: 0,
      distribution: [],
      skipped: false,
    };
    const stored = sanitizeLeaderboard([
      { ...base, sessionId: "s-1", track: NIGHT, average: 10, voterCount: 1, lockedAt: 1_000 },
      { ...base, sessionId: "s-2", track: CHILLIN, average: 6, voterCount: 1, lockedAt: 2_000 },
      { ...base, sessionId: "s-3", track: NIGHT, average: 8, voterCount: 3, lockedAt: 3_000 },
    ]);
    const engine = new RatingEngine(live());
    engine.restoreLeaderboard(stored);
    const board = engine.exportLeaderboard();
    expect(board).toHaveLength(2);
    expect(board[0]).toMatchObject({ sessionId: "s-3", voterCount: 4, average: 8.5, lockedAt: 3_000 });
    expect(board[0]!.track.title).toBe("Night in Venice");
  });
});

describe("fix 3: no spurious rating.start when playback blips at shutdown", () => {
  it("keeps the same round when an unvoted playing song vanishes briefly and continues", () => {
    const engine = new RatingEngine(live());
    engine.observePlayback(playback(WEST, 0, 160_000), 0);
    const id = engine.snapshot(0).rating?.sessionId;
    expect(id).toBeTruthy();
    // Player / bridge briefly reports nothing while the song is still playing.
    engine.observePlayback(playback(null, 1_000), 1_000);
    engine.snapshot(1_200);
    // The song comes back where it left off.
    engine.observePlayback(playback(WEST, 2_000, 162_000), 2_000);
    const snap = engine.snapshot(2_000);
    expect(snap.rating?.sessionId).toBe(id);
    expect(engine.ingestChat(vote("v1", "9", 8_000), 8_000).accepted).toBe(true);
  });

  it("keeps the same round when the dropout is reported as stopped", () => {
    const engine = new RatingEngine(live());
    engine.observePlayback(playback(WEST, 0, 160_000), 0);
    const id = engine.snapshot(0).rating?.sessionId;
    engine.observePlayback(playback(WEST, 1_000, 161_000, "stopped"), 1_000);
    engine.observePlayback(playback(WEST, 2_500, 162_500), 2_500);
    expect(engine.snapshot(2_500).rating?.sessionId).toBe(id);
  });

  it("does not open a new round when the unvoted song returns after the hold window expired", () => {
    const engine = new RatingEngine(live());
    engine.observePlayback(playback(WEST, 0, 160_000), 0);
    engine.observePlayback(playback(null, 1_000), 1_000);
    engine.snapshot(60_000);
    expect(engine.snapshot(60_000).rating).toBeNull();
    engine.observePlayback(playback(WEST, 61_000, 170_000), 61_000);
    expect(engine.snapshot(61_000).rating).toBeNull();
  });

  it("still opens a new round when the same song is replayed from the start", () => {
    const engine = new RatingEngine(live());
    engine.observePlayback(playback(WEST, 0, 160_000), 0);
    engine.observePlayback(playback(null, 1_000), 1_000);
    engine.snapshot(60_000);
    engine.observePlayback(playback(WEST, 61_000, 0), 61_000);
    expect(engine.snapshot(61_000).rating?.track.title).toBe("3 am West End");
  });

  it("still settles immediately when a song with votes stops", () => {
    const engine = new RatingEngine(live());
    engine.observePlayback(playback(WEST, 0, 0), 0);
    engine.ingestChat(vote("v1", "9", 6_000), 6_000);
    engine.observePlayback(playback(null, 30_000), 30_000);
    expect(engine.snapshot(30_000).finalRating).toMatchObject({ voterCount: 1, average: 9 });
  });

  it("a different song during the hold ends the held song and opens the new one", () => {
    const engine = new RatingEngine(live());
    engine.observePlayback(playback(WEST, 0, 160_000), 0);
    engine.observePlayback(playback(null, 1_000), 1_000);
    engine.observePlayback(playback(track("Chronos"), 3_000, 0), 3_000);
    expect(engine.snapshot(3_000).rating?.track.title).toBe("Chronos");
  });
});
