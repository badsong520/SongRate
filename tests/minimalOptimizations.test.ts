import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseDouyinChat } from "../src/server/chat/normalize.js";
import { createSongRateApp } from "../src/server/index.js";
import { cleanLyricsTitle, LyricsProvider } from "../src/server/music/lyricsProvider.js";
import {
  classifySmtcApp,
  parseSmtcPayload,
  PositionInterpolator,
  selectSmtcSession,
} from "../src/server/music/smtc.js";
import { parseScore } from "../src/server/rating/parseScore.js";
import { mergeSettings } from "../src/server/settingsStore.js";
import { detectShortLiveLink, parseLiveUrl, shortLiveLinkHint } from "../src/shared/liveUrlParser.js";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";
import { DashboardApp } from "../src/web/dashboard/DashboardApp.js";
import { DashboardHelp } from "../src/web/dashboard/DashboardHelp.js";

describe("SMTC music-app priority", () => {
  const browser = { appId: "Chrome", title: "B站视频", status: "Playing", isCurrent: true };
  const netease = { appId: "cloudmusic.exe", title: "晴天", artist: "周杰伦", status: "Playing" };
  const pausedSpotify = { appId: "Spotify.exe", title: "Song", status: "Paused" };

  it("classifies music apps and browsers", () => {
    for (const id of ["cloudmusic.exe", "QQMusic.exe", "Spotify.exe", "AppleMusic.exe", "KuGou.exe", "foobar2000.exe", "LXMusic", "YesPlayMusic", "PotPlayerMini64.exe", "AIMP.exe", "MusicBee"]) {
      expect(classifySmtcApp(id)).toBe("music");
    }
    for (const id of ["Chrome", "MSEdge", "firefox.exe", "Brave", "Opera"]) {
      expect(classifySmtcApp(id)).toBe("browser");
    }
  });

  it("prefers a music app over the focused browser session by default", () => {
    expect(selectSmtcSession([browser, netease])).toBe(netease);
    expect(DEFAULT_SETTINGS.connections.smtcIgnoreBrowsers).toBe(true);
  });

  it("ignores browser-only sessions when ignoreBrowsers is on, allows them when off", () => {
    expect(selectSmtcSession([browser])).toBeNull();
    expect(selectSmtcSession([browser], { ignoreBrowsers: false })).toBe(browser);
  });

  it("honors a preferred app and prefers playing music apps", () => {
    expect(selectSmtcSession([netease, pausedSpotify], { preferredApp: "spotify" })).toBe(pausedSpotify);
    expect(selectSmtcSession([pausedSpotify, netease])).toBe(netease);
  });

  it("parses multi-session and legacy payloads", () => {
    expect(parseSmtcPayload({ sessions: [browser, netease] })).toHaveLength(2);
    expect(parseSmtcPayload({ sessions: netease })).toHaveLength(1);
    expect(parseSmtcPayload({ empty: true })).toHaveLength(0);
    expect(parseSmtcPayload({ title: "A", status: "Playing" })[0]).toMatchObject({ title: "A", isCurrent: true });
  });
});

describe("SMTC smooth position interpolation", () => {
  it("keeps advancing when the player reports a stagnant position while playing", () => {
    const p = new PositionInterpolator();
    p.update("t1", "playing", 10_000, 0);
    p.update("t1", "playing", 10_000, 1000);
    p.update("t1", "playing", 10_000, 2000);
    expect(p.read(2500).positionMs).toBe(12_500);
  });

  it("snaps on a real update or seek", () => {
    const p = new PositionInterpolator();
    p.update("t1", "playing", 10_000, 0);
    p.update("t1", "playing", 10_000, 1000);
    p.update("t1", "playing", 40_000, 2000);
    expect(p.read(2000).positionMs).toBe(40_000);
    p.update("t1", "playing", 5_000, 3000);
    expect(p.read(3500).positionMs).toBe(5_500);
  });

  it("freezes on pause and resets on track change", () => {
    const p = new PositionInterpolator();
    p.update("t1", "playing", 10_000, 0);
    p.update("t1", "paused", 10_000, 2000);
    expect(p.read(9000).positionMs).toBe(12_000);
    p.update("t2", "playing", 0, 10_000);
    expect(p.read(10_500).positionMs).toBe(500);
  });

  it("clamps to duration and stamps updatedAt as now", () => {
    const p = new PositionInterpolator();
    p.update("t1", "playing", 9_000, 0);
    const r = p.read(5000, 10_000);
    expect(r.positionMs).toBe(10_000);
    expect(r.updatedAt).toBe(5000);
  });
});

describe("lyrics title cleaning + NetEase fallback", () => {
  it("strips common suffixes", () => {
    expect(cleanLyricsTitle("Song (Live)")).toBe("Song");
    expect(cleanLyricsTitle("Song (Official Video)")).toBe("Song");
    expect(cleanLyricsTitle("Song [Official MV]")).toBe("Song");
    expect(cleanLyricsTitle("晴天【官方MV】")).toBe("晴天");
    expect(cleanLyricsTitle("孤勇者（纯享版）")).toBe("孤勇者");
    expect(cleanLyricsTitle("Song feat. Someone")).toBe("Song");
    expect(cleanLyricsTitle("Song ft. Someone")).toBe("Song");
    expect(cleanLyricsTitle("Plain Title")).toBe("Plain Title");
    expect(cleanLyricsTitle("(Live)")).toBe("(Live)");
  });

  it("queries the cleaned title and falls back to NetEase when LRCLIB misses", async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      if (url.includes("lrclib")) return new Response("{}", { status: 404 });
      if (url.includes("cloudsearch")) {
        return new Response(JSON.stringify({ result: { songs: [{ id: 42, name: "晴天", ar: [{ name: "周杰伦" }], dt: 269000 }] } }), { status: 200 });
      }
      if (url.includes("/api/song/lyric")) {
        return new Response(JSON.stringify({ lrc: { lyric: "[00:01.00]故事的小黄花" } }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    const provider = new LyricsProvider({ fetchImpl });
    const outcome = await provider.fetchTrack({
      id: "x",
      title: "晴天【官方MV】",
      artist: "周杰伦",
      album: "",
      coverUrl: null,
      durationMs: 269000,
      source: "smtc",
    });
    expect(outcome).toMatchObject({ kind: "found" });
    const lrclib = calls.filter((u) => u.includes("lrclib")).map((u) => decodeURIComponent(u));
    expect(lrclib.length).toBeGreaterThan(0);
    expect(lrclib.some((u) => !u.includes("官方MV"))).toBe(true);
    expect(calls.some((u) => u.includes("cloudsearch"))).toBe(true);
    const state = provider.getLyricState(
      { id: "x", title: "晴天【官方MV】", artist: "周杰伦", album: "", coverUrl: null, durationMs: 269000, source: "smtc" },
      2000,
    );
    expect(state.currentLine).toBe("故事的小黄花");
  });

  it("degrades silently when NetEase fails", async () => {
    const provider = new LyricsProvider({
      fetchImpl: async () => {
        throw new Error("offline");
      },
      neteaseTimeoutMs: 50,
    });
    const outcome = await provider.fetchTrack({ id: "x", title: "A", artist: "B", album: "", coverUrl: null, durationMs: 0, source: "smtc" });
    expect(outcome.kind).toBe("error");
  });
});

describe("relaxed Douyin chat parsing", () => {
  it("accepts WebcastChatMessage and bridge shapes", () => {
    expect(parseDouyinChat({ method: "WebcastChatMessage", content: "8", user: { id: "1", nickname: "a" } })).toMatchObject({ message: "8", platform: "douyin" });
    expect(parseDouyinChat({ type: "chat", content: "9", user: { nickname: "b", id: "2" } })).toMatchObject({ message: "9", username: "b" });
    expect(parseDouyinChat({ type: "chat", data: { content: "10", user: { nickname: "c", id: "3" } } })).toMatchObject({ message: "10", userId: "3" });
    expect(parseDouyinChat(JSON.stringify({ data: { content: "7" }, nickname: "d" }))).toMatchObject({ message: "7" });
  });

  it("still rejects non-chat events", () => {
    expect(parseDouyinChat({ method: "WebcastGiftMessage", content: "10", user: { id: "7" } })).toBeNull();
    expect(parseDouyinChat({ type: "gift", content: "火箭" })).toBeNull();
    expect(parseDouyinChat({ type: "system", event: "live_status" })).toBeNull();
    expect(parseDouyinChat("pong")).toBeNull();
  });
});

describe("short-link guidance", () => {
  it("detects Douyin and TikTok short links", () => {
    expect(detectShortLiveLink("https://v.douyin.com/iRNBho6u/")).toBe("douyin");
    expect(detectShortLiveLink("7.8 复制打开抖音 https://v.douyin.com/abc123/")).toBe("douyin");
    expect(detectShortLiveLink("https://vm.tiktok.com/ZMabc/")).toBe("tiktok");
    expect(detectShortLiveLink("https://vt.tiktok.com/ZSabc/")).toBe("tiktok");
    expect(detectShortLiveLink("https://live.douyin.com/123")).toBeNull();
    expect(shortLiveLinkHint("douyin")).toContain("SongRate Companion");
  });

  it("keeps plain handles as Twitch", () => {
    expect(parseLiveUrl("badsong520")).toMatchObject({ platform: "twitch" });
  });

  it("returns the hint from connect-url", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-short-"));
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath: join(dir, "settings.json"), demoMode: false });
    try {
      const res = await fetch(`http://127.0.0.1:${app.port}/api/live/connect-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://v.douyin.com/iRNBho6u/" }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { code: string; error: string };
      expect(body.code).toBe("short-link");
      expect(body.error).toContain("短链");
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("prefix scoring mode", () => {
  const base = { ...DEFAULT_SETTINGS.rating, scoreTriggerMode: "prefix" as const };
  it("accepts explicit scores only", () => {
    for (const m of ["#8", "#8.5", "8分", "评分8", "打分8.5", "评分：9", "8/10"]) {
      expect(parseScore(m, { ...base, scoreStep: 0.5 }).ok).toBe(true);
    }
    expect(parseScore("#8", base).score).toBe(8);
    expect(parseScore("打分8.5", { ...base, scoreStep: 0.5 }).score).toBe(8.5);
  });
  it("ignores bare chat numbers in prefix mode but keeps them by default", () => {
    expect(parseScore("8", base).ok).toBe(false);
    expect(parseScore("1", base).ok).toBe(false);
    expect(parseScore("8", DEFAULT_SETTINGS.rating).ok).toBe(true);
  });
  it("normalizes the setting", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { rating: { scoreTriggerMode: "prefix" } }).rating.scoreTriggerMode).toBe("prefix");
    expect(mergeSettings(DEFAULT_SETTINGS, { rating: { scoreTriggerMode: "weird" } }).rating.scoreTriggerMode).toBe("any-number");
    expect(mergeSettings(DEFAULT_SETTINGS, { connections: { smtcIgnoreBrowsers: false } }).connections.smtcIgnoreBrowsers).toBe(false);
  });
});

describe("port fallback", () => {
  it("moves to the next port when the requested port is taken by another program", async () => {
    // Respond as another program so the duplicate-launch probe finishes immediately.
    const blocker = createServer((_req, res) => {
      res.writeHead(404, { Connection: "close" });
      res.end("another program");
    });
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", () => resolve()));
    const addr = blocker.address();
    const taken = typeof addr === "object" && addr ? addr.port : 0;
    const dir = mkdtempSync(join(tmpdir(), "songrate-port-"));
    try {
      const app = await createSongRateApp({ port: taken, host: "127.0.0.1", settingsPath: join(dir, "settings.json"), demoMode: false });
      try {
        expect(app.port).toBeGreaterThan(taken);
        expect(app.port).toBeLessThanOrEqual(taken + 10);
        const state = (await (await fetch(`http://127.0.0.1:${app.port}/api/state`)).json()) as { overlayUrl: string };
        expect(state.overlayUrl).toContain(`:${app.port}/`);
      } finally {
        await app.close();
      }
    } finally {
      const closed = new Promise<void>((resolve) => blocker.close(() => resolve()));
      blocker.closeAllConnections();
      await closed;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("dashboard advanced options and manual", () => {
  it("renders collapsed advanced options", () => {
    const html = readFileSync(new URL("../src/web/dashboard/DashboardApp.tsx", import.meta.url), "utf8");
    expect(html).toContain("高级选项");
    expect(html).toContain(`className="mini-advanced"`);
    expect(html).not.toContain('<details class="mini-advanced" open');
  });
  it("documents the companion extension", () => {
    const src = DashboardHelp.toString();
    expect(src).toContain("SongRate Companion");
  });
});
