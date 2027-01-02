import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type ChatEvent,
  type PlaybackSnapshot,
  type PlaybackState,
  type TrackInfo,
} from "../src/shared/types.js";
import { getRatingTimingMode, RatingEngine, type TimedRatingSettings } from "../src/server/rating/engine.js";

function track(id: string, durationMs = 180_000): TrackInfo {
  return {
    id,
    title: `Song ${id}`,
    artist: "Artist",
    album: "Album",
    coverUrl: null,
    durationMs,
    source: "smtc",
  };
}

const A = track("A");
const B = track("B");
const C = track("C");

function playback(item: TrackInfo | null, now: number, state: PlaybackState = item ? "playing" : "none", positionMs = 0): PlaybackSnapshot {
  return {
    track: item,
    state,
    positionMs,
    updatedAt: now,
    lyric: { currentLine: null, nextLine: null, hasLyric: false },
  };
}

function vote(userId: string, message: string, timestamp: number): ChatEvent {
  return { platform: "bilibili", userId, username: `viewer-${userId}`, message, timestamp };
}

function settings(overrides: Partial<TimedRatingSettings> = {}): TimedRatingSettings {
  return {
    ...DEFAULT_SETTINGS.rating,
    ratingTimingMode: "during-song",
    minPlayDurationSec: 15,
    ratingDurationSec: 60,
    settlementDurationSec: 10,
    dedupeMode: "latest",
    // These lifecycle tests vote right after a song starts; cooldown has its own tests.
    switchCooldownSec: 0,
    ...overrides,
  };
}

/** Settings saved before ratingTimingMode existed, explicitly choosing the legacy after-song behaviour. */
function legacySettings(overrides: Partial<TimedRatingSettings> = {}): TimedRatingSettings {
  return settings({ ratingTimingMode: "after-song", ...overrides });
}

function unsetTimingSettings(): TimedRatingSettings {
  const result = settings();
  delete result.ratingTimingMode;
  return result;
}

describe("live in-song rating", () => {
  it("defaults to during-song and exports timing mode resolution", () => {
    expect(getRatingTimingMode(unsetTimingSettings())).toBe("during-song");
    expect(getRatingTimingMode(DEFAULT_SETTINGS)).toBe("during-song");
    expect(getRatingTimingMode(legacySettings())).toBe("after-song");
    expect(getRatingTimingMode(settings())).toBe("during-song");
    expect(getRatingTimingMode({ rating: settings() })).toBe("during-song");
  });

  it("opens immediately when a song starts and accepts votes throughout playback", () => {
    const engine = new RatingEngine(settings());
    engine.onPlaybackUpdate(playback(A, 0), 0);
    const started = engine.snapshot(0);
    expect(started.phase).toBe("rating");
    expect(started.rating?.track.id).toBe("A");
    expect(started.rating!.endsAt).toBeGreaterThanOrEqual(240_000);

    expect(engine.ingestChat(vote("1", "6", 1_000), 1_000)).toMatchObject({ accepted: true, reason: "accepted" });
    expect(engine.ingestChat(vote("1", "10", 2_000), 2_000)).toMatchObject({ accepted: true, reason: "updated" });
    engine.ingestChat(vote("2", "8", 3_000), 3_000);

    engine.observePlayback(playback(A, 170_000, "playing", 170_000), 170_000);
    expect(engine.ingestChat(vote("3", "9", 179_000), 179_000).accepted).toBe(true);
    const snap = engine.snapshot(179_000);
    expect(snap.rating?.sessionId).toBe(started.rating?.sessionId);
    expect(snap.rating?.voterCount).toBe(3);
    expect(snap.rating?.average).toBe(9);
    expect(snap.rating?.votes.find((v) => v.userId === "1")?.score).toBe(10);
  });

  it("keeps the first vote when dedupeMode is first", () => {
    const engine = new RatingEngine(settings({ dedupeMode: "first" }));
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "6", 1_000), 1_000);
    expect(engine.ingestChat(vote("1", "10", 2_000), 2_000)).toMatchObject({
      accepted: false,
      reason: "duplicate-first-kept",
    });
    expect(engine.snapshot(2_000).rating).toMatchObject({ voterCount: 1, average: 6 });
  });

  it("finalizes the previous song, shows its settlement, then opens the next song", () => {
    const engine = new RatingEngine(settings({ overlapPolicy: "finalize" }));
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "8", 5_000), 5_000);
    engine.ingestChat(vote("2", "10", 6_000), 6_000);

    engine.observePlayback(playback(B, 15_000), 15_000);
    const settlement = engine.snapshot(15_000);
    expect(settlement.phase).toBe("settlement");
    expect(settlement.rating).toBeNull();
    expect(settlement.finalRating).toMatchObject({
      track: A,
      average: 9,
      voterCount: 2,
      lockedAt: 15_000,
      hideAt: 25_000,
      durationMs: 10_000,
    });
    expect(settlement.leaderboard).toHaveLength(1);
    expect(settlement.leaderboard[0]).toMatchObject({ rank: 1, track: A, average: 9 });

    // The next song starts collecting in the background while the previous result card is still shown.
    expect(engine.ingestChat(vote("1", "3", 20_000), 20_000)).toMatchObject({
      accepted: true,
      reason: "accepted",
    });
    expect(engine.snapshot(20_000)).toMatchObject({ phase: "settlement", rating: null });
    expect(engine.snapshot(20_000).finalRating?.track.id).toBe("A");
    engine.observePlayback(playback(B, 24_999, "playing", 9_999), 24_999);
    expect(engine.snapshot(24_999).phase).toBe("settlement");

    const next = engine.snapshot(25_000);
    expect(next.phase).toBe("rating");
    expect(next.finalRating).toBeNull();
    expect(next.rating).toMatchObject({ track: B, voterCount: 1, average: 3, startedAt: 15_000 });
    expect(next.rating!.endsAt).toBeGreaterThanOrEqual(15_000 + 180_000);

    expect(engine.ingestChat(vote("1", "7", 26_000), 26_000).accepted).toBe(true);
    engine.observePlayback(playback(C, 40_000), 40_000);
    const end = engine.snapshot(40_000);
    expect(end.finalRating?.track.id).toBe("B");
    expect(end.leaderboard.map((entry) => [entry.track.id, entry.average])).toEqual([
      ["A", 9],
      ["B", 7],
    ]);
  });

  it("quietly switches to the next song when the previous song has no votes", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.observePlayback(playback(B, 30_000), 30_000);
    const snap = engine.snapshot(30_000);
    expect(snap.phase).toBe("rating");
    expect(snap.rating?.track.id).toBe("B");
    expect(snap.finalRating).toBeNull();
    expect(snap.leaderboard).toEqual([]);
  });

  it("opens only the latest song after rapid switches without cutting the settlement short", () => {
    const engine = new RatingEngine(settings({ overlapPolicy: "queue" }));
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "8", 1_000), 1_000);
    engine.observePlayback(playback(B, 20_000), 20_000);
    engine.observePlayback(playback(C, 22_000), 22_000);
    expect(engine.snapshot(22_000).finalRating?.track.id).toBe("A");
    expect(engine.snapshot(30_000).rating?.track.id).toBe("C");
    expect(engine.exportLeaderboard()).toHaveLength(1);
  });

  it("settles a song that received votes when it is switched away, even before the minimum play time", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "8", 1_000), 1_000);
    engine.observePlayback(playback(B, 14_999), 14_999);
    const snap = engine.snapshot(14_999);
    expect(snap.finalRating?.track.id).toBe("A");
    expect(snap.finalRating?.voterCount).toBe(1);
    expect(snap.leaderboard).toHaveLength(1);
    expect(engine.snapshot(30_000).rating?.track.id).toBe("B");
  });

  it("quietly discards a song without votes that changed before the minimum play time", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.observePlayback(playback(B, 14_999), 14_999);
    const snap = engine.snapshot(14_999);
    expect(snap.rating?.track.id).toBe("B");
    expect(snap.finalRating).toBeNull();
    expect(snap.leaderboard).toEqual([]);
  });

  it("keeps votes across pauses and long pauses, excluding pause time from play time", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    const id = engine.snapshot(0).rating?.sessionId;
    engine.ingestChat(vote("1", "8", 5_000), 5_000);
    engine.observePlayback(playback(A, 10_000, "paused", 10_000), 10_000);

    const paused = engine.snapshot(1_000_000);
    expect(paused.phase).toBe("rating");
    expect(paused.rating?.sessionId).toBe(id);
    expect(paused.rating?.voterCount).toBe(1);

    engine.observePlayback(playback(A, 1_000_000, "playing", 10_000), 1_000_000);
    expect(engine.snapshot(1_000_000).rating?.sessionId).toBe(id);
    engine.observePlayback(playback(B, 1_004_999), 1_004_999);
    // Switching away settles the paused song with the votes it had at that moment.
    const board = engine.exportLeaderboard();
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ voterCount: 1, average: 8 });
  });

  it("does not open a rating until a waiting track actually plays", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(null, 0), 0);
    expect(engine.snapshot(0).phase).toBe("docked");
    engine.observePlayback(playback(A, 1_000, "paused"), 1_000);
    expect(engine.snapshot(1_000).phase).toBe("docked");
    engine.observePlayback(playback(A, 2_000, "stopped"), 2_000);
    expect(engine.snapshot(2_000).phase).toBe("docked");
    engine.observePlayback(playback(A, 3_000), 3_000);
    expect(engine.snapshot(3_000).rating?.track.id).toBe("A");
  });

  it("keeps the session across metadata refreshes and extends it for a longer duration", () => {
    const engine = new RatingEngine(settings());
    const initial = track("A", 0);
    engine.observePlayback(playback(initial, 0), 0);
    const id = engine.snapshot(0).rating?.sessionId;
    engine.ingestChat(vote("1", "8", 1_000), 1_000);

    const refreshed = { ...initial, id: "resolved-id", durationMs: 600_000 };
    engine.observePlayback(playback(refreshed, 2_000, "playing", 2_000), 2_000);
    const snap = engine.snapshot(2_000);
    expect(snap.rating?.sessionId).toBe(id);
    expect(snap.rating?.voterCount).toBe(1);
    expect(snap.rating!.endsAt).toBeGreaterThanOrEqual(660_000);

    // Still playing after the deadline: keep accepting votes until the song actually changes.
    expect(engine.ingestChat(vote("2", "6", 700_000), 700_000).accepted).toBe(true);
    expect(engine.snapshot(700_000).rating?.sessionId).toBe(id);
  });

  it.each(["missing", "stopped"] as const)("settles a qualified song when playback stops (%s)", (kind) => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "9", 1_000), 1_000);
    const stop = kind === "missing" ? playback(null, 20_000) : playback(A, 20_000, "stopped");
    engine.observePlayback(stop, 20_000);
    expect(engine.snapshot(20_000).finalRating?.track.id).toBe("A");
    engine.observePlayback(stop, 21_000);
    expect(engine.snapshot(30_000).phase).toBe("docked");
    expect(engine.exportLeaderboard()).toHaveLength(1);

    engine.observePlayback(playback(A, 31_000), 31_000);
    expect(engine.snapshot(31_000).rating).toMatchObject({ track: A, voterCount: 0 });
  });

  it("settles early manually and does not automatically reopen the same playback", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "9", 1_000), 1_000);
    expect(engine.finishRatingEarly(2_000)).toMatchObject({ ok: true, reason: "settled", ranked: true });
    expect(engine.snapshot(2_000).phase).toBe("settlement");
    engine.observePlayback(playback(A, 3_000), 3_000);
    expect(engine.snapshot(12_000).phase).toBe("docked");
    engine.observePlayback(playback(B, 20_000), 20_000);
    expect(engine.snapshot(20_000).rating?.track.id).toBe("B");
    expect(engine.exportLeaderboard()).toHaveLength(1);
    expect(engine.finishRating(21_000)).toMatchObject({ ok: true, reason: "settled-no-votes" });
    expect(engine.snapshot(21_000).phase).toBe("docked");
    expect(engine.finishRating(21_000)).toMatchObject({ ok: false, reason: "no-active-rating" });
  });

  it("lets the streamer start manually without wiping an active round", () => {
    const engine = new RatingEngine(settings());
    expect(engine.manualTrigger(0)).toEqual({ ok: false, reason: "no-track" });
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "9", 1_000), 1_000);
    expect(engine.manualTrigger(2_000)).toMatchObject({ ok: false, reason: "already-active" });
    expect(engine.snapshot(2_000).rating?.voterCount).toBe(1);

    engine.observePlayback(playback(B, 20_000), 20_000);
    expect(engine.snapshot(20_000).phase).toBe("settlement");
    expect(engine.triggerRating(21_000)).toBe(true);
    expect(engine.snapshot(21_000).rating?.track.id).toBe("B");
    engine.finishRating(22_000);

    // After an early finish, the streamer can explicitly reopen the same song.
    expect(engine.triggerRating(23_000)).toBe(true);
    expect(engine.snapshot(23_000).rating).toMatchObject({ track: B, voterCount: 0 });
  });

  it("supports a timed manual round while no music is playing", () => {
    const engine = new RatingEngine(settings());
    expect(engine.manualTrigger(0, A).ok).toBe(true);
    engine.observePlayback(playback(null, 1_000), 1_000);
    engine.ingestChat(vote("1", "7", 2_000), 2_000);
    expect(engine.snapshot(60_000).finalRating).toMatchObject({ track: A, average: 7 });
    expect(engine.snapshot(70_000).phase).toBe("docked");
  });

  it("discarding a round does not reopen it, and dismissing a settlement opens the pending song", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "9", 1_000), 1_000);
    expect(engine.skipRating(2_000)).toBe(true);
    expect(engine.exportLeaderboard()).toHaveLength(0);

    engine.observePlayback(playback(B, 3_000), 3_000);
    expect(engine.skipRating(4_000)).toBe(true);
    expect(engine.snapshot(4_000).rating?.track.id).toBe("B");

    engine.ingestChat(vote("2", "5", 5_000), 5_000);
    engine.skipRating(6_000);
    expect(engine.snapshot(16_000).phase).toBe("docked");
    engine.observePlayback(playback(B, 17_000), 17_000);
    expect(engine.snapshot(17_000).phase).toBe("docked");
    expect(engine.exportLeaderboard()).toHaveLength(0);
  });

  it("accepts a vote arriving exactly when the previous settlement ends", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "9", 1_000), 1_000);
    engine.observePlayback(playback(B, 20_000), 20_000);
    expect(engine.ingestChat(vote("2", "4", 30_000), 30_000).accepted).toBe(true);
    expect(engine.snapshot(30_000).rating).toMatchObject({ track: B, average: 4, voterCount: 1 });
  });

  it("switches from after-song to during-song while preserving previous-song votes", () => {
    const engine = new RatingEngine(legacySettings());
    engine.observePlayback(playback(A, 0), 0);
    engine.observePlayback(playback(B, 20_000), 20_000);
    engine.ingestChat(vote("1", "8", 21_000), 21_000);

    engine.updateSettings(settings());
    const snap = engine.snapshot(22_000);
    expect(snap.finalRating?.track.id).toBe("A");
    expect(snap.leaderboard[0]?.average).toBe(8);
    expect(engine.snapshot(32_000).rating?.track.id).toBe("B");
  });

  it("switches from during-song to after-song without duplicating the live round", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("1", "8", 1_000), 1_000);
    engine.updateSettings(settings({ ratingTimingMode: "after-song" }));
    expect(engine.snapshot(2_000).rating?.voterCount).toBe(1);

    engine.observePlayback(playback(B, 20_000), 20_000);
    expect(engine.snapshot(20_000)).toMatchObject({ phase: "settlement", rating: null });
    expect(engine.snapshot(30_000).phase).toBe("docked");
    expect(engine.exportLeaderboard()).toHaveLength(1);

    engine.observePlayback(playback(C, 40_000), 40_000);
    expect(engine.snapshot(40_000).rating?.track.id).toBe("B");
    expect(engine.snapshot(100_000).phase).toBe("docked");
  });
});

describe.each([
  ["explicit after-song", legacySettings()],
  ["explicit after-song setting", settings({ ratingTimingMode: "after-song" })],
] as const)("after-song compatibility (%s)", (_name, config) => {
  it("waits until the song ends and uses the fixed rating duration", () => {
    const engine = new RatingEngine(config);
    engine.observePlayback(playback(A, 0), 0);
    expect(engine.snapshot(0).phase).toBe("docked");
    expect(engine.ingestChat(vote("1", "8", 1_000), 1_000).reason).toBe("no-active-rating");

    engine.observePlayback(playback(B, 20_000), 20_000);
    expect(engine.snapshot(20_000).rating).toMatchObject({ track: A, endsAt: 80_000, durationMs: 60_000 });
    engine.ingestChat(vote("1", "7", 21_000), 21_000);
    engine.ingestChat(vote("1", "9", 22_000), 22_000);
    expect(engine.snapshot(80_000).finalRating).toMatchObject({ track: A, average: 9, voterCount: 1 });
    expect(engine.snapshot(90_000).phase).toBe("docked");
  });

  it("preserves legacy manual start, finish and overlap queue behavior", () => {
    const engine = new RatingEngine({ ...config, overlapPolicy: "queue" });
    engine.observePlayback(playback(A, 0), 0);
    engine.observePlayback(playback(B, 5_000), 5_000);
    expect(engine.snapshot(5_000).phase).toBe("docked");

    expect(engine.triggerRating(6_000)).toBe(true);
    expect(engine.manualTrigger(6_000)).toMatchObject({ ok: false, reason: "already-active" });
    engine.observePlayback(playback(C, 30_000), 30_000);
    expect(engine.snapshot(30_000).queuedCount).toBe(1);
    engine.ingestChat(vote("1", "8", 31_000), 31_000);
    expect(engine.finishRating(32_000)).toMatchObject({ ok: true, ranked: true });
    expect(engine.snapshot(42_000).rating?.track.id).toBe("B");
  });
});
