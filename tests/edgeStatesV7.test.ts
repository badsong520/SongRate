import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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

const read = (rel: string) => readFileSync(new URL("../" + rel, import.meta.url), "utf8");

describe("edge states v7", () => {
  it("never shows 0.0 when there are no valid votes", () => {
    expect(displayRating({ voteCount: 0, average: 0 })).toEqual({ hasRating: false, score: null, voteCount: 0 });
    expect(displayRating({ voteCount: 0, average: null }).score).toBeNull();
    expect(displayScoreText({ voteCount: 0, average: 0 })).toBe("—");
    expect(displayScoreText({ voteCount: 3, average: 9.4 })).toBe("9.4");
    expect(displayRating({ voteCount: 128, average: 9.4 })).toEqual({ hasRating: true, score: "9.4", voteCount: 128 });
  });

  it("keeps the idle baseline assets", () => {
    expect(VINYL_COVER_PATH).toBe("/assets/vinyl-default.png");
    const overlay = read("src/web/overlay/OverlayApp.tsx");
    expect(overlay).toContain("无");
    expect(overlay).toContain("0:00 / 0:00");
    expect(read("src/web/overlay/MorphingRail.tsx")).toContain("0:00 / 0:00");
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
    const dash = read("src/web/dashboard/DashboardApp.tsx");
    expect(dash).toContain("/api/music/redetect");
    expect(dash).toContain("brightSceneFallback");
    expect(read("src/web/overlay/OverlayApp.tsx")).not.toContain("LeaderboardPanel");
  });
});
