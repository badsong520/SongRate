import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COMPACT_EDGE_MARGIN,
  defaultModuleLayout,
  overlayEdgeMargin,
} from "../src/web/overlay/moduleLayout.js";

const root = process.cwd();

describe("safe-zone audit fixes (minimal)", () => {
  it("uses a 32px default edge inset on full-size canvases and keeps 16px on compact sources", () => {
    expect(overlayEdgeMargin(1920, 1080)).toBe(32);
    expect(overlayEdgeMargin(1280, 720)).toBe(32);
    expect(overlayEdgeMargin(520, 180)).toBe(COMPACT_EDGE_MARGIN);
    const top = defaultModuleLayout({ position: "top-left", coverVisible: true, viewportWidth: 1920, viewportHeight: 1080 });
    expect(top.rating.x).toBe(32);
    expect(top.nowPlaying.y).toBe(32);
    const right = defaultModuleLayout({ position: "top-right", coverVisible: true, viewportWidth: 1920, viewportHeight: 1080 });
    expect(1920 - (right.rating.x + right.rating.width)).toBe(32);
    const compact = defaultModuleLayout({ position: "top-left", coverVisible: true, viewportWidth: 520, viewportHeight: 180 });
    expect(compact.rating.x).toBe(16);
  });

  it("every @font-face url in src CSS resolves to a packaged font file", () => {
    const cssFiles = [
      "src/web/overlay/overlay.css",
      "src/web/overlay/unify-overlay.css",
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
    expect(checked).toBeGreaterThanOrEqual(6);
  });

  it("does not render a leaderboard", () => {
    const overlay = readFileSync(join(root, "src/web/overlay/OverlayApp.tsx"), "utf8");
    expect(overlay).not.toMatch(/LeaderboardPanel/);
  });
});
