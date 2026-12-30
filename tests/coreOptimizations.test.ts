import { createServer, type Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifySmtcApp,
  interpolatePositionSec,
  parseSmtcSessions,
  selectSmtcSession,
  type PositionInterpState,
  type SmtcSessionInfo,
} from "../src/server/music/smtc.js";
import {
  LyricsProvider,
  cleanTrackQuery,
  neteaseLyricOf,
  pickNeteaseSong,
  type FetchLike,
} from "../src/server/music/lyricsProvider.js";
import { parseDouyinChat } from "../src/server/chat/normalize.js";
import { parseScore } from "../src/server/rating/parseScore.js";
import { mergeSettings } from "../src/server/settingsStore.js";
import { createSongRateApp, portCandidates } from "../src/server/index.js";
import { shortLiveLinkHint } from "../src/shared/roomId.js";
import { DEFAULT_SETTINGS, type TrackInfo } from "../src/shared/types.js";

const session = (over: Partial<SmtcSessionInfo>): SmtcSessionInfo => ({
  appId: "",
  isCurrent: false,
  title: "Song",
  artist: "Artist",
  album: "",
  status: "Playing",
  positionMs: 1000,
  durationMs: 200000,
  ...over,
});

describe("SMTC session priority", () => {
  it("classifies music apps and browsers", () => {
    expect(classifySmtcApp("cloudmusic.exe")).toBe("music");
    expect(classifySmtcApp("QQMusic.exe")).toBe("music");
    expect(classifySmtcApp("Spotify.exe")).toBe("music");
    expect(classifySmtcApp("chrome.exe")).toBe("browser");
    expect(classifySmtcApp("MSEdge")).toBe("browser");
    expect(classifySmtcApp("vlc")).toBe("other");
  });

  it("parses multi-session and legacy single-session PowerShell output", () => {
    const multi = parseSmtcSessions(
      JSON.stringify({ sessions: [{ appId: "chrome.exe", title: "Video", status: "Playing" }, { appId: "cloudmusic.exe", title: "Song", status: "Paused" }] }),
    );
    expect(multi).toHaveLength(2);
    expect(multi[1]!.appId).toBe("cloudmusic.exe");
    const single = parseSmtcSessions(JSON.stringify({ sessions: { appId: "QQMusic.exe", title: "Q" } }));
    expect(single[0]!.appId).toBe("QQMusic.exe");
    const legacy = parseSmtcSessions(JSON.stringify({ title: "Legacy", artist: "A", status: "Playing", positionMs: 5 }));
    expect(legacy[0]!.title).toBe("Legacy");
    expect(parseSmtcSessions(JSON.stringify({ empty: true }))).toEqual([]);
  });

  it("prefers a dedicated music app over a browser tab that is the current session", () => {
    const picked = selectSmtcSession([
      session({ appId: "chrome.exe", title: "Bilibili video", isCurrent: true }),
      session({ appId: "cloudmusic.exe", title: "NetEase song", status: "Playing" }),
    ]);
    expect(picked?.title).toBe("NetEase song");
  });

  it("keeps a paused music app over a playing browser when browsers are ignored (default)", () => {
    const picked = selectSmtcSession([
      session({ appId: "msedge.exe", title: "YouTube", isCurrent: true }),
      session({ appId: "QQMusic.exe", title: "QQ song", status: "Paused" }),
    ]);
    expect(picked?.title).toBe("QQ song");
  });

  it("returns null when only browser sessions exist and browsers are ignored", () => {
    expect(selectSmtcSession([session({ appId: "firefox.exe", title: "Tab" })])).toBeNull();
    expect(
      selectSmtcSession([session({ appId: "firefox.exe", title: "Tab" })], { ignoreBrowsers: false })?.title,
    ).toBe("Tab");
  });

  it("locks onto the preferred app substring", () => {
    const picked = selectSmtcSession(
      [
        session({ appId: "cloudmusic.exe", title: "NetEase song" }),
        session({ appId: "Spotify.exe", title: "Spotify song", status: "Paused" }),
      ],
      { preferredApp: "spotify" },
    );
    expect(picked?.title).toBe("Spotify song");
  });
});

describe("SMTC position interpolation", () => {
  const base = { trackId: "a::b", durationSec: 200, playing: true };

  it("advances a stagnant playing position by elapsed wall-clock time", () => {
    let state: PositionInterpState | null = null;
    let r = interpolatePositionSec(state, { ...base, positionSec: 30, now: 0 });
    state = r.state;
    expect(r.positionSec).toBe(30);
    r = interpolatePositionSec(state, { ...base, positionSec: 30, now: 1000 });
    state = r.state;
    expect(r.positionSec).toBeCloseTo(31, 5);
    r = interpolatePositionSec(state, { ...base, positionSec: 30, now: 2500 });
    expect(r.positionSec).toBeCloseTo(32.5, 5);
  });

  it("snaps when the player reports a real new position", () => {
    let r = interpolatePositionSec(null, { ...base, positionSec: 30, now: 0 });
    r = interpolatePositionSec(r.state, { ...base, positionSec: 30, now: 2000 });
    expect(r.positionSec).toBeCloseTo(32, 5);
    r = interpolatePositionSec(r.state, { ...base, positionSec: 31, now: 3000 });
    expect(r.positionSec).toBe(31);
  });

  it("freezes while paused and resets on track change", () => {
    let r = interpolatePositionSec(null, { ...base, positionSec: 30, now: 0 });
    r = interpolatePositionSec(r.state, { ...base, positionSec: 30, now: 1000 });
    r = interpolatePositionSec(r.state, { ...base, playing: false, positionSec: 30, now: 5000 });
    const frozen = r.positionSec;
    r = interpolatePositionSec(r.state, { ...base, playing: false, positionSec: 30, now: 9000 });
    expect(r.positionSec).toBe(frozen);
    r = interpolatePositionSec(r.state, { ...base, trackId: "other", positionSec: 0, now: 10000 });
    expect(r.positionSec).toBe(0);
  });

  it("clamps to the duration", () => {
    let r = interpolatePositionSec(null, { ...base, durationSec: 31, positionSec: 30, now: 0 });
    r = interpolatePositionSec(r.state, { ...base, durationSec: 31, positionSec: 30, now: 10000 });
    expect(r.positionSec).toBe(31);
  });
});

describe("lyrics title cleaning", () => {
  it("strips noise suffixes", () => {
    expect(cleanTrackQuery("晴天 (Live)", "周杰伦").title).toBe("晴天");
    expect(cleanTrackQuery("Song (Official Video)", "A").title).toBe("Song");
    expect(cleanTrackQuery("Song [Official MV]", "A").title).toBe("Song");
    expect(cleanTrackQuery("歌名【官方MV】", "A").title).toBe("歌名");
    expect(cleanTrackQuery("歌名（纯享版）", "A").title).toBe("歌名");
    expect(cleanTrackQuery("Song feat. B", "A").title).toBe("Song");
    expect(cleanTrackQuery("Song - Remastered 2011", "A").title).toBe("Song");
    expect(cleanTrackQuery("Hello (Adele)", "A").title).toBe("Hello (Adele)");
  });
});

const track = (over: Partial<TrackInfo> = {}): TrackInfo => ({
  id: "t",
  title: "晴天 (Live)",
  artist: "周杰伦",
  album: "",
  coverUrl: null,
  durationMs: 269000,
  source: "smtc",
  ...over,
});

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

describe("NetEase lyrics fallback", () => {
  it("parses NetEase search and lyric payloads", () => {
    const id = pickNeteaseSong(
      { result: { songs: [{ id: 186016, name: "晴天", artists: [{ name: "周杰伦" }], duration: 269000 }] } },
      "晴天",
      "周杰伦",
      269,
    );
    expect(id).toBe(186016);
    expect(pickNeteaseSong({ result: {} }, "晴天", "周杰伦", 0)).toBeNull();
    expect(neteaseLyricOf({ lrc: { lyric: "[00:01.00]故事的小黄花" } })).toContain("小黄花");
    expect(neteaseLyricOf({ lrc: { lyric: "" } })).toBeNull();
    expect(neteaseLyricOf(null)).toBeNull();
  });

  it("retries LRCLIB with the cleaned title, then falls back to NetEase", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes("lrclib.net")) {
        if (url.includes("/api/get")) return json({}, 404);
        return json([]);
      }
      if (url.includes("/api/search/get/web")) {
        expect(decodeURIComponent(url)).toContain("晴天");
        expect(decodeURIComponent(url)).not.toContain("Live");
        return json({ result: { songs: [{ id: 186016, name: "晴天", artists: [{ name: "周杰伦" }], duration: 269000 }] } });
      }
      if (url.includes("/api/song/lyric")) return json({ lrc: { lyric: "[00:01.00]故事的小黄花\n[00:05.00]从出生那年就飘着" } });
      return json({}, 404);
    };
    const provider = new LyricsProvider({ fetchImpl });
    const outcome = await provider.fetchTrack(track());
    expect(outcome.kind).toBe("found");
    const cleanedSearch = calls.some((u) => {
      if (!u.includes("lrclib.net/api/search")) return false;
      return new URL(u).searchParams.get("track_name") === "晴天";
    });
    expect(cleanedSearch).toBe(true);
    expect(provider.getLyricState(track(), 2000).currentLine).toBe("故事的小黄花");
  });

  it("survives NetEase network errors without crashing", async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes("music.163.com")) throw new Error("blocked");
      if (url.includes("/api/get")) return json({}, 404);
      return json([]);
    };
    const provider = new LyricsProvider({ fetchImpl });
    const outcome = await provider.fetchTrack(track({ title: "不存在的歌" }));
    expect(outcome.kind).toBe("missing");
  });
});

describe("relaxed Douyin bridge parsing", () => {
  it("still accepts WebcastChatMessage and rejects gifts", () => {
    expect(parseDouyinChat({ method: "WebcastChatMessage", content: "8", user: { id: "1", nickname: "n" } })?.message).toBe("8");
    expect(parseDouyinChat({ method: "WebcastGiftMessage", content: "8", user: { id: "1" } })).toBeNull();
  });

  it("accepts type/event chat payloads and nested data", () => {
    expect(parseDouyinChat({ type: "chat", data: { content: "9", user: { id: "22", nickname: "桥" } } })).toMatchObject({
      message: "9",
      userId: "22",
      username: "桥",
      platform: "douyin",
    });
    expect(parseDouyinChat({ event: "chat", data: { message: "7", user: { nickname: "x" } } })?.message).toBe("7");
    expect(parseDouyinChat(JSON.stringify({ type: "chat", content: "6", nickname: "y" }))?.message).toBe("6");
  });

  it("rejects system, heartbeat and non-chat events", () => {
    expect(parseDouyinChat({ type: "system", content: "hi" })).toBeNull();
    expect(parseDouyinChat({ type: "heartbeat", content: "hi" })).toBeNull();
    expect(parseDouyinChat({ event: "chat", type: "gift", data: { content: "rose" } })).toBeNull();
    expect(parseDouyinChat({ type: "like", data: { content: "1" } })).toBeNull();
    expect(parseDouyinChat({ data: { content: "no marker" } })).toBeNull();
  });
});

describe("scoreTriggerMode prefix", () => {
  const prefix = { ...DEFAULT_SETTINGS.rating, scoreTriggerMode: "prefix" as const, scoreStep: 0.5 as const };
  it("accepts explicit triggers and rejects bare numbers", () => {
    for (const m of ["#8", "#8.5", "8分", "8.5分", "评分8", "打分8.5", "score 8"]) {
      expect(parseScore(m, prefix).ok, m).toBe(true);
    }
    expect(parseScore("#8.5", prefix).score).toBe(8.5);
    expect(parseScore("6", prefix).ok).toBe(false);
    expect(parseScore("1", prefix).ok).toBe(false);
  });

  it("keeps default any-number behaviour", () => {
    expect(parseScore("6", DEFAULT_SETTINGS.rating).ok).toBe(true);
    const merged = mergeSettings(DEFAULT_SETTINGS, { rating: { scoreTriggerMode: "prefix" } });
    expect(merged.rating.scoreTriggerMode).toBe("prefix");
    expect(mergeSettings(merged, { rating: { scoreTriggerMode: "bogus" } }).rating.scoreTriggerMode).toBe("prefix");
    expect(DEFAULT_SETTINGS.connections.smtcIgnoreBrowsers).toBe(true);
    const conn = mergeSettings(DEFAULT_SETTINGS, { connections: { smtcIgnoreBrowsers: "no", smtcPreferredApp: " QQMusic " } });
    expect(conn.connections.smtcIgnoreBrowsers).toBe(true);
    expect(conn.connections.smtcPreferredApp).toBe("QQMusic");
  });
});

describe("short live links", () => {
  it("explains Douyin and TikTok short links in Chinese and English", () => {
    const dy = shortLiveLinkHint("https://v.douyin.com/iAbc123/");
    expect(dy?.platform).toBe("douyin");
    expect(dy?.zh).toContain("live.douyin.com");
    expect(dy?.en).toContain("Companion");
    expect(shortLiveLinkHint("https://vm.tiktok.com/ZS1/")?.platform).toBe("tiktok");
    expect(shortLiveLinkHint("https://vt.tiktok.com/ZS1/")?.platform).toBe("tiktok");
    expect(shortLiveLinkHint("https://live.douyin.com/12345")).toBeNull();
  });
});

describe("port fallback", () => {
  it("lists the requested port plus the next 10", () => {
    expect(portCandidates(8787)).toEqual([8787, 8788, 8789, 8790, 8791, 8792, 8793, 8794, 8795, 8796, 8797]);
    expect(portCandidates(0)).toEqual([0]);
  });

  it("moves to the next free port when the configured port is taken by another program", async () => {
    // Respond as another program so the duplicate-launch probe finishes immediately.
    const blocker: Server = createServer((_req, res) => {
      res.writeHead(404, { Connection: "close" });
      res.end("another program");
    });
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", () => resolve()));
    const addr = blocker.address();
    const taken = typeof addr === "object" && addr ? addr.port : 0;
    const dir = mkdtempSync(join(tmpdir(), "songrate-port-"));
    try {
      const app = await createSongRateApp({ port: taken, host: "127.0.0.1", settingsPath: join(dir, "settings.json"), demoMode: true });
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
    }
  });
});
