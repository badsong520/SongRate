import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type ChatEvent, type PlaybackSnapshot, type TrackInfo } from "../src/shared/types.js";
import { RatingEngine } from "../src/server/rating/engine.js";

function track(id: string, title: string): TrackInfo {
  return {
    id,
    title,
    artist: "Artist",
    album: "Album",
    coverUrl: null,
    durationMs: 180000,
    source: "demo",
  };
}

function playing(item: TrackInfo | null, now: number): PlaybackSnapshot {
  return {
    track: item,
    state: item ? "playing" : "none",
    positionMs: 0,
    updatedAt: now,
    lyric: { currentLine: null, nextLine: null, hasLyric: false },
  };
}

function vote(userId: string, message: string, timestamp: number): ChatEvent {
  return { platform: "mock", userId, username: userId, message, timestamp };
}

describe("RatingEngine", () => {
  it("opens a rating window after a qualified track change", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const, minPlayDurationSec: 15, ratingDurationSec: 60 });
    const a = track("a", "Song A");
    const b = track("b", "Song B");
    engine.observePlayback(playing(a, 0), 0);
    engine.observePlayback(playing(a, 16_000), 16_000);
    engine.observePlayback(playing(b, 16_000), 16_000);
    const snap = engine.snapshot(16_000);
    expect(snap.phase).toBe("rating");
    expect(snap.rating?.track.title).toBe("Song A");
  });

  it("skips rating when the song was played too briefly", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const, minPlayDurationSec: 15 });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    engine.observePlayback(playing(track("a", "Song A"), 5_000), 5_000);
    engine.observePlayback(playing(track("b", "Song B"), 5_000), 5_000);
    expect(engine.snapshot(5_000).phase).toBe("docked");
  });

  it("keeps each viewer's latest score", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const, minPlayDurationSec: 0, dedupeMode: "latest" });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    engine.observePlayback(playing(track("b", "Song B"), 1_000), 1_000);
    engine.ingestChat(vote("u1", "6", 1_100), 1_100);
    engine.ingestChat(vote("u1", "9", 1_200), 1_200);
    engine.ingestChat(vote("u2", "8", 1_300), 1_300);
    const snap = engine.snapshot(1_400);
    expect(snap.rating?.voterCount).toBe(2);
    expect(snap.rating?.average).toBe(8.5);
  });

  it("locks the score when the timer expires and ranks the leaderboard", () => {
    const engine = new RatingEngine({
      ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const,
      minPlayDurationSec: 0,
      ratingDurationSec: 60,
      settlementDurationSec: 30,
      finalDisplaySec: 30,
    });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    engine.observePlayback(playing(track("b", "Song B"), 1_000), 1_000);
    engine.ingestChat(vote("u1", "10", 2_000), 2_000);
    engine.ingestChat(vote("u2", "8", 2_100), 2_100);
    const locked = engine.snapshot(61_000);
    expect(locked.phase).toBe("settlement");
    expect(locked.finalRating?.average).toBe(9);
    expect(locked.finalRating?.durationMs).toBe(30_000);
    expect(locked.leaderboard[0]?.track.title).toBe("Song A");
    expect(locked.leaderboard[0]?.rank).toBe(1);
    expect(engine.snapshot(90_000).phase).toBe("settlement");
    const hidden = engine.snapshot(91_000);
    expect(hidden.phase).toBe("docked");
    expect(hidden.finalRating).toBeNull();
  });

  it("moves from rating to settlement to docked using settlementDurationSec", () => {
    const engine = new RatingEngine({
      ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const,
      minPlayDurationSec: 0,
      ratingDurationSec: 10,
      settlementDurationSec: 5,
      finalDisplaySec: 5,
    });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    engine.observePlayback(playing(track("b", "Song B"), 1_000), 1_000);
    expect(engine.snapshot(1_000).phase).toBe("rating");
    engine.ingestChat(vote("u1", "9", 1_200), 1_200);
    const settled = engine.snapshot(11_000);
    expect(settled.phase).toBe("settlement");
    expect(settled.finalRating?.average).toBe(9);
    expect(settled.rating).toBeNull();
    expect(engine.snapshot(15_500).phase).toBe("settlement");
    const docked = engine.snapshot(16_000);
    expect(docked.phase).toBe("docked");
    expect(docked.finalRating).toBeNull();
    expect(docked.leaderboard[0]?.average).toBe(9);
  });

  it("finalizes an active window when tracks overlap", () => {
    const engine = new RatingEngine({
      ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const,
      minPlayDurationSec: 0,
      overlapPolicy: "finalize",
      ratingDurationSec: 60,
    });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    engine.observePlayback(playing(track("b", "Song B"), 1_000), 1_000);
    engine.ingestChat(vote("u1", "7", 1_500), 1_500);
    engine.observePlayback(playing(track("b", "Song B"), 5_000), 5_000);
    engine.observePlayback(playing(track("c", "Song C"), 5_000), 5_000);
    const snap = engine.snapshot(5_000);
    expect(snap.leaderboard[0]?.track.title).toBe("Song A");
    expect(snap.rating?.track.title).toBe("Song B");
  });

  it("does not treat a duration-only metadata refresh as a track change", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const, minPlayDurationSec: 0 });
    const first = { ...track("np-1", "Song A"), durationMs: 300000, source: "now-playing" };
    const refreshed = { ...first, durationMs: 246000 };
    engine.observePlayback(playing(first, 0), 0);
    engine.observePlayback(playing(refreshed, 5_000), 5_000);
    expect(engine.snapshot(5_000).phase).toBe("docked");
  });

  it("rates two consecutive songs and ranks both on the leaderboard", () => {
    const engine = new RatingEngine({
      ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const,
      minPlayDurationSec: 0,
      ratingDurationSec: 60,
      settlementDurationSec: 30,
      finalDisplaySec: 30,
    });
    const a = track("a", "Song A");
    const b = track("b", "Song B");
    const c = track("c", "Song C");

    engine.observePlayback(playing(a, 0), 0);
    engine.observePlayback(playing(b, 1_000), 1_000);
    expect(engine.snapshot(1_000).rating?.track.title).toBe("Song A");
    engine.ingestChat(vote("u1", "9", 1_200), 1_200);
    engine.ingestChat(vote("u2", "7", 1_300), 1_300);
    const firstLocked = engine.snapshot(61_000);
    expect(firstLocked.phase).toBe("settlement");
    expect(firstLocked.finalRating?.average).toBe(8);
    expect(engine.snapshot(91_000).phase).toBe("docked");

    engine.observePlayback(playing(b, 92_000), 92_000);
    engine.observePlayback(playing(c, 93_000), 93_000);
    expect(engine.snapshot(93_000).rating?.track.title).toBe("Song B");
    engine.ingestChat(vote("u3", "10", 93_200), 93_200);
    engine.ingestChat(vote("u4", "6", 93_300), 93_300);
    const secondLocked = engine.snapshot(153_000);
    expect(secondLocked.phase).toBe("settlement");
    expect(secondLocked.finalRating?.track.title).toBe("Song B");
    expect(secondLocked.finalRating?.average).toBe(8);
    const board = engine.snapshot(183_000);
    expect(board.phase).toBe("docked");
    expect(board.leaderboard.map((entry) => entry.track.title).sort()).toEqual(["Song A", "Song B"]);
    expect(board.leaderboard).toHaveLength(2);
  });

  it("can trigger and skip rating manually", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const, minPlayDurationSec: 30 });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    expect(engine.triggerRating(1_000)).toBe(true);
    expect(engine.snapshot(1_000).phase).toBe("rating");
    expect(engine.skipRating(1_500)).toBe(true);
    expect(engine.snapshot(1_500).phase).toBe("settlement");
    expect(engine.exportLeaderboard()).toHaveLength(0);
  });

  it("quietly hides a finished rating with zero votes", () => {
    const engine = new RatingEngine({
      ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const,
      minPlayDurationSec: 0,
      ratingDurationSec: 60,
      settlementDurationSec: 30,
    });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    engine.observePlayback(playing(track("b", "Song B"), 1_000), 1_000);
    const locked = engine.snapshot(61_000);
    expect(locked.phase).toBe("docked");
    expect(locked.finalRating).toBeNull();
    expect(locked.leaderboard).toHaveLength(0);
  });

  it("counts anonymous Bilibili viewers separately when uid is 0", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" as const, minPlayDurationSec: 0, dedupeMode: "latest" });
    engine.observePlayback(playing(track("a", "Song A"), 0), 0);
    engine.observePlayback(playing(track("b", "Song B"), 1_000), 1_000);
    engine.ingestChat({ platform: "bilibili", userId: "0", username: "甲***", message: "8", timestamp: 1_100 }, 1_100);
    engine.ingestChat({ platform: "bilibili", userId: "0", username: "乙***", message: "10", timestamp: 1_200 }, 1_200);
    const snap = engine.snapshot(1_300);
    expect(snap.rating?.voterCount).toBe(2);
    expect(snap.rating?.average).toBe(9);
  });
});
