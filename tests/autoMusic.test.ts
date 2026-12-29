import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSongRateApp, type SongRateApp } from "../src/server/index.js";
import type { LiveState } from "../src/shared/types.js";

async function waitFor(base: string, predicate: (state: LiveState) => boolean, timeoutMs = 8000): Promise<LiveState> {
  const started = Date.now();
  let last: LiveState | null = null;
  while (Date.now() - started < timeoutMs) {
    last = (await (await fetch(`${base}/api/state`)).json()) as LiveState;
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out: ${JSON.stringify({ source: last?.playback.track?.source, title: last?.playback.track?.title, detail: last?.musicStatus.detail })}`);
}

describe("auto music source fallback", () => {
  let app: SongRateApp;
  let base = "";
  let fakePort = 0;
  const fake = createServer((req, res) => {
    if ((req.url || "").startsWith("/api/query")) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({
        player: { hasSong: true, isPaused: false, seekbarCurrentPosition: 3 },
        track: { id: "qq-auto", title: "晴天", author: "周杰伦", album: "叶惠美", cover: "", duration: 269 },
      }));
      return;
    }
    res.statusCode = 404;
    res.end();
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", () => resolve()));
    const address = fake.address();
    fakePort = typeof address === "object" && address ? address.port : 0;
    const dir = mkdtempSync(join(tmpdir(), "songrate-auto-"));
    app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    base = `http://127.0.0.1:${app.port}`;
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve, reject) => fake.close((error) => (error ? reject(error) : resolve())));
  });

  it("falls back to demo playback, then switches when Now Playing appears", async () => {
    await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        musicSource: "auto",
        connections: { nowPlayingUrl: "http://127.0.0.1:9" },
      }),
    });
    const demo = await waitFor(base, (state) => state.playback.track?.source === "demo");
    expect(demo.musicStatus.detail).toContain("demo preview");
    expect(demo.playback.track?.title).toBeTruthy();

    await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        musicSource: "auto",
        connections: { nowPlayingUrl: `http://127.0.0.1:${fakePort}` },
      }),
    });
    const live = await waitFor(base, (state) => state.playback.track?.title === "晴天" && state.playback.track.source === "now-playing");
    expect(live.musicStatus.detail).toContain("Now Playing");
  }, 20_000);
});
