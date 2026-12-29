import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";
import { buildOverlayUrl, normalizeOverlayStyle } from "../src/shared/overlayUrl.js";
import { mergeSettings } from "../src/server/settingsStore.js";
import { createSongRateApp } from "../src/server/index.js";

describe("overlay appearance settings", () => {
  it("defaults to a frameless compact HUD", () => {
    expect(DEFAULT_SETTINGS.musicSource).toBe("auto");
    expect(DEFAULT_SETTINGS.overlay.style).toBe("frameless");
    expect(DEFAULT_SETTINGS.overlay.opacity).toBe(0.14);
    expect(DEFAULT_SETTINGS.overlay.showCover).toBe(true);
    expect(DEFAULT_SETTINGS.overlay.coverSpin).toBe(false);
    expect(DEFAULT_SETTINGS.overlay.nowPlayingExpanded).toBe(true);
    expect(DEFAULT_SETTINGS.overlay.showDistribution).toBe(true);
    expect(DEFAULT_SETTINGS.overlay.distributionMode).toBe("curve");
    expect(DEFAULT_SETTINGS.overlay.showTitle).toBe(true);
    expect(DEFAULT_SETTINGS.overlay.showLyrics).toBe(true);
    expect(DEFAULT_SETTINGS.overlay.marquee).toBe(true);
    expect(DEFAULT_SETTINGS.overlay.scale).toBe(1);
    expect(DEFAULT_SETTINGS.rating.settlementDurationSec).toBe(30);
    expect(DEFAULT_SETTINGS.rating.ratingDurationSec).toBe(60);
    expect(DEFAULT_SETTINGS.overlay.showLeaderboard).toBe(false);
    expect(DEFAULT_SETTINGS.overlay.leaderboardMaxItems).toBe(5);
    expect(DEFAULT_SETTINGS.overlay.leaderboardAutoPeek).toBe(false);
    expect(DEFAULT_SETTINGS.overlay.modulePositions).toEqual({
      nowPlaying: null,
      rating: null,
      leaderboard: null,
    });
    expect(DEFAULT_SETTINGS.overlay.appearance.preset).toBe("glacier");
    expect(DEFAULT_SETTINGS.overlay.appearance.cardAlpha).toBe(0.62);
    expect(DEFAULT_SETTINGS.overlay.appearance.bubbleAlpha).toBe(0.85);
    expect(DEFAULT_SETTINGS.overlay.appearance.accent).toBe("#B6EEE0");
  });

  it("stores independent module positions and can reset them", () => {
    const moved = mergeSettings(DEFAULT_SETTINGS, {
      overlay: {
        modulePositions: {
          nowPlaying: { x: 120.4, y: 80.6 },
          rating: { x: 240, y: 300 },
          leaderboard: { x: 40, y: 520 },
        },
      },
    });
    expect(moved.overlay.modulePositions.nowPlaying).toEqual({ xPct: 6.27, yPct: 7.46, dockSide: null, collapsed: false });
    expect(moved.overlay.modulePositions.rating).toEqual({ xPct: 12.5, yPct: 27.78, dockSide: null, collapsed: false });
    expect(moved.overlay.modulePositions.leaderboard).toEqual({ xPct: 2.08, yPct: 48.15, dockSide: null, collapsed: false });

    const partial = mergeSettings(moved, {
      overlay: { modulePositions: { rating: { x: 16, y: 24 } } },
    });
    expect(partial.overlay.modulePositions.nowPlaying).toEqual({ xPct: 6.27, yPct: 7.46, dockSide: null, collapsed: false });
    expect(partial.overlay.modulePositions.rating).toEqual({ xPct: 0.83, yPct: 2.22, dockSide: null, collapsed: false });

    const reset = mergeSettings(partial, {
      overlay: { modulePositions: { nowPlaying: null, rating: null, leaderboard: null } },
    });
    expect(reset.overlay.modulePositions).toEqual({
      nowPlaying: null,
      rating: null,
      leaderboard: null,
    });
  });

  it("clamps leaderboard overlay settings and maps the legacy ticker flag", () => {
    const high = mergeSettings(DEFAULT_SETTINGS, {
      overlay: { leaderboardMaxItems: 40, leaderboardPeekSec: 90, showLeaderboard: true, leaderboardAutoPeek: true },
    });
    expect(high.overlay.leaderboardMaxItems).toBe(10);
    expect(high.overlay.leaderboardPeekSec).toBe(15);
    expect(high.overlay.leaderboardAutoPeek).toBe(true);
    const low = mergeSettings(DEFAULT_SETTINGS, { overlay: { leaderboardMaxItems: 0, leaderboardPeekSec: 1 } });
    expect(low.overlay.leaderboardMaxItems).toBe(1);
    expect(low.overlay.leaderboardPeekSec).toBe(2);
    const legacy = mergeSettings(DEFAULT_SETTINGS, { overlay: { showTicker: false } });
    expect(legacy.overlay.showLeaderboard).toBe(false);
    expect(legacy.overlay.showTicker).toBe(false);
  });

  it("clamps settlementDurationSec and keeps finalDisplaySec in sync", () => {
    const high = mergeSettings(DEFAULT_SETTINGS, { rating: { settlementDurationSec: 90 } });
    expect(high.rating.settlementDurationSec).toBe(60);
    expect(high.rating.finalDisplaySec).toBe(60);
    const low = mergeSettings(DEFAULT_SETTINGS, { rating: { settlementDurationSec: 2 } });
    expect(low.rating.settlementDurationSec).toBe(5);
    const legacy = mergeSettings(DEFAULT_SETTINGS, { rating: { finalDisplaySec: 20 } });
    expect(legacy.rating.settlementDurationSec).toBe(20);
    expect(legacy.rating.finalDisplaySec).toBe(20);
  });

  it("maps legacy showDistribution booleans onto distributionMode", () => {
    const off = mergeSettings(DEFAULT_SETTINGS, { overlay: { showDistribution: false } });
    expect(off.overlay.distributionMode).toBe("off");
    expect(off.overlay.showDistribution).toBe(false);
    const on = mergeSettings(DEFAULT_SETTINGS, { overlay: { showDistribution: true } });
    expect(on.overlay.distributionMode).toBe("curve");
    expect(on.overlay.showDistribution).toBe(true);
    const bars = mergeSettings(DEFAULT_SETTINGS, { overlay: { distributionMode: "bars", showDistribution: false } });
    expect(bars.overlay.distributionMode).toBe("curve");
    expect(bars.overlay.showDistribution).toBe(true);
    const invalid = mergeSettings(DEFAULT_SETTINGS, { overlay: { distributionMode: "spark" } });
    expect(invalid.overlay.distributionMode).toBe("curve");
  });

  it("maps legacy theme names onto the new style presets", () => {
    expect(normalizeOverlayStyle("minimal-light")).toBe("light-frost");
    expect(normalizeOverlayStyle("neon")).toBe("dark-glass");
    expect(normalizeOverlayStyle("frameless")).toBe("frameless");
  });

  it("clamps opacity, scale, and marquee speed", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, {
      overlay: {
        style: "light-frost",
        opacity: 1.4,
        scale: 2,
        marqueeSpeed: 4,
        showCover: false,
        coverSpin: true,
        nowPlayingExpanded: false,
        showDistribution: false,
        distributionMode: "curve",
        showTitle: false,
        showLyrics: false,
        marquee: false,
      },
    });
    expect(merged.overlay.style).toBe("light-frost");
    expect(merged.overlay.opacity).toBe(0.85);
    expect(merged.overlay.scale).toBe(1.3);
    expect(merged.overlay.marqueeSpeed).toBe(12);
    expect(merged.overlay.showCover).toBe(false);
    expect(merged.overlay.coverSpin).toBe(true);
    expect(merged.overlay.nowPlayingExpanded).toBe(false);
    expect(merged.overlay.showDistribution).toBe(true);
    expect(merged.overlay.distributionMode).toBe("curve");
    expect(merged.overlay.showTitle).toBe(false);
    expect(merged.overlay.showLyrics).toBe(false);
    expect(merged.overlay.marquee).toBe(false);
  });

  it("builds a copyable overlay URL with appearance params", () => {
    const url = buildOverlayUrl(
      {
        ...DEFAULT_SETTINGS.overlay,
        style: "dark-glass",
        opacity: 0.4,
        scale: 0.8,
        showCover: false,
        coverSpin: true,
        showTitle: false,
        showLyrics: true,
        marquee: true,
        position: "top-right",
      },
      "http://127.0.0.1:8787",
    );
    expect(url).toContain("/overlay?");
    expect(url).toContain("style=dark-glass");
    expect(url).toContain("opacity=0.4");
    expect(url).toContain("scale=0.8");
    expect(url).toContain("showCover=false");
    expect(url).toContain("coverSpin=true");
    expect(url).toContain("nowPlayingExpanded=true");
    expect(url).toContain("showDistribution=true");
    expect(url).toContain("distributionMode=curve");
    expect(url).toContain("showTitle=false");
    expect(url).toContain("showLyrics=true");
    expect(url).toContain("marquee=true");
    expect(url).toContain("position=top-right");
    expect(url).toContain("leaderboard=0");
    expect(url).toContain("leaderboardMax=5");
    expect(url).not.toContain("bg=preview");
    expect(url).not.toContain("preview=1");
    expect(url).not.toContain("SESSDATA");
    expect(url).not.toContain("sessdata");
  });

  it("persists overlay appearance through the settings API", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-overlay-"));
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    try {
      const base = `http://127.0.0.1:${app.port}`;
      const saved = await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overlay: {
            style: "light-frost",
            opacity: 0.22,
            scale: 0.9,
            showCover: false,
            coverSpin: true,
            showTitle: true,
            showLyrics: true,
            marquee: true,
            marqueeSpeed: 48,
            position: "bottom-right",
          },
        }),
      });
      expect(saved.ok).toBe(true);
      const settings = (await saved.json()) as typeof DEFAULT_SETTINGS;
      expect(settings.overlay.style).toBe("light-frost");
      expect(settings.overlay.showCover).toBe(false);
      const state = (await (await fetch(`${base}/api/state`)).json()) as { overlayUrl: string };
      expect(state.overlayUrl).toContain("style=light-frost");
      expect(state.overlayUrl).toContain("showCover=false");
      expect(state.overlayUrl).toContain("coverSpin=true");
      expect(state.overlayUrl).toContain("showLyrics=true");
      expect(state.overlayUrl).toContain("opacity=0.22");
      expect(state.overlayUrl).toContain("lang=zh");
      const placed = await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overlay: {
            modulePositions: {
              nowPlaying: { x: 90, y: 40 },
              rating: { x: 180, y: 220 },
              leaderboard: { x: 64, y: 410 },
            },
          },
        }),
      });
      expect(placed.ok).toBe(true);
      const placedSettings = (await placed.json()) as typeof DEFAULT_SETTINGS;
      expect(placedSettings.overlay.modulePositions.rating).toEqual({ xPct: 9.38, yPct: 20.37, dockSide: null, collapsed: false });
      const reset = await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overlay: { modulePositions: { nowPlaying: null, rating: null, leaderboard: null } },
        }),
      });
      const resetSettings = (await reset.json()) as typeof DEFAULT_SETTINGS;
      expect(resetSettings.overlay.modulePositions.nowPlaying).toBeNull();
      expect(resetSettings.overlay.modulePositions.rating).toBeNull();
      expect(resetSettings.overlay.modulePositions.leaderboard).toBeNull();
      const live = (await (await fetch(`${base}/api/state`)).json()) as {
        playback: { lyric: { hasLyric: boolean; currentLine: string | null } };
      };
      expect(live.playback.lyric.hasLyric).toBe(true);
      expect(live.playback.lyric.currentLine).toBeTruthy();
    } finally {
      await app.close();
    }
  });
});
