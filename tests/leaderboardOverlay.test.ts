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
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(`Timed out waiting for state: ${JSON.stringify({ phase: last?.phase, visible: last?.leaderboardVisible })}`);
}

describe("overlay leaderboard visibility", () => {
  let app: SongRateApp;
  let base = "";

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-board-"));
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
        overlay: { showLeaderboard: true, leaderboardAutoPeek: true, leaderboardPeekSec: 2, leaderboardMaxItems: 5 },
      }),
    });
    await fetch(`${base}/api/leaderboard/reset`, { method: "POST" });
  });

  afterAll(async () => {
    await app.close();
  });

  it("toggles leaderboard visibility live and auto-peeks after settlement", async () => {
    const initial = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
    expect(initial.leaderboardVisible).toBe(false);
    expect(initial.settings.overlay.leaderboardMaxItems).toBe(5);

    const shown = (await (
      await fetch(`${base}/api/overlay/leaderboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visible: true }),
      })
    ).json()) as { leaderboardVisible: boolean };
    expect(shown.leaderboardVisible).toBe(true);

    const hidden = (await (
      await fetch(`${base}/api/overlay/leaderboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toggle: true }),
      })
    ).json()) as { leaderboardVisible: boolean };
    expect(hidden.leaderboardVisible).toBe(false);

    const song1 = initial.playback.track?.title;
    await fetch(`${base}/api/sim/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "next" }),
    });
    await waitFor(base, (state) => state.phase === "rating" && state.rating?.track.title === song1);
    await fetch(`${base}/api/chat/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "mock", userId: "v1", username: "观众1", message: "9" }),
    });

    const settled = await waitFor(base, (state) => state.phase === "settlement");
    expect(settled.leaderboardVisible).toBe(false);

    const peeked = await waitFor(base, (state) => state.phase === "docked" && state.leaderboardVisible);
    expect(peeked.leaderboard[0]?.track.title).toBe(song1);

    const collapsed = await waitFor(base, (state) => state.phase === "docked" && !state.leaderboardVisible, 6_000);
    expect(collapsed.leaderboardVisible).toBe(false);
  }, 30_000);
});
