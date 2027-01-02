import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  compactVoteCount,
  createVoteBatcher,
  displayRating,
  displayScoreText,
  liveRetryDelayMs,
  marqueeFrame,
  marqueeOverflows,
  marqueeSpeedPx,
  LINK_HINT_DELAY_MS,
  MARQUEE_PAUSE_MS,
  VOTE_BATCH_MS,
} from "../src/shared/edgeStates.js";
import { VINYL_COVER_PATH } from "../src/shared/vinylCover.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LeaderboardPanel } from "../src/web/overlay/LeaderboardPanel.js";
import type { LeaderboardEntry } from "../src/shared/types.js";

const read = (rel: string) => readFileSync(new URL("../" + rel, import.meta.url), "utf8");

describe("edge states v7", () => {
  it("never shows 0.0 when there are no valid votes", () => {
    expect(displayRating({ voteCount: 0, average: 0 })).toEqual({ hasRating: false, score: null, voteCount: 0 });
    expect(displayRating({ voteCount: 0, average: null }).score).toBeNull();
    expect(displayScoreText({ voteCount: 0, average: 0 })).toBe("—");
    expect(displayScoreText({ voteCount: 3, average: 9.4 })).toBe("9.4");
    expect(displayRating({ voteCount: 128, average: 9.4 })).toEqual({ hasRating: true, score: "9.4", voteCount: 128 });
  });

  it("renders the settled leaderboard score from voterCount and hides scores with no votes", () => {
    const entry: LeaderboardEntry = {
      rank: 1,
      sessionId: "s1",
      track: { id: "t1", title: "Pretender", artist: "Official髭男dism", album: "Traveler", coverUrl: null, durationMs: 327000, source: "web" },
      voterCount: 6,
      average: 9.2,
      distribution: [],
      lockedAt: 0,
      skipped: false,
    };
    const render = (entries: LeaderboardEntry[]) => renderToStaticMarkup(createElement(LeaderboardPanel, {
      entries, visible: true, title: "本场榜单", emptyLabel: "", marquee: false, marqueeSpeed: 36,
    }));
    const score = (html: string) => [...html.matchAll(/class="lbv1-score"[^>]*>(.*?)<\/em>/g)].map((m) => m[1]);

    expect(displayRating(entry)).toEqual({ hasRating: true, score: "9.2", voteCount: 6 });
    expect(displayScoreText(entry)).toBe("9.2");
    const empty: LeaderboardEntry = { ...entry, sessionId: "s2", rank: 2, voterCount: 0, average: 0 };
    expect(displayScoreText(empty)).toBe("—");
    expect(displayScoreText({ voterCount: 0, voteCount: 3, average: 8 })).toBe("—");

    // Static rendering skips layout effects, which only position the rows in the browser.
    const original = console.error;
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].startsWith("Warning: useLayoutEffect does nothing on the server")) return;
      original(...args);
    });
    try {
      expect(score(render([entry]))).toEqual(["9.2"]);
      expect(score(render([entry, empty]))).toEqual(["9.2", "—"]);
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps the idle baseline assets", () => {
    expect(VINYL_COVER_PATH).toBe("/assets/vinyl-default.png");
    const overlay = read("src/web/overlay/OverlayApp.tsx");
    expect(overlay).toContain("无");
    expect(overlay).toContain("0:00 / 0:00");
  });

  it("scrolls a title only when it is strictly wider than its viewport", () => {
    expect(marqueeOverflows(433, 433)).toBe(false);
    expect(marqueeOverflows(434, 433)).toBe(true);
    expect(marqueeOverflows(1013, 433)).toBe(true);
    const marquee = read("src/web/overlay/Marquee.tsx");
    expect(marquee).not.toContain("clientWidth + 2");
    expect(marquee).toContain("marqueeOverflows");
  });

  it("holds 2.5s, travels at 32px/s by default band, and stays inside 28–36px/s", () => {
    expect(MARQUEE_PAUSE_MS).toBe(2500);
    expect(marqueeSpeedPx(36)).toBe(36);
    expect(marqueeSpeedPx(12)).toBe(28);
    expect(marqueeSpeedPx(80)).toBe(36);
    expect(marqueeFrame(0, 320, 32).x).toBe(0);
    expect(marqueeFrame(2499, 320, 32).x).toBe(0);
    expect(marqueeFrame(2500, 320, 32).x).toBe(0);
    expect(marqueeFrame(3500, 320, 32).x).toBeCloseTo(-32, 5);
    expect(marqueeFrame(4500, 320, 32).x).toBeCloseTo(-64, 5);
    const start = marqueeFrame(100, 320, 32);
    expect(start.fadeLeft).toBe(0);
    const endHold = marqueeFrame(2500 + 10000 + 2500, 320, 32);
    expect(endHold.x).toBe(-320);
    expect(endHold.fadeRight).toBe(0);
  });

  it("batches numeric readouts in a fixed 250ms window and drops the previous song", () => {
    expect(VOTE_BATCH_MS).toBe(250);
    const scheduled: Array<{ fn: () => void; ms: number }> = [];
    const rendered: number[] = [];
    const batcher = createVoteBatcher(
      (snap) => rendered.push(snap.votes),
      (fn, ms) => {
        scheduled.push({ fn, ms });
        return scheduled.length;
      },
      () => undefined,
    );
    batcher.push({ songId: "a", average: 8, votes: 1 });
    batcher.push({ songId: "a", average: 9, votes: 2 });
    batcher.push({ songId: "a", average: 9.4, votes: 128 });
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]!.ms).toBe(250);
    expect(rendered).toEqual([]);
    scheduled[0]!.fn();
    expect(rendered).toEqual([128]);

    batcher.push({ songId: "a", average: 9, votes: 129 });
    batcher.push({ songId: "b", average: null, votes: 0 });
    expect(rendered).toEqual([128, 0]);
  });

  it("delays the overlay reconnect hint by 1500ms and backs off up to 30s", () => {
    expect(LINK_HINT_DELAY_MS).toBe(1500);
    expect([0, 1, 2, 3, 4, 5, 6].map(liveRetryDelayMs)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    const hint = read("src/web/overlay/ConnectionHint.tsx");
    expect(hint).toContain("重连中");
    const css = read("src/web/overlay/edge-states.css");
    expect(css).toContain("#e8c48e");
    expect(css).not.toMatch(/sr-link-hint[\s\S]{0,400}(#f00|#ff0000|red)/i);
  });

  it("caps glow and keeps compact vote labels", () => {
    const css = read("src/web/overlay/edge-states.css");
    expect(css).toContain("min(0.56");
    expect(css).toContain("min(32%");
    expect(css).toContain("tabular-nums");
    expect(compactVoteCount(9999)).toBe("9999");
    expect(compactVoteCount(10000)).toBe("10k");
    expect(compactVoteCount(100000000)).toBe("99m+");
  });

  it("wires bright-scene fallback and dashboard redetect without changing default scale", () => {
    const overlay = read("src/web/overlay/OverlayApp.tsx");
    expect(overlay).toContain("brightSceneFallback");
    expect(overlay).toContain("ConnectionHint");
    const dash = read("src/web/dashboard/DashboardApp.tsx") + "\n" + read("src/web/dashboard/SettingsDrawer.tsx");
    expect(dash).toContain("/api/music/redetect");
    expect(dash).toContain("brightSceneFallback");
    expect(dash).toContain("scaleAll");
  });
});
