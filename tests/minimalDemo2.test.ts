import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer, type WebSocket as WsSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { AdapterSessionGuard } from "../src/server/chat/adapterGuard.js";
import { createSongRateApp } from "../src/server/index.js";
import { svgCoverDataUrl } from "../src/server/music/covers.js";
import { exportableSettings, parseSettingsImport, sessionSongsToCsv } from "../src/server/settingsBackup.js";
import { checkForUpdate, compareVersions, pickLatestRelease } from "../src/server/versionCheck.js";
import { VINYL_COVER_DATA_URL, coverOrVinyl, isMissingCover } from "../src/shared/vinylCover.js";
import { DEFAULT_SETTINGS, type LeaderboardEntry, type LiveState } from "../src/shared/types.js";

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "songrate-demo2-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FAKE_SONGS = ["起风了", "夜航星"];

async function getState(base: string): Promise<LiveState> {
  return (await (await fetch(base + "/api/state")).json()) as LiveState;
}

describe("single unified vinyl fallback cover", () => {
  it("returns the same static vinyl asset path for every title/artist/seed and ships a 512x512 PNG", async () => {
    const a = svgCoverDataUrl("起风了", "买辣椒也用券", 0);
    const b = svgCoverDataUrl("Lemon", "米津玄師", 3);
    const c = svgCoverDataUrl("", "", 5);
    expect(a).toBe(VINYL_COVER_DATA_URL);
    expect(b).toBe(VINYL_COVER_DATA_URL);
    expect(c).toBe(VINYL_COVER_DATA_URL);
    expect(VINYL_COVER_DATA_URL).toBe("/assets/vinyl-default.png");
    const { readFileSync } = await import("node:fs");
    const png = readFileSync(join(process.cwd(), "public/assets/vinyl-default.png"));
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(512);
    expect(png.readUInt32BE(20)).toBe(512);
  });

  it("treats missing, blank and legacy colored placeholder covers as missing", () => {
    expect(isMissingCover(null)).toBe(true);
    expect(isMissingCover("")).toBe(true);
    expect(isMissingCover("   ")).toBe(true);
    const legacy = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg><linearGradient id="g"></linearGradient><text x="1">S</text></svg>');
    expect(coverOrVinyl(legacy)).toBe(VINYL_COVER_DATA_URL);
    expect(coverOrVinyl("https://example.com/cover.jpg")).toBe("https://example.com/cover.jpg");
  });

  it("overlay cover component falls back to the vinyl disc", async () => {
    const source = await import("node:fs").then((fs) => fs.readFileSync(join(process.cwd(), "src/web/overlay/OverlayApp.tsx"), "utf8"));
    expect(source).toContain("coverOrVinyl(track.coverUrl)");
    expect(source).toContain("VINYL_COVER_DATA_URL");
  });
});

describe("zero fake songs / votes in production idle state", () => {
  it("production idle state has no track, no rating and no votes", async () => {
    const dir = tempDir();
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath: join(dir, "settings.json"), demoMode: false });
    try {
      const base = "http://127.0.0.1:" + app.port;
      await new Promise((r) => setTimeout(r, 300));
      const state = await getState(base);
      expect(state.demoMode).toBe(false);
      expect(state.playback.track).toBeNull();
      expect(state.rating).toBeNull();
      expect(state.finalRating).toBeNull();
      expect(state.leaderboard).toEqual([]);
      expect(state.scoreLog.filter((item) => item.accepted)).toEqual([]);
      const text = JSON.stringify(state);
      for (const song of FAKE_SONGS) expect(text).not.toContain(song);
    } finally {
      await app.close();
    }
  });

  it("production ignores a saved musicSource=demo setting", async () => {
    const dir = tempDir();
    const settingsPath = join(dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_SETTINGS, musicSource: "demo" }));
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: false });
    try {
      const base = "http://127.0.0.1:" + app.port;
      await new Promise((r) => setTimeout(r, 300));
      const state = await getState(base);
      expect(state.playback.track).toBeNull();
      for (const song of FAKE_SONGS) expect(JSON.stringify(state)).not.toContain(song);
      const sim = await fetch(base + "/api/sim/viewers", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      expect(sim.status).toBe(403);
    } finally {
      await app.close();
    }
  });

  it("explicit demo mode still serves demo tracks", async () => {
    const dir = tempDir();
    const settingsPath = join(dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_SETTINGS, musicSource: "demo" }));
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: true });
    try {
      const state = await getState("http://127.0.0.1:" + app.port);
      expect(state.demoMode).toBe(true);
      expect(state.playback.track?.source).toBe("demo");
    } finally {
      await app.close();
    }
  });

  it("health reports 1.1.0-minimal-release", async () => {
    const dir = tempDir();
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath: join(dir, "settings.json"), demoMode: false });
    try {
      const health = (await (await fetch("http://127.0.0.1:" + app.port + "/api/health")).json()) as { version: string };
      expect(health.version).toBe("1.1.0-minimal-release");
    } finally {
      await app.close();
    }
  });
});

describe("version check", () => {
  const releases = [
    { tag_name: "v0.3.0-demo", html_url: "https://github.com/badsong520/SongRate/releases/tag/v0.3.0-demo" },
    { tag_name: "v0.2.0-minimal-demo", html_url: "https://github.com/badsong520/SongRate/releases/tag/v0.2.0-minimal-demo" },
    { tag_name: "v0.1.0-minimal-demo", html_url: "https://github.com/badsong520/SongRate/releases/tag/v0.1.0-minimal-demo" },
    { tag_name: "v9.0.0-minimal-demo", draft: true },
  ];

  it("prefers minimal releases over newer standard releases", () => {
    expect(pickLatestRelease(releases, { preferMinimal: true })?.version).toBe("0.2.0-minimal-demo");
    expect(pickLatestRelease(releases, { preferMinimal: false })?.version).toBe("0.3.0-demo");
    expect(compareVersions("0.2.0-minimal-demo", "0.2.0-minimal-demo")).toBe(0);
  });

  it("reports no update when the latest minimal release is current", async () => {
    const result = await checkForUpdate({
      currentVersion: "0.2.0-minimal-demo",
      fetchImpl: async (_url, init) => {
        expect(init?.headers?.["User-Agent"]).toBe("SongRate");
        return { ok: true, status: 200, json: async () => releases };
      },
    });
    expect(result.latestVersion).toBe("0.2.0-minimal-demo");
    expect(result.hasUpdate).toBe(false);
    expect(result.offline).toBe(false);
  });

  it("reports an update when a newer minimal release exists", async () => {
    const result = await checkForUpdate({
      currentVersion: "0.2.0-minimal-demo",
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => [...releases, { tag_name: "v0.3.0-minimal-demo" }] }),
    });
    expect(result.hasUpdate).toBe(true);
    expect(result.latestVersion).toBe("0.3.0-minimal-demo");
  });

  it("falls back silently when offline", async () => {
    const result = await checkForUpdate({
      currentVersion: "0.2.0-minimal-demo",
      fetchImpl: async () => {
        throw new Error("offline");
      },
    });
    expect(result.offline).toBe(true);
    expect(result.hasUpdate).toBe(false);
  });

  it("serves GET /api/version/check", async () => {
    const dir = tempDir();
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath: join(dir, "settings.json"), demoMode: false });
    try {
      const res = await fetch("http://127.0.0.1:" + app.port + "/api/version/check");
      expect(res.status).toBe(200);
      const body = (await res.json()) as { currentVersion: string; hasUpdate: boolean };
      expect(body.currentVersion).toBe("1.1.0-minimal-release");
      expect(typeof body.hasUpdate).toBe("boolean");
    } finally {
      await app.close();
    }
  });
});

describe("settings export/import and session CSV", () => {
  it("strips secrets from exported settings", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.connections.bilibiliSessdata = "secret-sess";
    settings.connections.tiktokApiKey = "secret-key";
    const exported = JSON.stringify(exportableSettings(settings, "0.2.0-minimal-demo"));
    expect(exported).not.toContain("secret-sess");
    expect(exported).not.toContain("secret-key");
    expect(exported).not.toContain("bilibiliSessdata");
    expect(exported).not.toContain("tiktokApiKey");
  });

  it("import ignores secrets and invalid shapes", () => {
    const parsed = parseSettingsImport({ settings: { language: "en", connections: { bilibiliSessdata: "x", tiktokApiKey: "y", twitchChannel: "abc" } } });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.patch.connections).toEqual({ twitchChannel: "abc" });
    }
    expect(parseSettingsImport([1, 2]).ok).toBe(false);
    expect(parseSettingsImport({ unrelated: true }).ok).toBe(false);
  });

  it("CSV starts with UTF-8 BOM and lists rated songs", () => {
    const entry: LeaderboardEntry = {
      rank: 1,
      sessionId: "s1",
      track: { id: "t", title: "晴天", artist: "周杰伦", album: "", coverUrl: null, durationMs: 0, source: "smtc" },
      average: 8.5,
      voterCount: 4,
      distribution: [],
      lockedAt: 1700000000000,
      skipped: false,
    };
    const csv = sessionSongsToCsv([entry]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("晴天");
    expect(csv).toContain("8.5");
  });

  it("HTTP export strips secrets, import keeps saved secrets, CSV has BOM", async () => {
    const dir = tempDir();
    const settingsPath = join(dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({
      ...DEFAULT_SETTINGS,
      connections: { ...DEFAULT_SETTINGS.connections, bilibiliSessdata: "keep-sess", tiktokApiKey: "keep-key" },
    }));
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: false });
    try {
      const base = "http://127.0.0.1:" + app.port;
      const exported = await (await fetch(base + "/api/settings/export")).text();
      expect(exported).not.toContain("keep-sess");
      expect(exported).not.toContain("keep-key");

      const imported = await fetch(base + "/api/settings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { language: "en", connections: { bilibiliSessdata: "evil", twitchChannel: "roomx" } } }),
      });
      expect(imported.status).toBe(200);
      await new Promise((r) => setTimeout(r, 500)); // settings file writes are debounced
      const stored = JSON.parse((await import("node:fs")).readFileSync(settingsPath, "utf8")) as typeof DEFAULT_SETTINGS;
      expect(stored.language).toBe("en");
      expect(stored.connections.bilibiliSessdata).toBe("keep-sess");
      expect(stored.connections.tiktokApiKey).toBe("keep-key");
      expect(stored.connections.twitchChannel).toBe("roomx");

      const bad = await fetch(base + "/api/settings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([1]),
      });
      expect(bad.status).toBe(400);

      const csvRes = await fetch(base + "/api/session/export.csv");
      expect(csvRes.status).toBe(200);
      const bytes = new Uint8Array(await csvRes.arrayBuffer());
      expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
    } finally {
      await app.close();
    }
  });
});

describe("cross-platform switch teardown", () => {
  it("guard drops callbacks from replaced generations", () => {
    const guard = new AdapterSessionGuard();
    const seen: string[] = [];
    const first = guard.begin("douyin");
    const firstHandler = guard.wrap("douyin", first, (event: string) => seen.push(event));
    guard.endAll();
    const second = guard.begin("twitch");
    const secondHandler = guard.wrap("twitch", second, (event: string) => seen.push(event));
    firstHandler("stale");
    secondHandler("fresh");
    expect(seen).toEqual(["fresh"]);
  });

  it("switching from Douyin to Twitch stops the old bridge and ignores its late messages", async () => {
    const bridge = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise<void>((resolve) => bridge.once("listening", () => resolve()));
    const bridgePort = (bridge.address() as { port: number }).port;
    const sockets: WsSocket[] = [];
    bridge.on("connection", (socket) => sockets.push(socket));

    const dir = tempDir();
    const settingsPath = join(dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({
      ...DEFAULT_SETTINGS,
      connections: { ...DEFAULT_SETTINGS.connections, douyinWsUrl: `ws://127.0.0.1:${bridgePort}/ws/` },
    }));
    const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, demoMode: false });
    try {
      const base = "http://127.0.0.1:" + app.port;
      const connect = (url: string) =>
        fetch(base + "/api/live/connect-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        });
      expect((await connect("https://live.douyin.com/123456")).status).toBe(200);
      for (let i = 0; i < 40 && sockets.length === 0; i += 1) await new Promise((r) => setTimeout(r, 50));
      expect(sockets.length).toBe(1);
      const oldSocket = sockets[0]!;

      expect((await connect("https://www.twitch.tv/somechannel")).status).toBe(200);
      for (let i = 0; i < 40 && oldSocket.readyState !== oldSocket.CLOSED; i += 1) await new Promise((r) => setTimeout(r, 50));
      expect(oldSocket.readyState).toBe(oldSocket.CLOSED);

      const state = await getState(base);
      const douyin = state.adapters.find((a) => a.id === "douyin");
      const twitch = state.adapters.find((a) => a.id === "twitch");
      expect(douyin?.status).toBe("disconnected");
      expect(twitch?.status).not.toBe("disconnected");
      expect(state.recentMessages.some((m) => m.message.includes("旧房间"))).toBe(false);
    } finally {
      await app.close();
      await new Promise<void>((resolve) => bridge.close(() => resolve()));
    }
  });
});

describe("idle overlay appearance spec", () => {
  it("overlay shows vinyl, 「无」 title/lyrics and 0:00 / 0:00 when no song is connected", async () => {
    const fs = await import("node:fs");
    const overlay = fs.readFileSync(join(process.cwd(), "src/web/overlay/OverlayApp.tsx"), "utf8");
    const rail = fs.readFileSync(join(process.cwd(), "src/web/overlay/MorphingRail.tsx"), "utf8");
    const preview = fs.readFileSync(join(process.cwd(), "src/web/dashboard/DashboardApp.tsx"), "utf8");
    expect(overlay).toContain('const idleText = "无"');
    expect(overlay).toContain("coverOrVinyl(track?.coverUrl)");
    expect(overlay).toContain("lyricLine ?? idleText");
    expect(rail).toContain('"0:00 / 0:00"');
    expect(preview).toContain("preview=minimal");
    for (const song of FAKE_SONGS) {
      expect(overlay).not.toContain(song);
      expect(preview).not.toContain(song);
    }
  });
});
