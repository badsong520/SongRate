import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSongRateApp } from "../src/server/index.js";
import {
  computePlaybackProgress,
  createMorphRailState,
  DEFAULT_IDLE_RETURN_MS,
  ENTER_RATING_SPRING,
  RETURN_PLAYBACK_SPRING,
  stepMorphRail,
} from "../src/shared/morphState.js";
import { buildOverlayUrl } from "../src/shared/overlayUrl.js";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";

describe("SongRate Minimal Edition morph state machine", () => {
  it("uses calm critically-damped springs with zero overshoot", () => {
    expect(ENTER_RATING_SPRING).toEqual({ mass: 1, stiffness: 36, damping: 12 });
    expect(RETURN_PLAYBACK_SPRING).toEqual({ mass: 1, stiffness: 28, damping: 11 });
    expect(DEFAULT_IDLE_RETURN_MS).toBe(7000);
  });

  it("morphs smoothly from live playback -> rating -> 7s idle -> live playback", () => {
    let rail = createMorphRailState(0.2, 7000);
    expect(rail.mode).toBe("playback");
    expect(rail.position).toBeCloseTo(0.2, 4);

    // Playback advances calmly
    rail = stepMorphRail(rail, {
      now: 1000,
      dtSec: 0.016,
      playbackProgress: 0.25,
      ratingActive: false,
      sessionId: "track-1",
      voteCount: 0,
      average: null,
      latestVoteAt: null,
    });
    expect(rail.mode).toBe("playback");
    expect(rail.position).toBeCloseTo(0.25, 4);

    // First viewer vote (9.0) arrives at t=2000 -> switches to rating mode & glides from 0.25 toward 0.90
    let now = 2000;
    rail = stepMorphRail(rail, {
      now,
      dtSec: 0.016,
      playbackProgress: 0.26,
      ratingActive: true,
      sessionId: "s1",
      voteCount: 1,
      average: 9.0,
      latestVoteAt: 2000,
    });
    expect(rail.mode).toBe("rating");
    expect(rail.position).toBeGreaterThan(0.25);
    expect(rail.position).toBeLessThan(0.35); // smooth glide, no snap!

    // Step 1.5s forward -> approaches 0.90 with zero overshoot
    let maxPos = rail.position;
    for (let i = 0; i < 95; i += 1) {
      now += 16;
      rail = stepMorphRail(rail, {
        now,
        dtSec: 0.016,
        playbackProgress: 0.26 + i * 0.0005,
        ratingActive: true,
        sessionId: "s1",
        voteCount: 1,
        average: 9.0,
        latestVoteAt: 2000,
      });
      if (rail.position > maxPos) maxPos = rail.position;
    }
    expect(rail.mode).toBe("rating");
    expect(rail.position).toBeGreaterThan(0.88);
    expect(maxPos).toBeLessThanOrEqual(0.901);

    // Second vote arrives at t=4000 (average drops to 7.5) -> resets 7s idle timer!
    now = 4000;
    rail = stepMorphRail(rail, {
      now,
      dtSec: 0.016,
      playbackProgress: 0.32,
      ratingActive: true,
      sessionId: "s1",
      voteCount: 2,
      average: 7.5,
      latestVoteAt: 4000,
    });
    expect(rail.mode).toBe("rating");
    expect(rail.lastVoteAt).toBe(4000);

    // Still in rating mode at t=10900 (6.9s after last vote)
    rail = stepMorphRail(rail, {
      now: 10900,
      dtSec: 0.016,
      playbackProgress: 0.40,
      ratingActive: true,
      sessionId: "s1",
      voteCount: 2,
      average: 7.5,
      latestVoteAt: 4000,
    });
    expect(rail.mode).toBe("rating");

    // At t=11050 (>= 7s after last vote), smoothly transitions back to playback mode
    now = 11050;
    rail = stepMorphRail(rail, {
      now,
      dtSec: 0.016,
      playbackProgress: 0.42,
      ratingActive: true,
      sessionId: "s1",
      voteCount: 2,
      average: 7.5,
      latestVoteAt: 4000,
    });
    expect(rail.mode).toBe("playback");
    expect(rail.returningToPlayback).toBe(true);
    expect(rail.position).toBeGreaterThan(0.5); // smooth return, no snap!

    // Glide for 2.5s while playback continues advancing -> locks smoothly onto live playback progress
    let liveProgress = 0.42;
    for (let i = 0; i < 160; i += 1) {
      now += 16;
      liveProgress += 0.00008;
      rail = stepMorphRail(rail, {
        now,
        dtSec: 0.016,
        playbackProgress: liveProgress,
        ratingActive: true,
        sessionId: "s1",
        voteCount: 2,
        average: 7.5,
        latestVoteAt: 4000,
      });
    }
    expect(rail.mode).toBe("playback");
    expect(Math.abs(rail.position - liveProgress)).toBeLessThan(0.01);
  });

  it("interpolates live playback progress while playing and holds while paused", () => {
    expect(computePlaybackProgress(30_000, 120_000, "playing", 1000, 16_000)).toBeCloseTo(45_000 / 120_000, 4);
    expect(computePlaybackProgress(30_000, 120_000, "paused", 1000, 16_000)).toBeCloseTo(30_000 / 120_000, 4);
  });
});

describe("SongRate Minimal Edition defaults & /api/live/connect-url", () => {
  it("defaults to during-song rating, no leaderboard, bubbles on, line-bare, and 7s idle return", () => {
    expect(DEFAULT_SETTINGS.rating.ratingTimingMode).toBe("during-song");
    expect(DEFAULT_SETTINGS.overlay.showLeaderboard).toBe(false);
    expect(DEFAULT_SETTINGS.overlay.showTicker).toBe(true);
    expect(DEFAULT_SETTINGS.overlay.ratingStyle).toBe("line-bare");
    expect(DEFAULT_SETTINGS.overlay.ratingIndicator).toBe("dot");
    expect(DEFAULT_SETTINGS.overlay.ratingIdleReturnSec).toBe(7);

    const url = buildOverlayUrl(DEFAULT_SETTINGS.overlay);
    expect(url).toContain("ticker=1");
    expect(url).toContain("leaderboard=0");
    expect(url).toContain("ratingStyle=line-bare");
    expect(url).toContain("idleReturnSec=7");
  });

  it("validates POST /api/live/connect-url and keeps showTicker independent of showLeaderboard", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-minimal-"));
    const srv = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
      demoMode: false,
    });
    const base = `http://127.0.0.1:${srv.port}`;
    try {
      // Invalid URL returns 400
      const bad = await fetch(`${base}/api/live/connect-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://example.com/nope" }),
      });
      expect(bad.status).toBe(400);

      // Toggling showTicker works independently
      const put = await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overlay: {
            showTicker: false,
            coverSpin: true,
            showLyrics: false,
            showTitle: false,
            ratingIndicator: "rocket",
            ratingStyle: "line-glass",
          },
        }),
      });
      expect(put.ok).toBe(true);
      const updated = (await put.json()) as typeof DEFAULT_SETTINGS;
      expect(updated.overlay.showTicker).toBe(false);
      expect(updated.overlay.showLeaderboard).toBe(false);
      expect(updated.overlay.coverSpin).toBe(true);
      expect(updated.overlay.showLyrics).toBe(false);
      expect(updated.overlay.showTitle).toBe(false);
      expect(updated.overlay.ratingIndicator).toBe("rocket");
      expect(updated.overlay.ratingStyle).toBe("line-glass");

      // Disconnect endpoint works cleanly
      const disc = await fetch(`${base}/api/live/disconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(disc.ok).toBe(true);
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
