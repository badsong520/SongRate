import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatSessionRanking } from "../src/shared/leaderboardText.js";
import { createSongRateApp, type SongRateApp } from "../src/server/index.js";
import type { LeaderboardEntry, LiveState } from "../src/shared/types.js";

const sample: LeaderboardEntry[] = [
  {
    rank: 1,
    sessionId: "s1",
    track: {
      id: "t1",
      title: "夜航星",
      artist: "示例歌手",
      album: "",
      coverUrl: null,
      durationMs: 180000,
      source: "demo",
    },
    average: 9.2,
    voterCount: 12,
    distribution: [],
    lockedAt: 1,
    skipped: false,
  },
  {
    rank: 2,
    sessionId: "s2",
    track: {
      id: "t2",
      title: "Skipped Song",
      artist: "Nobody",
      album: "",
      coverUrl: null,
      durationMs: 120000,
      source: "demo",
    },
    average: null,
    voterCount: 0,
    distribution: [],
    lockedAt: 2,
    skipped: true,
  },
];

describe("session ranking text", () => {
  it("formats a clean bilingual TOP list and skips empty rows", () => {
    expect(formatSessionRanking(sample, "zh")).toBe(
      "SongRate 本场榜单\n1. 夜航星 — 示例歌手  9.2  (12 票)",
    );
    expect(formatSessionRanking(sample, "en")).toBe(
      "SongRate session ranking\n1. 夜航星 — 示例歌手  9.2  (12 votes)",
    );
    expect(formatSessionRanking([], "zh")).toBe("本场还没有上榜歌曲。");
    expect(formatSessionRanking([], "en")).toBe("No ranked songs this session.");
  });
});

describe("clear session leaderboard", () => {
  let app: SongRateApp;
  let base = "";

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-clear-"));
    app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    base = `http://127.0.0.1:${app.port}`;
    await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        musicSource: "demo",
        rating: { minPlayDurationSec: 0, ratingDurationSec: 5, settlementDurationSec: 5 , ratingTimingMode: "after-song" },
      }),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it("clears the current session board through /api/leaderboard/clear", async () => {
    await fetch(`${base}/api/sim/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "next" }),
    });
    const started = Date.now();
    let rating = false;
    while (Date.now() - started < 8_000) {
      const state = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
      if (state.phase === "rating") {
        rating = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    expect(rating).toBe(true);
    await fetch(`${base}/api/chat/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "mock", userId: "clear-1", username: "观众", message: "9" }),
    });
    const settleStarted = Date.now();
    let ranked = false;
    while (Date.now() - settleStarted < 12_000) {
      const state = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
      if (state.leaderboard.length > 0) {
        ranked = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    expect(ranked).toBe(true);

    const cleared = (await (
      await fetch(`${base}/api/leaderboard/clear`, { method: "POST" })
    ).json()) as { ok: boolean; leaderboard: unknown[]; state: LiveState };
    expect(cleared.ok).toBe(true);
    expect(cleared.leaderboard).toEqual([]);
    expect(cleared.state.leaderboard).toEqual([]);
    expect(cleared.state.leaderboardVisible).toBe(false);

    const after = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
    expect(after.leaderboard).toEqual([]);
  }, 20_000);
});
