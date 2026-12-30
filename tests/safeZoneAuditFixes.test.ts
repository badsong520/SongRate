import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BOARD_HEIGHT,
  COMPACT_EDGE_MARGIN,
  OVERLAY_EDGE_MARGIN,
  defaultModuleLayout,
  overlayEdgeMargin,
  overlayViewportFitScale,
  reservedBoardHeight,
} from "../src/web/overlay/moduleLayout.js";

const root = process.cwd();

describe("safe-zone audit fixes (standard)", () => {
  it("reserves at least the rendered 5-row leaderboard card (518px) instead of 500px", () => {
    expect(BOARD_HEIGHT).toBeGreaterThanOrEqual(518);
    const layout = defaultModuleLayout({ position: "bottom-left", coverVisible: true, viewportWidth: 1920, viewportHeight: 1080 });
    expect(layout.leaderboard.height).toBeGreaterThanOrEqual(518);
  });

  it("grows the reservation to the measured card height for 6-10 rows, never below the 5-row reserve", () => {
    expect(reservedBoardHeight(956)).toBe(956);
    expect(reservedBoardHeight(400)).toBe(BOARD_HEIGHT);
    expect(reservedBoardHeight(undefined)).toBe(BOARD_HEIGHT);
    const layout = defaultModuleLayout({
      position: "bottom-left", coverVisible: true, viewportWidth: 1920, viewportHeight: 1080, boardHeight: 956,
    });
    expect(layout.leaderboard.height).toBe(956);
  });

  it("keeps the default bottom stack clear of the bottom edge on 1920x1080 for 5 and 10 rows", () => {
    for (const measured of [518, 956]) {
      const fit = overlayViewportFitScale({ coverVisible: true, viewportWidth: 1920, viewportHeight: 1080, boardHeight: measured });
      const layout = defaultModuleLayout({
        position: "bottom-left", coverVisible: true, viewportWidth: 1920, viewportHeight: 1080, boardHeight: measured, scale: fit,
      });
      const renderedBottom = layout.leaderboard.y + measured * fit;
      expect(1080 - renderedBottom).toBeGreaterThanOrEqual(OVERLAY_EDGE_MARGIN - 0.01);
      expect(layout.nowPlaying.y).toBeGreaterThanOrEqual(OVERLAY_EDGE_MARGIN - 0.01);
    }
  });

  it("uses a 32px default edge inset on full-size canvases and keeps 16px on compact sources", () => {
    expect(overlayEdgeMargin(1920, 1080)).toBe(32);
    expect(overlayEdgeMargin(1280, 720)).toBe(32);
    expect(overlayEdgeMargin(520, 180)).toBe(COMPACT_EDGE_MARGIN);
    for (const position of ["bottom-left", "top-left"] as const) {
      const layout = defaultModuleLayout({ position, coverVisible: true, viewportWidth: 1920, viewportHeight: 1080 });
      expect(layout.rating.x).toBe(32);
      expect(layout.leaderboard.x).toBe(32);
    }
    expect(defaultModuleLayout({ position: "top-left", coverVisible: true, viewportWidth: 1920, viewportHeight: 1080 }).nowPlaying.y).toBe(32);
    const right = defaultModuleLayout({ position: "bottom-right", coverVisible: true, viewportWidth: 1920, viewportHeight: 1080 });
    expect(1920 - (right.leaderboard.x + right.leaderboard.width)).toBe(32);
    expect(1920 - (right.rating.x + right.rating.width)).toBe(32);
    const compact = defaultModuleLayout({ position: "top-left", coverVisible: true, viewportWidth: 520, viewportHeight: 180 });
    expect(compact.rating.x).toBe(16);
  });

  it("every @font-face url in src CSS resolves to a packaged font file", () => {
    const cssFiles = [
      "src/web/overlay/overlay.css",
      "src/web/overlay/unify-overlay.css",
      "src/web/overlay/leaderboard-v1.css",
      "src/web/overlay/edge-states.css",
      "src/web/dashboard/dashboard.css",
      "src/web/dashboard/unify-dashboard.css",
      "src/web/dashboard/edge-states-dashboard.css",
    ];
    let checked = 0;
    for (const file of cssFiles) {
      const css = readFileSync(join(root, file), "utf8");
      for (const block of css.match(/@font-face\s*{[^}]*}/g) ?? []) {
        for (const m of block.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
          const url = m[1]!;
          const path = url.startsWith("/") ? join(root, "public", url) : resolve(root, dirname(file), url);
          expect(existsSync(path), file + " -> " + url).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(8);
  });

  it("leaderboard fallback families only name fonts that are packaged", () => {
    const css = readFileSync(join(root, "src/web/overlay/leaderboard-v1.css"), "utf8");
    expect(css).not.toMatch(/Noto Serif CJK/);
  });
});
