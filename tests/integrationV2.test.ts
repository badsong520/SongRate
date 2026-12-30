import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSongRateApp } from "../src/server/index.js";
import { SettingsStore } from "../src/server/settingsStore.js";
import { AutoMusicSource } from "../src/server/music/auto.js";
import { DemoMusicSource } from "../src/server/music/demo.js";
import { LyricsProvider, lyricCacheKey } from "../src/server/music/lyricsProvider.js";
import { WebIngestMusicAdapter } from "../src/server/music/webIngest.js";
import type { LiveState } from "../src/shared/types.js";

async function startApp(musicSource = "demo") {
  const dir = mkdtempSync(join(tmpdir(), "songrate-v2-"));
  const settingsPath = join(dir, "settings.json");
  const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: true });
  const base = "http://127.0.0.1:" + app.port;
  await fetch(base + "/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ musicSource, connections: { nowPlayingUrl: "http://127.0.0.1:9" } }),
  });
  return { app, base, dir, settingsPath };
}

const state = async (base: string) => (await (await fetch(base + "/api/state")).json()) as LiveState;

describe("POST /api/music/ingest", () => {
  it("accepts a valid heartbeat, rejects a missing title with 400, and answers CORS preflight", async () => {
    const { app, base } = await startApp("auto");
    try {
      const preflight = await fetch(base + "/api/music/ingest", {
        method: "OPTIONS",
        headers: { Origin: "https://music.163.com", "Access-Control-Request-Method": "POST" },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
      expect(preflight.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
      expect(preflight.headers.get("access-control-allow-headers")).toBe("Content-Type");

      const ok = await fetch(base + "/api/music/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://y.qq.com" },
        body: JSON.stringify({
          title: "网页桥接测试曲",
          artist: "测试歌手",
          durationMs: 200000,
          positionMs: 5000,
          state: "playing",
          source: "qq",
          lyricsLrc: "[00:00.00]第一句歌词\n[00:10.00]第二句歌词",
        }),
      });
      expect(ok.status).toBe(200);
      expect(ok.headers.get("access-control-allow-origin")).toBe("*");
      const body = (await ok.json()) as { ok: boolean; playback: { track: { title: string } | null } };
      expect(body.ok).toBe(true);
      expect(body.playback.track?.title).toBe("网页桥接测试曲");

      const live = await state(base);
      expect(live.playback.track?.title).toBe("网页桥接测试曲");
      expect(live.playback.track?.source).toContain("web");
      expect(live.playback.lyric.hasLyric).toBe(true);

      const bad = await fetch(base + "/api/music/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ artist: "没有歌名" }),
      });
      expect(bad.status).toBe(400);
      const badBody = (await bad.json()) as { ok: boolean; error: string };
      expect(badBody.ok).toBe(false);
      expect(badBody.error).toMatch(/title/i);

      const notObject = await fetch(base + "/api/music/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(["not", "an", "object"]),
      });
      expect(notObject.status).toBe(400);
    } finally {
      await app.close();
    }
  });
});

describe("recent chat feed in /api/state", () => {
  it("records accepted and rejected chat messages with lastChatReceivedAt", async () => {
    const { app, base } = await startApp("demo");
    try {
      const before = await state(base);
      expect(before.recentMessages).toEqual([]);
      expect(before.lastChatReceivedAt).toBeNull();

      const send = (message: string, username: string) =>
        fetch(base + "/api/chat/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ platform: "ingest", userId: username, username, message }),
        });

      expect((await send("这首歌真好听", "路人甲")).status).toBe(200);
      await fetch(base + "/api/rating/trigger", { method: "POST" });
      expect((await send("9", "评分观众")).status).toBe(200);

      const live = await state(base);
      expect(live.lastChatReceivedAt).toBeTypeOf("number");
      const texts = live.recentMessages.map((m) => m.message);
      expect(texts).toContain("这首歌真好听");
      expect(texts).toContain("9");
      const rejected = live.recentMessages.find((m) => m.message === "这首歌真好听")!;
      expect(rejected.accepted).toBe(false);
      expect(rejected.parsedScore).toBeNull();
      expect(rejected.username).toBe("路人甲");
      const scored = live.recentMessages.find((m) => m.message === "9")!;
      expect(scored.parsedScore).toBe(9);
      expect(typeof scored.accepted).toBe("boolean");
      expect(typeof scored.reason).toBe("string");
    } finally {
      await app.close();
    }
  });

  it("records simulated votes in demo mode", async () => {
    const { app, base } = await startApp("demo");
    try {
      const res = await fetch(base + "/api/sim/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "模拟观众", message: "8" }),
      });
      expect(res.status).toBe(200);
      const live = await state(base);
      expect(live.recentMessages.some((m) => m.platform === "mock" && m.message === "8")).toBe(true);
    } finally {
      await app.close();
    }
  });
});

describe("ratingTimingMode settings", () => {
  it("defaults to during-song, accepts both modes, rejects invalid values, and persists", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-timing-"));
    const file = join(dir, "settings.json");
    const store = new SettingsStore(file, 0);
    expect(store.get().rating.ratingTimingMode).toBe("during-song");

    expect(store.update({ rating: { ratingTimingMode: "during-song" } }).rating.ratingTimingMode).toBe("during-song");
    expect(store.update({ rating: { ratingDurationSec: 45 } }).rating.ratingTimingMode).toBe("during-song");
    expect(store.update({ rating: { ratingTimingMode: "whenever" } }).rating.ratingTimingMode).toBe("during-song");
    expect(store.update({ rating: { ratingTimingMode: 1 } }).rating.ratingTimingMode).toBe("during-song");
    expect(store.update({ rating: { ratingTimingMode: "after-song" } }).rating.ratingTimingMode).toBe("after-song");
    store.update({ rating: { ratingTimingMode: "during-song" } });
    store.flush();

    const saved = JSON.parse(readFileSync(file, "utf8")) as { rating: { ratingTimingMode: string } };
    expect(saved.rating.ratingTimingMode).toBe("during-song");
    expect(new SettingsStore(file, 0).get().rating.ratingTimingMode).toBe("during-song");

    writeFileSync(file, JSON.stringify({ rating: { ratingTimingMode: "bogus" } }));
    expect(new SettingsStore(file, 0).get().rating.ratingTimingMode).toBe("during-song");
  });

  it("round-trips through the settings API and live state", async () => {
    const { app, base } = await startApp("demo");
    try {
      const put = await fetch(base + "/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: { ratingTimingMode: "during-song" } }),
      });
      expect(((await put.json()) as { rating: { ratingTimingMode: string } }).rating.ratingTimingMode).toBe("during-song");
      expect((await state(base)).settings.rating.ratingTimingMode).toBe("during-song");
      const invalid = await fetch(base + "/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: { ratingTimingMode: "later" } }),
      });
      expect(((await invalid.json()) as { rating: { ratingTimingMode: string } }).rating.ratingTimingMode).toBe("during-song");
    } finally {
      await app.close();
    }
  });
});

describe("AutoMusicSource lyric enrichment", () => {
  it("fills empty lyrics (as Windows SMTC provides) from the LyricsProvider cache", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-lyrics-"));
    const title = "千本桜";
    const artist = "初音ミク";
    const durationMs = 244000;
    const now = Date.now();
    writeFileSync(
      join(dir, "lyrics-cache.json"),
      JSON.stringify({
        version: 1,
        savedAt: now,
        entries: {
          [lyricCacheKey(title, artist, durationMs)]: {
            lrc: "[00:00.00]大胆不敵にハイカラ革命\n[00:05.00]磊々落々らいらくらく",
            fetchedAt: now,
            lastUsedAt: now,
          },
        },
      }),
    );
    const lyricsProvider = new LyricsProvider({
      dataDir: dir,
      fetchImpl: async () => {
        throw new Error("network disabled in test");
      },
    });
    // Bridge payload without inline lyrics and a bridge adapter without its own provider:
    // the snapshot it produces has an empty lyric, like SMTC.
    const webIngest = new WebIngestMusicAdapter();
    webIngest.ingest({ title, artist, durationMs, positionMs: 6000, state: "paused" });
    expect(webIngest.getSnapshot().lyric.hasLyric).toBe(false);

    const auto = new AutoMusicSource("http://127.0.0.1:9", new DemoMusicSource(), false, { webIngest, lyricsProvider });
    const snap = auto.getSnapshot();
    expect(snap.track?.title).toBe(title);
    expect(snap.lyric.hasLyric).toBe(true);
    expect(snap.lyric.currentLine).toBe("磊々落々らいらくらく");

    const plain = new AutoMusicSource("http://127.0.0.1:9", new DemoMusicSource(), false, { webIngest });
    expect(plain.getSnapshot().lyric.hasLyric).toBe(false);
  });

  it("prefers an active web bridge over demo fallback", () => {
    const webIngest = new WebIngestMusicAdapter();
    webIngest.ingest({ title: "桥接优先", artist: "A", state: "playing" });
    const auto = new AutoMusicSource("http://127.0.0.1:9", new DemoMusicSource(), true, { webIngest });
    expect(auto.getSnapshot().track?.title).toBe("桥接优先");
    expect(auto.getStatus().detail).toContain("web player bridge");
  });
});
