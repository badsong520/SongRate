import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSongRateApp } from "../src/server/index.js";
import { RatingEngine } from "../src/server/rating/engine.js";
import { LeaderboardStore } from "../src/server/leaderboardStore.js";
import { RuntimeLog } from "../src/server/runtimeLog.js";
import { AutoMusicSource } from "../src/server/music/auto.js";
import { DemoMusicSource } from "../src/server/music/demo.js";
import { buildAuthPayload, decodeFrames, encodePacket, OP_AUTH, OP_AUTH_REPLY } from "../src/server/chat/bilibiliProtocol.js";
import { DEFAULT_SETTINGS, type LiveState, type TrackInfo } from "../src/shared/types.js";

const track = (title: string): TrackInfo => ({
  id: title,
  title,
  artist: "歌手",
  album: "",
  coverUrl: null,
  durationMs: 200000,
  source: "test",
});

async function startApp(demoMode: boolean, musicSource = "demo") {
  const dir = mkdtempSync(join(tmpdir(), "songrate-qa-"));
  const settingsPath = join(dir, "settings.json");
  const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode });
  const base = "http://127.0.0.1:" + app.port;
  await fetch(base + "/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      musicSource,
      connections: { nowPlayingUrl: "http://127.0.0.1:9" },
      rating: { minPlayDurationSec: 0, ratingDurationSec: 120, settlementDurationSec: 5, ratingTimingMode: "after-song" },
    }),
  });
  return { app, base, dir, settingsPath };
}

const state = async (base: string) => (await (await fetch(base + "/api/state")).json()) as LiveState;
const postJson = (base: string, path: string, body?: unknown) =>
  fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

async function waitFor(base: string, predicate: (s: LiveState) => boolean, timeoutMs = 8000) {
  const started = Date.now();
  let last = await state(base);
  while (Date.now() - started < timeoutMs) {
    last = await state(base);
    if (predicate(last)) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("timeout " + JSON.stringify({ phase: last.phase, track: last.playback.track, detail: last.musicStatus.detail }));
}

describe("fix 1: production vs demo mode", () => {
  it("production rejects simulated votes with 403 and exposes demoMode false", async () => {
    const { app, base } = await startApp(false);
    try {
      const s = await state(base);
      expect(s.demoMode).toBe(false);
      for (const path of ["/api/sim/vote", "/api/sim/viewers"]) {
        const res = await postJson(base, path, { score: 9, count: 5 });
        expect(res.status).toBe(403);
        const body = (await res.json()) as { ok: boolean; error: string };
        expect(body).toEqual({ ok: false, error: "Simulated votes are disabled in production mode" });
      }
    } finally {
      await app.close();
    }
  });

  it("demo mode keeps simulated votes available", async () => {
    const { app, base } = await startApp(true);
    try {
      expect((await state(base)).demoMode).toBe(true);
      await waitFor(base, (s) => Boolean(s.playback.track));
      expect((await postJson(base, "/api/rating/trigger")).ok).toBe(true);
      const res = await postJson(base, "/api/sim/vote", { userId: "sim-1", score: "8" });
      expect(res.status).toBe(200);
      const viewers = await postJson(base, "/api/sim/viewers", { count: 3 });
      expect(viewers.status).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("production auto source stays idle instead of falling back to demo tracks", async () => {
    const { app, base } = await startApp(false, "auto");
    try {
      await new Promise((r) => setTimeout(r, 2500));
      const s = await state(base);
      expect(s.playback.track).toBeNull();
      expect(s.musicStatus.detail).toContain("Waiting for music player");
    } finally {
      await app.close();
    }
  }, 15000);

  it("explicit demo music source stays idle in production (demo tracks need demoMode)", async () => {
    const { app, base } = await startApp(false, "demo");
    try {
      await new Promise((r) => setTimeout(r, 600));
      const s = await state(base);
      expect(s.playback.track).toBeNull();
      expect(JSON.stringify(s)).not.toContain("起风了");
      expect(JSON.stringify(s)).not.toContain("夜航星");
    } finally {
      await app.close();
    }
  });

  it("AutoMusicSource without demo fallback reports idle", async () => {
    const auto = new AutoMusicSource("http://127.0.0.1:9", new DemoMusicSource(), false);
    await auto.start();
    await new Promise((r) => setTimeout(r, 1500));
    expect(auto.getSnapshot().track).toBeNull();
    expect(auto.usingDemo()).toBe(false);
    expect(auto.getStatus().detail).toBe("Waiting for music player");
    await auto.stop();
  }, 15000);
});

describe("fix 3: leaderboard persistence and settle early", () => {
  it("settle early ranks the active round and survives a restart; skip discards", async () => {
    const { app, base, settingsPath } = await startApp(true);
    let sessionId = "";
    try {
      await waitFor(base, (s) => Boolean(s.playback.track));
      expect((await postJson(base, "/api/rating/trigger")).ok).toBe(true);
      const active = await waitFor(base, (s) => s.phase === "rating");
      sessionId = active.rating!.sessionId;
      await postJson(base, "/api/chat/ingest", { platform: "mock", userId: "a", username: "A", message: "9" });
      await postJson(base, "/api/chat/ingest", { platform: "mock", userId: "b", username: "B", message: "7" });
      const finished = await postJson(base, "/api/rating/finish");
      expect(finished.status).toBe(200);
      const body = (await finished.json()) as { ok: boolean; ranked: boolean; state: LiveState };
      expect(body.ok).toBe(true);
      expect(body.ranked).toBe(true);
      expect(body.state.finalRating?.sessionId).toBe(sessionId);
      expect(body.state.finalRating?.voterCount).toBe(2);
      expect(body.state.finalRating?.average).toBe(8);
      expect(body.state.leaderboard.map((e) => e.sessionId)).toContain(sessionId);
      expect(body.state.leaderboard[0]?.rank).toBe(1);

      // skip discards a new round without ranking it
      await postJson(base, "/api/sim/track", { action: "next" });
      const next = await waitFor(base, (s) => s.phase === "rating" && s.rating?.sessionId !== sessionId);
      await postJson(base, "/api/chat/ingest", { platform: "mock", userId: "c", username: "C", message: "10" });
      await postJson(base, "/api/rating/skip");
      const afterSkip = await state(base);
      expect(afterSkip.leaderboard.some((e) => e.sessionId === next.rating!.sessionId)).toBe(false);

      const noRound = await postJson(base, "/api/rating/settle");
      expect([200, 409]).toContain(noRound.status);
    } finally {
      await app.close();
    }

    const boardPath = join(settingsPath, "..", "leaderboard.json");
    expect(existsSync(boardPath)).toBe(true);
    const saved = new LeaderboardStore(boardPath).load();
    expect(saved.some((e) => e.sessionId === sessionId)).toBe(true);

    const restarted = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: true });
    try {
      const s = await state("http://127.0.0.1:" + restarted.port);
      expect(s.leaderboard.some((e) => e.sessionId === sessionId && e.average === 8 && e.voterCount === 2)).toBe(true);
      const cleared = await postJson("http://127.0.0.1:" + restarted.port, "/api/leaderboard/clear");
      expect(cleared.ok).toBe(true);
    } finally {
      await restarted.close();
    }
    expect(new LeaderboardStore(boardPath).load()).toEqual([]);
  }, 30000);

  it("engine finishRating keeps votes while skipRating discards them", () => {
    const engine = new RatingEngine({ ...DEFAULT_SETTINGS.rating, ratingTimingMode: "after-song" });
    engine.observePlayback({ track: track("歌一"), state: "playing", positionMs: 0, updatedAt: 0, lyric: { currentLine: null, nextLine: null, hasLyric: false } }, 1000);
    expect(engine.manualTrigger(2000).ok).toBe(true);
    engine.ingestChat({ platform: "mock", userId: "u", username: "u", message: "6", timestamp: 2100 }, 2100);
    const result = engine.finishRating(3000);
    expect(result.ok).toBe(true);
    const snap = engine.snapshot(3000);
    expect(snap.leaderboard).toHaveLength(1);
    expect(snap.leaderboard[0]?.average).toBe(6);
    expect(snap.finalRating?.voterCount).toBe(1);
  });
});

describe("fix 4: trigger rating errors", () => {
  it("returns 400 when no track is available", async () => {
    const { app, base } = await startApp(false, "auto");
    try {
      const res = await postJson(base, "/api/rating/trigger");
      expect(res.status).toBe(400);
      const body = (await res.json()) as { ok: boolean; error: string };
      expect(body.ok).toBe(false);
      expect(body.error).toMatch(/No track/);
    } finally {
      await app.close();
    }
  });

  it("does not wipe an active round for the same track", async () => {
    const { app, base } = await startApp(true);
    try {
      await waitFor(base, (s) => Boolean(s.playback.track));
      expect((await postJson(base, "/api/rating/trigger")).status).toBe(200);
      const active = await waitFor(base, (s) => s.phase === "rating");
      await postJson(base, "/api/chat/ingest", { platform: "mock", userId: "a", username: "A", message: "9" });
      const again = await postJson(base, "/api/rating/trigger");
      expect(again.status).toBe(409);
      const body = (await again.json()) as { ok: boolean; error: string };
      expect(body.error).toBe("Rating already active for this track");
      const after = await state(base);
      expect(after.rating?.sessionId).toBe(active.rating?.sessionId);
      expect(after.rating?.voterCount).toBe(1);
    } finally {
      await app.close();
    }
  });
});

describe("fix 4: bilibili auth packet and diagnostics helpers", () => {
  it("auth payload includes buvid and protocol fields", () => {
    const payload = JSON.parse(buildAuthPayload({ uid: 0, roomid: 1925375298, key: "token", buvid: "BUVID3-XYZ" })) as Record<string, unknown>;
    expect(payload).toMatchObject({
      uid: 0,
      roomid: 1925375298,
      protover: 3,
      buvid: "BUVID3-XYZ",
      platform: "web",
      type: 2,
      key: "token",
    });
    const packet = encodePacket(OP_AUTH, JSON.stringify(payload), 1);
    expect(decodeFrames(packet).frames[0]?.opcode).toBe(OP_AUTH);
  });

  it("records decode errors instead of dropping them", () => {
    const bad = encodePacket(5, "{not json", 0);
    const decoded = decodeFrames(bad);
    expect(decoded.errors.length).toBeGreaterThan(0);
    const reply = encodePacket(OP_AUTH_REPLY, JSON.stringify({ code: 0 }), 0);
    expect(decodeFrames(reply).frames[0]).toMatchObject({ opcode: OP_AUTH_REPLY, json: { code: 0 } });
  });

  it("rotates the runtime log", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-log-"));
    const log = new RuntimeLog(dir, { maxBytes: 200, rotatedFiles: 2 });
    for (let i = 0; i < 40; i += 1) log.log("test.event", { i, text: "xxxxxxxxxxxxxxxxxxxx" });
    expect(existsSync(log.filePath)).toBe(true);
    expect(existsSync(log.filePath + ".1")).toBe(true);
    expect(existsSync(log.filePath + ".3")).toBe(false);
    expect(readFileSync(log.filePath, "utf8")).toContain("test.event");
  });
});

describe("fix 1 & 2: overlay source", () => {
  it("removes vote pulse and showcase placeholder data", () => {
    const files = [
      "src/web/overlay/OverlayApp.tsx",
      "src/web/overlay/RatingMorph.tsx",
      "src/web/overlay/overlay.css",
    ].map((f) => readFileSync(join(process.cwd(), f), "utf8"));
    for (const text of files) {
      expect(text).not.toMatch(/votePulse|vote-pulse|voteGlow|showcaseIdle|SHOWCASE_DISTRIBUTION/);
    }
    expect(files[2]).toContain(".settlement-shimmer");
    const edge = readFileSync(join(process.cwd(), "src/web/overlay/EdgeMorph.tsx"), "utf8");
    expect(edge).not.toContain("open > 0.88");
    const dash = readFileSync(join(process.cwd(), "src/web/dashboard/DashboardApp.tsx"), "utf8");
    expect(dash).toContain("/api/live/connect-url");
    expect(dash).toContain("demoMode &&");
  });
});

describe("fix 4: bilibili adapter source behavior", () => {
  it("waits for the auth reply before connected and sends buvid", () => {
    const src = readFileSync(join(process.cwd(), "src/server/chat/bilibili.ts"), "utf8");
    expect(src).toContain("buildAuthPayload");
    expect(src).toContain("OP_AUTH_REPLY");
    expect(src).toContain("BILIBILI_AUTH_TIMEOUT_MS");
    const openBlock = src.slice(src.indexOf('socket.on("open"'), src.indexOf('socket.on("message"'));
    expect(openBlock).not.toContain('status: "connected"');
    expect(openBlock).toContain('status: "connecting"');
    expect(src).toContain("diagnostics");
  });
});
