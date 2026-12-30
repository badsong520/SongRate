import { mkdtempSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  LyricsProvider,
  lyricCacheKey,
  parseLrc,
  resolveLyricAt,
  type FetchLike,
} from "../src/server/music/lyricsProvider.js";
import { WebIngestMusicAdapter, WebIngestError } from "../src/server/music/webIngest.js";
import { buildWebBridgeUserscript } from "../src/shared/webBridgeScript.js";
import type { TrackInfo } from "../src/shared/types.js";

const LRC = `[ti:千本桜]
[ar:黒うさP]
[00:00.50]intro
[00:12.00][01:12.345]repeat hook
[00:30.1]middle
`;

function track(partial: Partial<TrackInfo> = {}): TrackInfo {
  return {
    id: "t1",
    title: "千本桜",
    artist: "初音ミク",
    album: "",
    coverUrl: null,
    durationMs: 244000,
    source: "smtc",
    ...partial,
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "songrate-lyrics-"));
}

describe("parseLrc", () => {
  it("parses [mm:ss.xx] and [mm:ss.xxx], multi-timestamp lines, and strips metadata", () => {
    const lines = parseLrc(LRC);
    expect(lines.map((l) => [l.timeMs, l.text])).toEqual([
      [500, "intro"],
      [12000, "repeat hook"],
      [30100, "middle"],
      [72345, "repeat hook"],
    ]);
  });

  it("sorts an unsorted timeline and supports [mm:ss] and enhanced word tags", () => {
    const lines = parseLrc("[00:20]later\n[00:05.00]<00:05.00>early <00:05.50>words\n[by:someone]\n[00:10.00]   \n");
    expect(lines.map((l) => l.text)).toEqual(["early words", "later"]);
    expect(lines.map((l) => l.timeMs)).toEqual([5000, 20000]);
  });

  it("applies [offset:] (positive offset shows lyrics earlier)", () => {
    const lines = parseLrc("[offset:500]\n[00:10.00]shifted");
    expect(lines[0]!.timeMs).toBe(9500);
  });

  it("returns an empty list for empty or unsynced text", () => {
    expect(parseLrc("")).toEqual([]);
    expect(parseLrc(null)).toEqual([]);
    expect(parseLrc("just plain lyrics\nno timestamps")).toEqual([]);
  });
});

describe("resolveLyricAt", () => {
  const lines = parseLrc(LRC);

  it("returns current and next line", () => {
    expect(resolveLyricAt(lines, 600)).toEqual({ currentLine: "intro", nextLine: "repeat hook", hasLyric: true });
    expect(resolveLyricAt(lines, 12000)).toEqual({ currentLine: "repeat hook", nextLine: "middle", hasLyric: true });
    expect(resolveLyricAt(lines, 999999)).toEqual({ currentLine: "repeat hook", nextLine: null, hasLyric: true });
  });

  it("shows the upcoming first line before the first timestamp", () => {
    expect(resolveLyricAt(lines, 0)).toEqual({ currentLine: null, nextLine: "intro", hasLyric: true });
  });

  it("reports hasLyric false with null lines when there are no lyrics", () => {
    expect(resolveLyricAt([], 1000)).toEqual({ currentLine: null, nextLine: null, hasLyric: false });
  });
});

describe("LyricsProvider", () => {
  it("fetches from LRCLIB /api/get and serves the lyric state afterwards", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      return jsonResponse({ syncedLyrics: LRC, plainLyrics: "x" });
    };
    const provider = new LyricsProvider({ fetchImpl });
    expect(provider.getLyricState(track(), 13000)).toEqual({ currentLine: null, nextLine: null, hasLyric: false });
    await provider.whenIdle();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("https://lrclib.net/api/get?");
    expect(calls[0]).toContain("duration=244");
    expect(provider.getLyricState(track(), 13000)).toEqual({ currentLine: "repeat hook", nextLine: "middle", hasLyric: true });
  });

  it("deduplicates in-flight fetches for the same track", async () => {
    let count = 0;
    const fetchImpl: FetchLike = async () => {
      count += 1;
      await new Promise((r) => setTimeout(r, 20));
      return jsonResponse({ syncedLyrics: LRC });
    };
    const provider = new LyricsProvider({ fetchImpl });
    for (let i = 0; i < 5; i += 1) provider.getLyricState(track(), i * 1000);
    await provider.whenIdle();
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    expect(count).toBe(1);
  });

  it("falls back to /api/search on 404 and picks the closest synced match", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes("/api/get")) return jsonResponse({ message: "not found" }, 404);
      return jsonResponse([
        { trackName: "千本桜", artistName: "初音ミク", duration: 200, syncedLyrics: "[00:01.00]wrong version" },
        { trackName: "千本桜", artistName: "初音ミク", duration: 244, syncedLyrics: "[00:01.00]right version" },
        { trackName: "Other", artistName: "Someone", duration: 244, syncedLyrics: "[00:01.00]other" },
      ]);
    };
    const provider = new LyricsProvider({ fetchImpl });
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    expect(calls.some((u) => u.includes("/api/search?"))).toBe(true);
    expect(provider.getLyricState(track(), 2000).currentLine).toBe("right version");
  });

  it("negative-caches confirmed misses with a TTL", async () => {
    let now = 1_000_000;
    let count = 0;
    const fetchImpl: FetchLike = async () => {
      count += 1;
      return jsonResponse([], 200);
    };
    const provider = new LyricsProvider({ fetchImpl, negativeTtlMs: 10_000, now: () => now });
    // /api/get returns [] -> no synced lyrics; /api/search returns [] -> missing.
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    const afterFirst = count;
    expect(afterFirst).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 10; i += 1) {
      expect(provider.getLyricState(track(), 0).hasLyric).toBe(false);
    }
    await provider.whenIdle();
    expect(count).toBe(afterFirst);
    now += 10_001;
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    expect(count).toBeGreaterThan(afterFirst);
  });

  it("does not negative-cache network errors, but cools down before retrying", async () => {
    let now = 0;
    let count = 0;
    const fetchImpl: FetchLike = async () => {
      count += 1;
      throw new Error("offline");
    };
    const provider = new LyricsProvider({ fetchImpl, errorCooldownMs: 5000, now: () => now });
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    expect(count).toBe(1);
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    expect(count).toBe(1);
    expect(provider.hasCached(track())).toBe(false);
    now = 5001;
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    expect(count).toBe(2);
  });

  it("aborts a hanging request after the timeout", async () => {
    const fetchImpl: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const provider = new LyricsProvider({ fetchImpl, timeoutMs: 30 });
    const started = Date.now();
    provider.getLyricState(track(), 0);
    await provider.whenIdle();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(provider.getLyricState(track(), 0).hasLyric).toBe(false);
  });

  it("persists the cache to <dataDir>/lyrics-cache.json atomically and reloads it", async () => {
    const dir = tempDir();
    let count = 0;
    const fetchImpl: FetchLike = async () => {
      count += 1;
      return jsonResponse({ syncedLyrics: LRC });
    };
    const first = new LyricsProvider({ dataDir: dir, fetchImpl });
    first.getLyricState(track(), 0);
    await first.whenIdle();
    first.flush();
    const file = join(dir, "lyrics-cache.json");
    expect(existsSync(file)).toBe(true);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    const disk = JSON.parse(readFileSync(file, "utf8")) as { entries: Record<string, { lrc: string | null }> };
    expect(disk.entries[lyricCacheKey("千本桜", "初音ミク", 244000)]!.lrc).toContain("repeat hook");

    const second = new LyricsProvider({
      dataDir: dir,
      fetchImpl: async () => {
        throw new Error("should not fetch");
      },
    });
    expect(second.getLyricState(track(), 31000).currentLine).toBe("middle");
    expect(count).toBe(1);
  });

  it("persists negative entries too", async () => {
    const dir = tempDir();
    const first = new LyricsProvider({ dataDir: dir, fetchImpl: async () => jsonResponse({}, 404) });
    first.getLyricState(track(), 0);
    await first.whenIdle();
    first.flush();
    let calls = 0;
    const second = new LyricsProvider({
      dataDir: dir,
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse({}, 404);
      },
    });
    expect(second.getLyricState(track(), 0).hasLyric).toBe(false);
    await second.whenIdle();
    expect(calls).toBe(0);
  });

  it("caps the cache at maxEntries, evicting least recently used", async () => {
    const fetchImpl: FetchLike = async (url) => {
      const title = new URL(url).searchParams.get("track_name") ?? "";
      return jsonResponse({ syncedLyrics: `[00:00.00]${title}` });
    };
    const provider = new LyricsProvider({ fetchImpl, maxEntries: 3 });
    for (let i = 0; i < 5; i += 1) {
      provider.getLyricState(track({ title: `song${i}` }), 0);
      await provider.whenIdle();
      await new Promise((r) => setTimeout(r, 2));
    }
    expect(provider.cacheSize()).toBe(3);
    expect(provider.hasCached(track({ title: "song0" }))).toBe(false);
    expect(provider.hasCached(track({ title: "song4" }))).toBe(true);
  });

  it("returns empty lyric for a missing track without fetching", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const provider = new LyricsProvider({ fetchImpl });
    expect(provider.getLyricState(null, 0).hasLyric).toBe(false);
    await provider.whenIdle();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("WebIngestMusicAdapter", () => {
  it("accepts a payload and builds a PlaybackSnapshot", () => {
    let now = 10_000;
    const adapter = new WebIngestMusicAdapter({ now: () => now });
    const snap = adapter.ingest({
      title: "  千本桜 ",
      artist: "初音ミク",
      album: "アルバム",
      coverUrl: "https://example.com/c.jpg",
      positionMs: 5000,
      durationMs: 244000,
      state: "playing",
      source: "netease-web",
    });
    expect(snap.track?.title).toBe("千本桜");
    expect(snap.track?.artist).toBe("初音ミク");
    expect(snap.track?.source).toBe("web:netease-web");
    expect(snap.track?.coverUrl).toBe("https://example.com/c.jpg");
    expect(snap.state).toBe("playing");
    expect(snap.positionMs).toBe(5000);
    expect(snap.lyric.hasLyric).toBe(false);
    expect(adapter.isActive()).toBe(true);
  });

  it("rejects missing title and sanitizes / clamps bad values", () => {
    const adapter = new WebIngestMusicAdapter({ now: () => 1000 });
    expect(() => adapter.ingest({})).toThrow(WebIngestError);
    expect(() => adapter.ingest({ title: "   " })).toThrow(/title is required/);
    expect(() => adapter.ingest(null)).toThrow(WebIngestError);
    expect(() => adapter.ingest("nope")).toThrow(WebIngestError);
    const snap = adapter.ingest({
      title: "a\u0000b\n c",
      artist: 42,
      coverUrl: "javascript:alert(1)",
      positionMs: -50,
      durationMs: "not a number",
      state: "weird",
    });
    expect(snap.track?.title).toBe("a b c");
    expect(snap.track?.artist).toBe("42");
    expect(snap.track?.coverUrl).toBeNull();
    expect(snap.track?.durationMs).toBe(0);
    expect(snap.positionMs).toBe(0);
    expect(snap.state).toBe("playing");
  });

  it("extrapolates position while playing and freezes while paused", () => {
    let now = 0;
    const adapter = new WebIngestMusicAdapter({ now: () => now });
    adapter.ingest({ title: "Song", positionMs: 1000, durationMs: 100000, state: "playing" });
    now = 2500;
    expect(adapter.getSnapshot().positionMs).toBe(3500);
    adapter.ingest({ title: "Song", positionMs: 4000, durationMs: 100000, state: "paused" });
    now = 6000;
    expect(adapter.getSnapshot().positionMs).toBe(4000);
    expect(adapter.getSnapshot().state).toBe("paused");
    adapter.ingest({ title: "Song", positionMs: 99000, durationMs: 100000, state: "playing" });
    now = 9000;
    expect(adapter.getSnapshot().positionMs).toBe(100000);
  });

  it("keeps the extrapolated position when a heartbeat omits positionMs", () => {
    let now = 0;
    const adapter = new WebIngestMusicAdapter({ now: () => now });
    adapter.ingest({ title: "Song", positionMs: 1000, state: "playing" });
    now = 3000;
    const snap = adapter.ingest({ title: "Song", state: "playing" });
    expect(snap.positionMs).toBe(4000);
  });

  it("goes stale/idle after ttlMs without heartbeats", () => {
    let now = 0;
    const adapter = new WebIngestMusicAdapter({ now: () => now });
    expect(adapter.ttlMs).toBe(35000);
    adapter.ingest({ title: "Song", positionMs: 0, state: "playing" });
    now = 35000;
    expect(adapter.isActive()).toBe(true);
    now = 35001;
    expect(adapter.isActive()).toBe(false);
    const snap = adapter.getSnapshot();
    expect(snap.track).toBeNull();
    expect(snap.state).toBe("none");
    expect(snap.lyric).toEqual({ currentLine: null, nextLine: null, hasLyric: false });
    // A fresh heartbeat revives it.
    adapter.ingest({ title: "Song", positionMs: 20000, state: "playing" });
    expect(adapter.isActive()).toBe(true);
  });

  it("treats stopped/none states as inactive", () => {
    const adapter = new WebIngestMusicAdapter();
    adapter.ingest({ title: "Song", state: "stopped" });
    expect(adapter.isActive()).toBe(false);
    expect(adapter.getSnapshot().track).toBeNull();
  });

  it("parses inline lyricsLrc and follows the extrapolated position", () => {
    let now = 0;
    const adapter = new WebIngestMusicAdapter({ now: () => now });
    const snap = adapter.ingest({ title: "Song", positionMs: 0, state: "playing", lyricsLrc: LRC });
    expect(snap.lyric).toEqual({ currentLine: null, nextLine: "intro", hasLyric: true });
    now = 12500;
    expect(adapter.getSnapshot().lyric.currentLine).toBe("repeat hook");
    // Later heartbeat without lyrics keeps the inline lyrics for the same track.
    adapter.ingest({ title: "Song", positionMs: 31000, state: "playing" });
    expect(adapter.getSnapshot().lyric.currentLine).toBe("middle");
    // Track change drops them.
    adapter.ingest({ title: "Other", positionMs: 31000, state: "playing" });
    expect(adapter.getSnapshot().lyric.hasLyric).toBe(false);
  });

  it("uses the LyricsProvider when no inline lyrics are supplied", async () => {
    const provider = new LyricsProvider({ fetchImpl: async () => jsonResponse({ syncedLyrics: LRC }) });
    const adapter = new WebIngestMusicAdapter({ lyricsProvider: provider });
    adapter.ingest({ title: "千本桜", artist: "初音ミク", durationMs: 244000, positionMs: 13000, state: "paused" });
    expect(adapter.getSnapshot().lyric.hasLyric).toBe(false);
    await provider.whenIdle();
    expect(adapter.getSnapshot().lyric.currentLine).toBe("repeat hook");
  });
});

describe("buildWebBridgeUserscript", () => {
  it("produces a userscript targeting QQ Music and NetEase with the ingest endpoint", () => {
    const script = buildWebBridgeUserscript("http://127.0.0.1:3210/");
    expect(script.startsWith("// ==UserScript==")).toBe(true);
    expect(script).toContain("// ==/UserScript==");
    expect(script).toContain("@match        *://y.qq.com/*");
    expect(script).toContain("@match        *://music.163.com/*");
    expect(script).toContain('var ENDPOINT = "http://127.0.0.1:3210/api/music/ingest";');
    expect(script).toContain("var INTERVAL_MS = 3000;");
    expect(script).toContain(".m-playbar");
    expect(script).toContain("player_music__name");
    expect(script).toContain("@connect      127.0.0.1");
  });

  it("is valid JavaScript and falls back to a safe origin for invalid input", () => {
    const script = buildWebBridgeUserscript('javascript:alert(1)//"');
    expect(script).toContain('var ENDPOINT = "http://127.0.0.1:3210/api/music/ingest";');
    const body = script.replace(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/, "");
    expect(() => new Function(body)).not.toThrow();
  });
});
