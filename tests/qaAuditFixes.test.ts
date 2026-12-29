import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSongRateApp } from "../src/server/index.js";
import { LyricsProvider, lyricCacheKey } from "../src/server/music/lyricsProvider.js";
import { WebIngestMusicAdapter } from "../src/server/music/webIngest.js";
import { mergeSettings, SettingsStore } from "../src/server/settingsStore.js";
import { DEFAULT_SETTINGS, type LiveState } from "../src/shared/types.js";

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("QA audit fixes", () => {
  it("logs POST /api/chat/ingest messages to the runtime log", async () => {
    const dir = tempDir("songrate-qa-chat-");
    const settingsPath = join(dir, "settings.json");
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: false });
    try {
      const base = "http://127.0.0.1:" + app.port;
      const res = await fetch(base + "/api/chat/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: "ingest", username: "qa-http", message: "runtime-log-probe-7" }),
      });
      expect(res.status).toBe(200);
      const logPath = join(dir, "logs", "songrate-runtime.log");
      expect(existsSync(logPath)).toBe(true);
      const log = readFileSync(logPath, "utf8");
      expect(log).toContain("runtime-log-probe-7");
      expect(log).toContain("[chat.message]");
    } finally {
      await app.close();
    }
  });

  it("does not negative-cache a 404 get followed by a transient search error", async () => {
    let now = 0;
    let searchStatus = 429;
    let calls = 0;
    const provider = new LyricsProvider({
      errorCooldownMs: 60_000,
      now: () => now,
      fetchImpl: async (url) => {
        calls += 1;
        if (url.includes("/api/get")) return jsonResponse({ message: "not found" }, 404);
        if (searchStatus !== 200) return jsonResponse({ message: "slow down" }, searchStatus);
        return jsonResponse([]);
      },
    });
    const track = { id: "t", title: "Transient Song", artist: "QA", album: "", coverUrl: null, durationMs: 180000, source: "test" };
    const outcome = await provider.fetchTrack(track);
    expect(outcome.kind).toBe("error");
    expect(provider.hasCached(track)).toBe(false);

    const beforeCooldown = calls;
    provider.getLyricState(track, 0);
    await provider.whenIdle();
    expect(calls).toBe(beforeCooldown);

    now = 60_001;
    searchStatus = 503;
    const again = await provider.fetchTrack(track);
    expect(again.kind).toBe("error");
    expect(provider.hasCached(track)).toBe(false);

    now = 120_002;
    searchStatus = 200;
    const miss = await provider.fetchTrack(track);
    expect(miss.kind).toBe("missing");
    expect(provider.hasCached(track)).toBe(true);
    expect(lyricCacheKey(track.title, track.artist, track.durationMs)).toContain("transient song");
  });

  it("enriches empty lyrics when now-playing is selected explicitly", async () => {
    const upstream = createServer((req, res) => {
      if ((req.url || "").startsWith("/api/query")) {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({
          player: { hasSong: true, isPaused: false, seekbarCurrentPosition: 12 },
          track: { id: "np-qa", title: "Explicit Lyrics Song", author: "QA Singer", album: "", duration: 200 },
        }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
    const address = upstream.address();
    const npPort = typeof address === "object" && address ? address.port : 0;
    const dir = tempDir("songrate-qa-lyrics-");
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("lrclib.net")) {
        if (url.includes("/api/get")) {
          return jsonResponse({
            trackName: "Explicit Lyrics Song",
            artistName: "QA Singer",
            duration: 200,
            syncedLyrics: "[00:00.00]explicit lyric line",
          });
        }
        return jsonResponse([]);
      }
      return originalFetch(input, init);
    }) as typeof fetch;
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
      demoMode: false,
    });
    try {
      const base = "http://127.0.0.1:" + app.port;
      await fetch(base + "/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          musicSource: "now-playing",
          connections: { nowPlayingUrl: "http://127.0.0.1:" + npPort },
        }),
      });
      const started = Date.now();
      let state: LiveState | null = null;
      while (Date.now() - started < 8000) {
        state = (await (await fetch(base + "/api/state")).json()) as LiveState;
        if (state.playback.track?.title === "Explicit Lyrics Song" && state.playback.lyric.hasLyric) break;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      expect(state?.playback.track?.title).toBe("Explicit Lyrics Song");
      expect(state?.playback.lyric.hasLyric).toBe(true);
      expect(state?.playback.lyric.currentLine).toBe("explicit lyric line");
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
      await new Promise<void>((resolve, reject) => upstream.close((err) => (err ? reject(err) : resolve())));
    }
  });

  it("keeps explicit smtc selection on the same empty-lyrics enrichment path", async () => {
    const dir = tempDir("songrate-qa-smtc-");
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
      demoMode: false,
    });
    try {
      const base = "http://127.0.0.1:" + app.port;
      const saved = await fetch(base + "/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ musicSource: "smtc" }),
      });
      expect(saved.status).toBe(200);
      const state = (await (await fetch(base + "/api/state")).json()) as LiveState;
      expect(state.settings.musicSource).toBe("smtc");
      expect(state.playback.lyric).toBeTruthy();
    } finally {
      await app.close();
    }
  });

  it("normalizes null connection fields so startup cannot crash", async () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, {
      connections: {
        nowPlayingUrl: null,
        twitchChannel: null,
        bilibiliRoomId: null,
        bilibiliSessdata: null,
        tiktokUsername: 12,
        douyinWsUrl: { bad: true },
      },
    });
    expect(merged.connections.nowPlayingUrl).toBe(DEFAULT_SETTINGS.connections.nowPlayingUrl);
    expect(typeof merged.connections.nowPlayingUrl).toBe("string");
    expect(typeof merged.connections.twitchChannel).toBe("string");
    expect(typeof merged.connections.bilibiliRoomId).toBe("string");
    expect(typeof merged.connections.bilibiliSessdata).toBe("string");
    expect(typeof merged.connections.tiktokUsername).toBe("string");
    expect(typeof merged.connections.douyinWsUrl).toBe("string");

    const dir = tempDir("songrate-qa-null-");
    const settingsPath = join(dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({
      musicSource: "now-playing",
      connections: { nowPlayingUrl: null, twitchChannel: null, bilibiliRoomId: null },
    }));
    const store = new SettingsStore(settingsPath);
    expect(typeof store.get().connections.nowPlayingUrl).toBe("string");
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: false });
    try {
      const health = await fetch("http://127.0.0.1:" + app.port + "/api/health");
      expect(health.status).toBe(200);
      const put = await fetch("http://127.0.0.1:" + app.port + "/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connections: { nowPlayingUrl: null } }),
      });
      expect(put.status).toBe(200);
      const body = (await put.json()) as { connections: { nowPlayingUrl: unknown } };
      expect(typeof body.connections.nowPlayingUrl).toBe("string");
    } finally {
      await app.close();
    }
  });

  it("uses a 35 second default web-ingest TTL", () => {
    const adapter = new WebIngestMusicAdapter();
    expect(adapter.ttlMs).toBe(35_000);
    let now = 0;
    const timed = new WebIngestMusicAdapter({ now: () => now });
    timed.ingest({ title: "Song", positionMs: 0, state: "playing" });
    now = 20_000;
    expect(timed.isActive()).toBe(true);
    now = 35_000;
    expect(timed.isActive()).toBe(true);
    now = 35_001;
    expect(timed.isActive()).toBe(false);
  });

  it("rejects POST /api/sim/track with 403 in production mode", async () => {
    const dir = tempDir("songrate-qa-sim-");
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
      demoMode: false,
    });
    try {
      const res = await fetch("http://127.0.0.1:" + app.port + "/api/sim/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "next" }),
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        ok: false,
        error: "Demo track controls are disabled in production mode",
      });
    } finally {
      await app.close();
    }
  });
});
