import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createSongRateApp, type SongRateApp } from "../src/server/index.js";
import type { LiveState } from "../src/shared/types.js";

function waitForState(socket: WebSocket, predicate: (state: LiveState) => boolean, timeoutMs = 4000): Promise<LiveState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for overlay state")), timeoutMs);
    const onMessage = (raw: WebSocket.RawData) => {
      const payload = JSON.parse(String(raw)) as { state?: LiveState };
      if (payload.state && predicate(payload.state)) {
        clearTimeout(timer);
        socket.off("message", onMessage);
        resolve(payload.state);
      }
    };
    socket.on("message", onMessage);
  });
}

describe("server-synced module positions", () => {
  let app: SongRateApp;
  let base = "";

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-sync-"));
    app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    base = `http://127.0.0.1:${app.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it("broadcasts dragged module positions and reset to overlay clients", async () => {
    const socket = new WebSocket(`${base.replace("http", "ws")}/ws/live`);
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    });

    const placed = waitForState(
      socket,
      (state) => state.settings.overlay.modulePositions.rating?.xPct === 21.88 && state.settings.overlay.modulePositions.rating?.dockSide === "right",
    );
    const saved = await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        overlay: {
          modulePositions: {
            nowPlaying: { x: 40, y: 80, dockSide: "left", collapsed: false },
            rating: { x: 420, y: 260, dockSide: "right", collapsed: true },
            leaderboard: { x: 64, y: 480, dockSide: null, collapsed: false },
          },
        },
      }),
    });
    expect(saved.ok).toBe(true);
    const live = await placed;
    expect(live.settings.overlay.modulePositions.nowPlaying).toMatchObject({ xPct: 2.08, yPct: 7.41, dockSide: "left" });
    expect(live.settings.overlay.modulePositions.rating?.collapsed).toBe(true);

    const resetWait = waitForState(
      socket,
      (state) =>
        state.settings.overlay.modulePositions.nowPlaying === null &&
        state.settings.overlay.modulePositions.rating === null &&
        state.settings.overlay.modulePositions.leaderboard === null,
    );
    const reset = await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        overlay: { modulePositions: { nowPlaying: null, rating: null, leaderboard: null } },
      }),
    });
    expect(reset.ok).toBe(true);
    const cleared = await resetWait;
    expect(cleared.settings.overlay.modulePositions.rating).toBeNull();
    socket.close();
  });
});
