import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSongRateApp } from "../src/server/index.js";
import { AdapterSessionGuard } from "../src/server/chat/adapterGuard.js";
import { exportableSettings, parseSettingsImport, sessionSongsToCsv } from "../src/server/settingsBackup.js";
import { checkForUpdate, compareVersions, pickLatestRelease, readLocalVersion } from "../src/server/versionCheck.js";
import { svgCoverDataUrl } from "../src/server/music/covers.js";
import { VINYL_COVER_DATA_URL } from "../src/shared/vinylCover.js";
import { overlayViewportFitScale, defaultModuleLayout } from "../src/web/overlay/moduleLayout.js";
import { DEFAULT_SETTINGS, type LeaderboardEntry } from "../src/shared/types.js";

async function withApp(
  options: { demoMode: boolean; settings?: Record<string, unknown> },
  run: (base: string) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "songrate-demo3-"));
  const settingsPath = join(dir, "settings.json");
  if (options.settings) writeFileSync(settingsPath, JSON.stringify(options.settings));
  const app = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath, leaderboardPath: join(dir, "leaderboard.json"), demoMode: options.demoMode });
  try {
    await run("http://127.0.0.1:" + app.port);
  } finally {
    await app.close();
  }
}

describe("version check", () => {
  it("compares demo versions and prefers the highest release including pre-releases", () => {
    expect(compareVersions("0.3.0-demo", "0.2.0-demo")).toBeGreaterThan(0);
    expect(compareVersions("v0.3.0-demo", "0.3.0-demo")).toBe(0);
    expect(compareVersions("0.3.0", "0.3.0-demo")).toBeGreaterThan(0);
    const latest = pickLatestRelease([
      { tag_name: "v0.2.0-demo", prerelease: true, html_url: "https://github.com/badsong520/SongRate/releases/tag/v0.2.0-demo" },
      { tag_name: "v0.4.0-demo", draft: true },
      { tag_name: "v0.3.1-demo", prerelease: true, html_url: "https://github.com/badsong520/SongRate/releases/tag/v0.3.1-demo" },
    ]);
    expect(latest?.version).toBe("0.3.1-demo");
  });

  it("reports an update and falls back silently when offline", async () => {
    const ok = await checkForUpdate({
      currentVersion: "0.3.0-demo",
      fetchImpl: async (_url, init) => {
        expect(init?.headers?.["User-Agent"]).toBe("SongRate");
        return { ok: true, status: 200, json: async () => [{ tag_name: "v0.4.0-demo", html_url: "https://github.com/badsong520/SongRate/releases/tag/v0.4.0-demo" }] };
      },
    });
    expect(ok).toMatchObject({ currentVersion: "0.3.0-demo", latestVersion: "0.4.0-demo", hasUpdate: true, offline: false });

    const same = await checkForUpdate({
      currentVersion: "0.3.0-demo",
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => [{ tag_name: "v0.3.0-demo" }] }),
    });
    expect(same.hasUpdate).toBe(false);

    const limited = await checkForUpdate({ currentVersion: "0.3.0-demo", fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({}) }) });
    expect(limited).toMatchObject({ hasUpdate: false, offline: true, latestVersion: null });

    const offline = await checkForUpdate({ currentVersion: "0.3.0-demo", fetchImpl: async () => { throw new Error("ENOTFOUND"); } });
    expect(offline.offline).toBe(true);
  });

  it("reads the local package version", () => {
    expect(readLocalVersion()).toBe("1.2.0");
  });
});

describe("settings backup and session CSV", () => {
  it("strips secrets from exported settings", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.connections.bilibiliSessdata = "secret-sess";
    settings.connections.tiktokApiKey = "secret-key";
    const exported = exportableSettings(settings, "0.3.0-demo");
    const text = JSON.stringify(exported);
    expect(text).not.toContain("secret-sess");
    expect(text).not.toContain("secret-key");
    expect(text).not.toContain("bilibiliSessdata");
    expect(text).not.toContain("tiktokApiKey");
  });

  it("validates imports and ignores secrets in imported files", () => {
    expect(parseSettingsImport(null).ok).toBe(false);
    expect(parseSettingsImport({ foo: 1 }).ok).toBe(false);
    const parsed = parseSettingsImport({ settings: { language: "en", connections: { twitchChannel: "abc", bilibiliSessdata: "leak", tiktokApiKey: "leak" } } });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.patch.language).toBe("en");
      expect(JSON.stringify(parsed.patch)).not.toContain("leak");
    }
  });

  it("writes CSV with UTF-8 BOM, escaping and the requested columns", () => {
    const entry: LeaderboardEntry = {
      rank: 1,
      sessionId: "s1",
      track: { id: "t", title: '起风了, "现场"', artist: "买辣椒也用券", album: "", coverUrl: null, durationMs: 0, source: "test" },
      average: 8.666,
      voterCount: 3,
      distribution: [],
      lockedAt: Date.UTC(2026, 11, 30),
      skipped: false,
    };
    const csv = sessionSongsToCsv([entry]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines[0]).toBe("title,artist,average,votes,settledAt");
    expect(lines[1]).toContain('"起风了, ""现场""",买辣椒也用券,8.67,3,2026-12-30T00:00:00.000Z');
  });

  it("serves export/import/csv/version endpoints", async () => {
    await withApp({ demoMode: false }, async (base) => {
      await fetch(base + "/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connections: { bilibiliSessdata: "topsecret", tiktokApiKey: "topkey" } }),
      });
      const exported = await fetch(base + "/api/settings/export");
      expect(exported.headers.get("content-disposition")).toContain("songrate-settings.json");
      const text = await exported.text();
      expect(text).not.toContain("topsecret");
      expect(text).not.toContain("topkey");

      const imported = await fetch(base + "/api/settings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: text.replace('"language": "zh"', '"language": "en"'),
      });
      const importedBody = (await imported.json()) as { ok: boolean; settings: { language: string; connections: { bilibiliSessdata: string } } };
      expect(importedBody.ok).toBe(true);
      expect(importedBody.settings.language).toBe("en");
      // Existing secret survives an import round trip (it is masked in responses).
      expect(importedBody.settings.connections.bilibiliSessdata).toBe("********");

      const bad = await fetch(base + "/api/settings/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: "[1,2]" });
      expect(bad.status).toBe(400);

      const csv = await fetch(base + "/api/session/export.csv");
      expect(csv.headers.get("content-type")).toContain("text/csv");
      const bytes = new Uint8Array(await csv.arrayBuffer());
      expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf]);

      const health = (await (await fetch(base + "/api/health")).json()) as { version: string };
      expect(health.version).toBe("1.2.0");
      const version = (await (await fetch(base + "/api/version/check")).json()) as Record<string, unknown>;
      expect(Object.keys(version).sort()).toEqual(["checkedAt", "currentVersion", "hasUpdate", "latestVersion", "offline", "releaseUrl"]);
    });
  });
});

describe("stale adapter guard", () => {
  it("drops callbacks from stopped or replaced adapters", () => {
    const guard = new AdapterSessionGuard();
    const seen: string[] = [];
    const bili = guard.begin("bilibili");
    const biliHandler = guard.wrap<string>("bilibili", bili, (m) => seen.push(m));
    biliHandler("bili-1");
    // Switch to Twitch: everything old is invalidated.
    guard.endAll();
    const twitch = guard.begin("twitch");
    const twitchHandler = guard.wrap<string>("twitch", twitch, (m) => seen.push(m));
    biliHandler("bili-late");
    twitchHandler("twitch-1");
    // Reconnect Twitch to another channel: the previous Twitch generation is stale.
    guard.end("twitch");
    const twitch2 = guard.begin("twitch");
    twitchHandler("twitch-old-late");
    guard.wrap<string>("twitch", twitch2, (m) => seen.push(m))("twitch-2");
    guard.end("twitch");
    expect(seen).toEqual(["bili-1", "twitch-1", "twitch-2"]);
    expect(guard.droppedCount).toBe(2);
  });
});

describe("production never shows demo songs", () => {
  it("stays idle when production settings select the demo music source", async () => {
    await withApp({ demoMode: false, settings: { musicSource: "demo" } }, async (base) => {
      const state = (await (await fetch(base + "/api/state")).json()) as { playback: { track: unknown }; demoMode: boolean; leaderboard: unknown[] };
      expect(state.demoMode).toBe(false);
      expect(state.playback.track).toBeNull();
      const text = JSON.stringify(state);
      expect(text).not.toContain("起风了");
      expect(text).not.toContain("夜航星");
    });
  });

  it("stays idle in production auto mode with no player, including preview state", async () => {
    await withApp({ demoMode: false, settings: { musicSource: "auto", connections: { nowPlayingUrl: "http://127.0.0.1:9" } } }, async (base) => {
      const state = (await (await fetch(base + "/api/state")).json()) as { playback: { track: unknown } };
      expect(state.playback.track).toBeNull();
      expect(JSON.stringify(state)).not.toMatch(/起风了|夜航星/);
    });
  });

  it("still plays demo tracks when demo mode is explicitly enabled", async () => {
    await withApp({ demoMode: true, settings: { musicSource: "demo" } }, async (base) => {
      const state = (await (await fetch(base + "/api/state")).json()) as { playback: { track: { source: string } | null } };
      expect(state.playback.track?.source).toBe("demo");
    });
  });
});

describe("unified vinyl fallback cover", () => {
  it("returns the same static vinyl asset path for every title and seed and ships a 512x512 PNG", async () => {
    expect(svgCoverDataUrl("夜航星", "不才", 0)).toBe(VINYL_COVER_DATA_URL);
    expect(svgCoverDataUrl("起风了", "买辣椒也用券", 3)).toBe(VINYL_COVER_DATA_URL);
    expect(VINYL_COVER_DATA_URL).toBe("/assets/vinyl-default.png");
    const { readFileSync } = await import("node:fs");
    const png = readFileSync(join(process.cwd(), "public/assets/vinyl-default.png"));
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(512);
    expect(png.readUInt32BE(20)).toBe(512);
  });
});

describe("small OBS canvas auto-fit", () => {
  it("keeps 1920x1080 unchanged and shrinks small sources so the stack fits", () => {
    expect(overlayViewportFitScale({ coverVisible: true, viewportWidth: 1920, viewportHeight: 1080 })).toBe(1);
    for (const [w, h] of [[520, 180], [600, 200]] as const) {
      const fit = overlayViewportFitScale({ coverVisible: true, viewportWidth: w, viewportHeight: h });
      expect(fit).toBeLessThan(1);
      const layout = defaultModuleLayout({ position: "bottom-left", coverVisible: true, viewportWidth: w, viewportHeight: h, scale: fit });
      expect(layout.nowPlaying.y).toBeGreaterThanOrEqual(0);
    }
    const before = defaultModuleLayout({ position: "bottom-left", coverVisible: true, viewportWidth: 520, viewportHeight: 180 });
    expect(before.nowPlaying.y).toBeLessThan(0);
  });
});
