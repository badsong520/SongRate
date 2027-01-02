import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type ChatEvent,
  type PlaybackSnapshot,
  type PlaybackState,
  type TrackInfo,
} from "../src/shared/types.js";
import { RatingEngine, type TimedRatingSettings } from "../src/server/rating/engine.js";
import { createSongRateApp } from "../src/server/index.js";

function track(id: string, durationMs = 240_000): TrackInfo {
  return { id, title: `Song ${id}`, artist: "Artist", album: "Album", coverUrl: null, durationMs, source: "smtc" };
}
const A = track("A");
const B = track("B");
const C = track("C");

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
  return {
    ...DEFAULT_SETTINGS.rating,
    ratingTimingMode: "during-song",
    minPlayDurationSec: 15,
    settlementDurationSec: 30,
    switchCooldownSec: 5,
    ...overrides,
  };
}

describe("votes during the previous song's result card", () => {
  it("collects the next song in the background after the 5s cooldown and reveals it when the result ends", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    expect(engine.ingestChat(vote("a1", "9", 6_000), 6_000).accepted).toBe(true);

    const switchedAt = 60_000;
    engine.observePlayback(playback(B, switchedAt), switchedAt);
    const justSwitched = engine.snapshot(switchedAt);
    expect(justSwitched.phase).toBe("settlement");
    expect(justSwitched.rating).toBeNull();
    expect(justSwitched.finalRating?.track.id).toBe("A");

    const early = switchedAt + 2_000;
    engine.observePlayback(playback(B, early, "playing", 2_000), early);
    expect(engine.ingestChat(vote("b1", "4", early), early)).toMatchObject({ accepted: false, reason: "cooldown" });
    expect(engine.snapshot(early).phase).toBe("settlement");
    expect(engine.snapshot(early).finalRating?.track.id).toBe("A");

    const at8 = switchedAt + 8_000;
    engine.observePlayback(playback(B, at8, "playing", 8_000), at8);
    expect(engine.ingestChat(vote("b1", "8", at8), at8)).toMatchObject({ accepted: true });
    const during8 = engine.snapshot(at8);
    expect(during8.phase).toBe("settlement");
    expect(during8.rating).toBeNull();
    expect(during8.finalRating?.track.id).toBe("A");

    const at15 = switchedAt + 15_000;
    engine.observePlayback(playback(B, at15, "playing", 15_000), at15);
    expect(engine.ingestChat(vote("b2", "6", at15), at15)).toMatchObject({ accepted: true });
    const during15 = engine.snapshot(at15);
    expect(during15.phase).toBe("settlement");
    expect(during15.rating).toBeNull();
    expect(during15.finalRating).toMatchObject({ track: A, voterCount: 1, average: 9 });

    const after = switchedAt + 30_000;
    engine.observePlayback(playback(B, after, "playing", 30_000), after);
    const revealed = engine.snapshot(after);
    expect(revealed.phase).toBe("rating");
    expect(revealed.finalRating).toBeNull();
    expect(revealed.rating).toMatchObject({ track: B, voterCount: 2, average: 7, startedAt: switchedAt });
  });

  it("reveals the background round immediately when the result card is skipped", () => {
    const engine = new RatingEngine(settings());
    engine.observePlayback(playback(A, 0), 0);
    engine.ingestChat(vote("a1", "9", 6_000), 6_000);
    engine.observePlayback(playback(B, 60_000), 60_000);
    expect(engine.ingestChat(vote("b1", "8", 68_000), 68_000).accepted).toBe(true);
    expect(engine.snapshot(68_000).phase).toBe("settlement");

    expect(engine.skipRating(69_000)).toBe(true);
    const shown = engine.snapshot(69_000);
    expect(shown.phase).toBe("rating");
    expect(shown.finalRating).toBeNull();
    expect(shown.rating).toMatchObject({ track: B, voterCount: 1, average: 8 });
    expect(engine.exportLeaderboard().map((entry) => entry.track.id)).toEqual(["A"]);
  });

  it("settles the background song if it is switched away with votes, and drops it quietly with none", () => {
    const voted = new RatingEngine(settings());
    voted.observePlayback(playback(A, 0), 0);
    voted.ingestChat(vote("a1", "9", 6_000), 6_000);
    voted.observePlayback(playback(B, 60_000), 60_000);
    expect(voted.ingestChat(vote("b1", "7", 68_000), 68_000).accepted).toBe(true);
    voted.observePlayback(playback(C, 75_000), 75_000);
    const replaced = voted.snapshot(75_000);
    expect(replaced.phase).toBe("settlement");
    expect(replaced.finalRating).toMatchObject({ track: B, voterCount: 1, average: 7 });
    expect(voted.exportLeaderboard().map((entry) => entry.track.id).sort()).toEqual(["A", "B"]);

    const empty = new RatingEngine(settings());
    empty.observePlayback(playback(A, 0), 0);
    empty.ingestChat(vote("a1", "9", 6_000), 6_000);
    empty.observePlayback(playback(B, 60_000), 60_000);
    empty.observePlayback(playback(C, 72_000), 72_000);
    const kept = empty.snapshot(72_000);
    expect(kept.phase).toBe("settlement");
    expect(kept.rating).toBeNull();
    expect(kept.finalRating?.track.id).toBe("A");
    expect(empty.exportLeaderboard().map((entry) => entry.track.id)).toEqual(["A"]);
  });

  it("does not change after-song mode: votes still wait until the rating window opens", () => {
    const engine = new RatingEngine(settings({ ratingTimingMode: "after-song", switchCooldownSec: 0 }));
    engine.observePlayback(playback(A, 0), 0);
    engine.observePlayback(playback(B, 20_000), 20_000);
    expect(engine.snapshot(20_000).rating?.track.id).toBe("A");
    engine.ingestChat(vote("a1", "8", 21_000), 21_000);
    expect(engine.snapshot(80_000).finalRating?.track.id).toBe("A");
  });
});

describe("malformed JSON and runtime log fields", () => {
  it("returns clean 400 JSON for malformed bodies and records viewer ids plus track changes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-v112-fixes-"));
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
      leaderboardPath: join(dir, "leaderboard.json"),
      demoMode: false,
    });
    try {
      const base = "http://127.0.0.1:" + app.port;
      for (const [method, path] of [
        ["POST", "/api/chat/ingest"],
        ["PUT", "/api/settings"],
        ["POST", "/api/music/ingest"],
      ] as const) {
        const res = await fetch(base + path, {
          method,
          headers: { "Content-Type": "application/json" },
          body: "{bad json",
        });
        const text = await res.text();
        expect(res.status).toBe(400);
        expect(res.headers.get("content-type") || "").toContain("application/json");
        expect(JSON.parse(text)).toEqual({ ok: false, error: "Invalid JSON" });
        expect(text).not.toContain("SyntaxError");
        expect(text).not.toContain("/workspace");
        expect(text).not.toContain("node_modules");
        expect(text).not.toMatch(/\n\s+at /);
      }

      const chat = await fetch(base + "/api/chat/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "bilibili",
          userId: "viewer-42",
          username: "观众甲",
          message: "8",
        }),
      });
      expect(chat.status).toBe(200);

      const push = async (title: string, artist: string) => {
        const res = await fetch(base + "/api/music/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, artist, state: "playing", positionMs: 1200, durationMs: 180000 }),
        });
        expect(res.status).toBe(200);
        const state = await fetch(base + "/api/state");
        expect(state.status).toBe(200);
      };
      await push("Song A", "Artist A");
      await push("Song B", "Artist B");

      const logPath = join(dir, "logs", "songrate-runtime.log");
      expect(existsSync(logPath)).toBe(true);
      const log = readFileSync(logPath, "utf8");
      const voteLine = log.split("\n").find((line) => line.includes("[rating.vote]") && line.includes("viewer-42"));
      expect(voteLine).toBeTruthy();
      expect(voteLine).toContain('"userId":"viewer-42"');
      expect(voteLine).toContain('"username":"观众甲"');
      expect(log).toContain("[playback.track_change]");
      expect(log).toContain("Song A");
      expect(log).toContain("Song B");
      const changes = log.split("\n").filter((line) => line.includes("[playback.track_change]"));
      expect(changes.some((line) => line.includes("Song A") && line.includes("Song B"))).toBe(true);
    } finally {
      await app.close();
    }
  });
});
