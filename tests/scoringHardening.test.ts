import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type ChatEvent,
  type PlaybackSnapshot,
  type PlaybackState,
  type TrackInfo,
} from "../src/shared/types.js";
import { RatingEngine, type TimedRatingSettings } from "../src/server/rating/engine.js";
import { ChatDeduplicator } from "../src/server/chat/dedupe.js";
import { mergeSettings, normalizeSwitchCooldownSec } from "../src/server/settingsStore.js";

function track(id: string, durationMs = 240_000): TrackInfo {
  return { id, title: `Song ${id}`, artist: "Artist", album: "Album", coverUrl: null, durationMs, source: "smtc" };
}
const A = track("A");
const B = track("B");

function playback(
  item: TrackInfo | null,
  now: number,
  state: PlaybackState = item ? "playing" : "none",
  positionMs = 0,
): PlaybackSnapshot {
  return { track: item, state, positionMs, updatedAt: now, lyric: { currentLine: null, nextLine: null, hasLyric: false } };
}

function vote(userId: string, message: string, timestamp: number, platform = "bilibili"): ChatEvent {
  return { platform, userId, username: `viewer-${userId}`, message, timestamp };
}

function settings(overrides: Partial<TimedRatingSettings> = {}): TimedRatingSettings {
  return { ...DEFAULT_SETTINGS.rating, ratingTimingMode: "during-song", minPlayDurationSec: 15, settlementDurationSec: 10, ...overrides };
}

describe("track-switch cooldown", () => {
  it("defaults to 5 seconds and clamps to an integer 0..15", () => {
    expect(DEFAULT_SETTINGS.rating.switchCooldownSec).toBe(5);
    expect(normalizeSwitchCooldownSec(undefined)).toBe(5);
    expect(normalizeSwitchCooldownSec(0)).toBe(0);
    expect(normalizeSwitchCooldownSec(99)).toBe(15);
    expect(normalizeSwitchCooldownSec(-3)).toBe(0);
    expect(normalizeSwitchCooldownSec(4.6)).toBe(5);
    expect(normalizeSwitchCooldownSec("abc")).toBe(5);
    const merged = mergeSettings(DEFAULT_SETTINGS, { rating: { switchCooldownSec: 8 } });
    expect(merged.rating.switchCooldownSec).toBe(8);
    expect(mergeSettings(merged, { rating: { switchCooldownSec: 42 } }).rating.switchCooldownSec).toBe(15);
  });

  it("ignores votes during the first 5s after a new song starts automatically", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    expect(engine.ingestChat(vote("1", "9", 1_000), 1_000)).toMatchObject({ accepted: false, reason: "cooldown" });
    engine.observePlayback(playback(B, 60_000), 60_000);
    // B starts at 60s (A settled and shows settlement first).
    const start = 60_000; // B opens immediately (A had no votes, quiet close).
    engine.snapshot(start);
    expect(engine.snapshot(start).rating?.track.id).toBe("B");
    expect(engine.ingestChat(vote("2", "3", start + 4_999), start + 4_999)).toMatchObject({ accepted: false, reason: "cooldown" });
    expect(engine.ingestChat(vote("2", "8", start + 5_000), start + 5_000)).toMatchObject({ accepted: true });
    expect(engine.snapshot(start + 5_000).rating?.voterCount).toBe(1);
  });

  it("switchCooldownSec 0 disables the cooldown", () => {
    const engine = new RatingEngine(settings({ switchCooldownSec: 0 }));
    engine.observePlayback(playback(A, 0), 0);
    expect(engine.ingestChat(vote("1", "9", 100), 100).accepted).toBe(true);
  });

  it("manual start bypasses the cooldown", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    expect(engine.manualTrigger(500)).toMatchObject({ ok: false, reason: "already-active" });
    expect(engine.ingestChat(vote("1", "9", 600), 600).accepted).toBe(true);
  });
});

describe("pause keeps rating, switch settles", () => {
  it("keeps votes through a 120s pause and a player dropout, then continues the same session", () => {
    const engine = new RatingEngine(settings({ switchCooldownSec: 0 }));
    engine.observePlayback(playback(A, 0), 0);
    const id = engine.snapshot(0).rating?.sessionId;
    engine.ingestChat(vote("1", "8", 5_000), 5_000);
    engine.ingestChat(vote("2", "9", 6_000), 6_000);
    engine.observePlayback(playback(A, 10_000, "paused", 10_000), 10_000);
    // Player briefly reports nothing while paused, for two minutes.
    engine.observePlayback(playback(null, 20_000), 20_000);
    engine.observePlayback(playback(null, 130_000), 130_000);
    const gone = engine.snapshot(130_000);
    expect(gone.phase).toBe("rating");
    expect(gone.rating?.sessionId).toBe(id);
    expect(gone.rating).toMatchObject({ voterCount: 2, average: 8.5 });
    expect(engine.exportLeaderboard()).toHaveLength(0);

    engine.observePlayback(playback(A, 131_000, "playing", 10_000), 131_000);
    const resumed = engine.snapshot(131_000);
    expect(resumed.rating?.sessionId).toBe(id);
    expect(resumed.rating).toMatchObject({ voterCount: 2, average: 8.5 });
    expect(engine.ingestChat(vote("3", "7", 132_000), 132_000).accepted).toBe(true);
    expect(engine.snapshot(132_000).rating).toMatchObject({ sessionId: id, voterCount: 3, average: 8 });
  });

  it("keeps votes when a paused player reports stopped with the same track", () => {
    const engine = new RatingEngine(settings({ switchCooldownSec: 0 }));
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "8", 5_000), 5_000);
    engine.observePlayback(playback(A, 10_000, "paused", 10_000), 10_000);
    engine.observePlayback(playback(A, 60_000, "stopped", 10_000), 60_000);
    expect(engine.snapshot(60_000).rating?.voterCount).toBe(1);
  });

  it("still settles when playback disappears while playing, or after pausing at the end", () => {
    const engine = new RatingEngine(settings({ switchCooldownSec: 0 }));
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "9", 5_000), 5_000);
    engine.observePlayback(playback(null, 30_000), 30_000);
    expect(engine.snapshot(30_000).finalRating?.track.id).toBe("A");

    const end = new RatingEngine(settings({ switchCooldownSec: 0 }));
    end.observePlayback(playback(A, 0), 0);
    end.ingestChat(vote("1", "9", 5_000), 5_000);
    end.observePlayback(playback(A, 239_000, "paused", 239_000), 239_000);
    end.observePlayback(playback(null, 245_000), 245_000);
    expect(end.snapshot(245_000).finalRating?.track.id).toBe("A");
  });

  it("switching to a new song settles the previous song at its current average and votes", () => {
    const engine = new RatingEngine(settings({ switchCooldownSec: 0 }));
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "8", 5_000), 5_000);
    engine.ingestChat(vote("2", "9", 6_000), 6_000);
    engine.observePlayback(playback(A, 10_000, "paused", 60_000), 10_000);
    engine.observePlayback(playback(B, 40_000), 40_000);
    const snap = engine.snapshot(40_000);
    expect(snap.finalRating).toMatchObject({ voterCount: 2, average: 8.5 });
    expect(snap.finalRating?.track.id).toBe("A");
    const board = engine.exportLeaderboard();
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ voterCount: 2, average: 8.5 });
    expect(board[0]?.track.id).toBe("A");
  });

  it("after-song mode also keeps a paused song when the player drops out", () => {
    const engine = new RatingEngine(settings({ ratingTimingMode: "after-song" }));
    engine.observePlayback(playback(A, 0), 0);
    engine.observePlayback(playback(A, 30_000, "paused", 30_000), 30_000);
    engine.observePlayback(playback(null, 40_000), 40_000);
    expect(engine.snapshot(40_000).phase).toBe("docked");
    engine.observePlayback(playback(A, 150_000, "playing", 30_000), 150_000);
    engine.observePlayback(playback(B, 200_000), 200_000);
    expect(engine.snapshot(200_000).rating?.track.id).toBe("A");
  });
});

describe("cross-source chat dedupe", () => {
  it("drops an anonymous copy that follows the real-UID copy", () => {
    const d = new ChatDeduplicator();
    expect(d.check(vote("12345", "8", 0), 0).drop).toBe(false);
    expect(d.check(vote("bili-anon:abc", "8", 0), 800)).toMatchObject({ drop: true, reason: "duplicate-cross-source" });
  });

  it("migrates an anonymous vote to the real UID without inflating the count", () => {
    const d = new ChatDeduplicator();
    const engine = new RatingEngine(settings({ switchCooldownSec: 0 }));
    engine.observePlayback(playback(A, 0), 0);
    const anon = vote("bili-anon:abc", "8", 0);
    expect(d.check(anon, 0).drop).toBe(false);
    engine.ingestChat(anon, 0);
    const real = vote("12345", " 8 ", 0);
    const decision = d.check(real, 900);
    expect(decision).toMatchObject({ drop: false, migrateFromUserId: "bili-anon:abc" });
    if (!decision.drop && decision.migrateFromUserId) engine.migrateVote("bilibili", decision.migrateFromUserId, real.userId);
    engine.ingestChat(real, 900);
    expect(engine.snapshot(900).rating?.voterCount).toBe(1);
    // Later the real viewer changes the score: still one vote.
    engine.ingestChat(vote("12345", "6", 5_000), 5_000);
    expect(engine.snapshot(5_000).rating).toMatchObject({ voterCount: 1, average: 6 });
  });

  it("drops exact repeats of the same user and message within 2s, allows them later", () => {
    const d = new ChatDeduplicator();
    expect(d.check(vote("u1", "7", 0, "douyin"), 0).drop).toBe(false);
    expect(d.check(vote("u1", "7", 0, "douyin"), 1_500).drop).toBe(true);
    expect(d.check(vote("u1", "7", 0, "douyin"), 4_000).drop).toBe(false);
  });

  it("does not merge different platforms, different messages, or ambiguous anonymous copies", () => {
    const d = new ChatDeduplicator();
    d.check(vote("12345", "8", 0), 0);
    expect(d.check(vote("bili-anon:abc", "8", 0, "douyin"), 100).drop).toBe(false);
    expect(d.check(vote("bili-anon:zzz", "9", 0), 100).drop).toBe(false);

    const e = new ChatDeduplicator();
    e.check(vote("bili-anon:a", "8", 0), 0);
    e.check(vote("bili-anon:b", "8", 0), 100);
    expect(e.check(vote("777", "8", 0), 200)).toEqual({ drop: false });
  });
});
