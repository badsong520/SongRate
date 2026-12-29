import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSongRateApp, type SongRateApp } from "../src/server/index.js";
import type { LiveState } from "../src/shared/types.js";

async function waitFor(
  base: string,
  predicate: (state: LiveState) => boolean,
  timeoutMs = 16_000,
): Promise<LiveState> {
  const started = Date.now();
  let last: LiveState | null = null;
  while (Date.now() - started < timeoutMs) {
    last = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for state: ${JSON.stringify({ phase: last?.phase, board: last?.leaderboard.length })}`);
}

describe("two-song consecutive rating loop", () => {
  let app: SongRateApp;
  let base = "";

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-loop-"));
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
    await fetch(`${base}/api/leaderboard/reset`, { method: "POST" });
  });

  afterAll(async () => {
    await app.close();
  });

  it("rates two songs in a row and lists both on the leaderboard", async () => {
    const first = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
    const song1 = first.playback.track?.title;
    expect(song1).toBeTruthy();

    await fetch(`${base}/api/sim/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "next" }),
    });
    const rating1 = await waitFor(base, (state) => state.phase === "rating" && state.rating?.track.title === song1);
    expect(rating1.rating?.track.title).toBe(song1);

    await fetch(`${base}/api/sim/viewers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ count: 8 }),
    });
    const afterFirst = await waitFor(
      base,
      (state) => state.phase === "docked" && state.leaderboard.some((entry) => entry.track.title === song1),
    );
    expect(afterFirst.leaderboard).toHaveLength(1);
    expect(afterFirst.finalRating).toBeNull();

    const song2 = afterFirst.playback.track?.title;
    expect(song2).toBeTruthy();
    expect(song2).not.toBe(song1);

    await fetch(`${base}/api/sim/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "next" }),
    });
    await waitFor(base, (state) => state.phase === "rating" && state.rating?.track.title === song2);
    await fetch(`${base}/api/chat/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "mock", userId: "v1", username: "观众1", message: "9" }),
    });
    await fetch(`${base}/api/chat/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "mock", userId: "v2", username: "观众2", message: "7" }),
    });

    const done = await waitFor(
      base,
      (state) =>
        state.phase === "docked" &&
        state.leaderboard.length === 2 &&
        state.leaderboard.some((entry) => entry.track.title === song1) &&
        state.leaderboard.some((entry) => entry.track.title === song2),
    );
    expect(done.leaderboard.map((entry) => entry.track.title).sort()).toEqual([song1, song2].sort());
    expect(done.rating).toBeNull();
    expect(done.finalRating).toBeNull();
  }, 45_000);
});
