import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COMPACT_EDGE_MARGIN,
  defaultModuleLayout,
  overlayEdgeMargin,
} from "../src/web/overlay/moduleLayout.js";
import { fitOverlayModule } from "../src/shared/livePreview.js";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";
import { mergeSettings } from "../src/server/settingsStore.js";

const root = process.cwd();

function fitted(viewportWidth: number, viewportHeight: number, overrides: Partial<Parameters<typeof fitOverlayModule>[0]> = {}) {
  const coverVisible = true;
  const position = (overrides.position ?? DEFAULT_SETTINGS.overlay.position) as typeof DEFAULT_SETTINGS.overlay.position;
  const layout = defaultModuleLayout({ position, coverVisible, viewportWidth, viewportHeight });
  return fitOverlayModule({
    x: layout.nowPlaying.x,
    y: layout.nowPlaying.y,
    width: 410,
    height: 107,
    scale: DEFAULT_SETTINGS.overlay.scale,
    viewportWidth,
    viewportHeight,
    position,
    isDefault: true,
    ...overrides,
  });
}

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

  it("places the default minimal widget 56px from the left and 140px above the bottom at 1080p", () => {
    expect(DEFAULT_SETTINGS.overlay.position).toBe("bottom-left");
    const fit = fitted(1920, 1080);
    expect(fit).toEqual({ x: 56, y: 1080 - 140 - 107, scale: 1 });
    expect(1080 - (fit.y + 107 * fit.scale)).toBe(140);
  });

  it.each([[960, 540], [1280, 720], [1920, 1080], [2560, 1440], [1080, 1920]])(
    "anchors the default widget by its rendered size on a %i × %i canvas",
    (w, h) => {
      for (const scale of [0.9, 1, 1.2]) {
        for (const height of [88, 107, 112.5]) {
          const fit = fitted(w, h, { scale, height });
          expect(fit.x).toBeCloseTo(56);
          expect(h - (fit.y + height * fit.scale)).toBeCloseTo(140);
        }
      }
    },
  );

  it("accounts for a cover that extends beyond the widget", () => {
    const fit = fitted(1920, 1080, { scale: 0.9, coverLeftOverflow: 10, coverBottomOverflow: 8 });
    expect(fit.x - 10 * fit.scale).toBeCloseTo(56);
    expect(1080 - (fit.y + (107 + 8) * fit.scale)).toBeCloseTo(140);
  });

  it.each([[959, 540], [960, 539], [520, 180], [699, 400], [700, 400]])(
    "keeps the previous compact layout on a %i × %i source",
    (w, h) => {
      const margin = Math.min(w < 700 || h < 400 ? 8 : 12, w / 10, h / 10);
      const fit = fitted(w, h, { width: 392 });
      expect(fit.x).toBe(margin);
      expect(h - (fit.y + 107 * fit.scale)).toBeCloseTo(margin);
    },
  );

  it("preserves saved or dragged positions and other selected anchor positions", () => {
    expect(fitted(1920, 1080, { isDefault: false, x: 320, y: 410 })).toEqual({ x: 320, y: 410, scale: 1 });
    expect(fitted(1920, 1080, { isDefault: false, x: 0, y: 410, dockSide: "left" })).toEqual({ x: 12, y: 410, scale: 1 });
    expect(fitted(1920, 1080, { isDefault: false, dockSide: "right", x: 320, y: 410 })).toEqual({ x: 1920 - 410 - 12, y: 410, scale: 1 });
    const saved = { xPct: 30, yPct: 40, dockSide: null, collapsed: false };
    const merged = mergeSettings(DEFAULT_SETTINGS, { overlay: { modulePositions: { nowPlaying: saved } } });
    expect(merged.overlay.modulePositions.nowPlaying).toEqual(saved);
    expect(fitted(1920, 1080, { position: "top-left" })).toEqual({ x: 54, y: 32, scale: 1 });
    expect(fitted(1920, 1080, { position: "bottom-right" }).x).toBe(1920 - 410 - 16);
  });

  it("uses a 400–420px widget on full-size canvases without changing compact widths", () => {
    const base = readFileSync(join(root, "src/web/overlay/overlay.css"), "utf8");
    const unified = readFileSync(join(root, "src/web/overlay/unify-overlay.css"), "utf8");
    const match = unified.match(/@media \(min-width: 960px\) and \(min-height: 540px\)\s*\{\s*\.overlay-root \.sr-mini-widget\s*\{\s*width:\s*(\d+)px;/);
    expect(match).not.toBeNull();
    const width = Number(match![1]) * DEFAULT_SETTINGS.overlay.scale * DEFAULT_SETTINGS.overlay.appearance.scaleAll;
    expect(width).toBeGreaterThanOrEqual(400);
    expect(width).toBeLessThanOrEqual(420);
    expect(base).toMatch(/\.sr-mini-widget\s*\{\s*position: relative;\s*width: 392px;/);
  });

  it("keeps vote bubbles enabled by default and respects a saved disabled setting", () => {
    expect(DEFAULT_SETTINGS.overlay.showTicker).toBe(true);
    expect(mergeSettings(DEFAULT_SETTINGS, {}).overlay.showTicker).toBe(true);
    expect(mergeSettings(DEFAULT_SETTINGS, { overlay: { showTicker: false } }).overlay.showTicker).toBe(false);
    expect(DEFAULT_SETTINGS.overlay.showLeaderboard).toBe(false);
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
