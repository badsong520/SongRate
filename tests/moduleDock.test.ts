import { describe, expect, it } from "vitest";
import { resolveDistributionMode } from "../src/shared/distribution.js";
import { dockSideForRelease, dockedX, EDGE_DOCK_PX } from "../src/shared/moduleDock.js";
import { normalizeModulePlacement, normalizeModulePositions } from "../src/shared/modulePositions.js";
import { mergeSettings } from "../src/server/settingsStore.js";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";

describe("overlay module docking", () => {
  it("maps legacy bars distribution onto the density curve", () => {
    expect(resolveDistributionMode("bars")).toBe("curve");
    expect(resolveDistributionMode("curve")).toBe("curve");
    expect(resolveDistributionMode("off")).toBe("off");
    expect(resolveDistributionMode(null, false)).toBe("off");
  });

  it("keeps legacy x/y placements free-floating and stores dock state", () => {
    expect(normalizeModulePlacement({ x: 40, y: 80 })).toEqual({
      xPct: 2.08,
      yPct: 7.41,
      dockSide: null,
      collapsed: false,
    });
    expect(normalizeModulePlacement({ x: 0, y: 120, dockSide: "left", collapsed: true })).toEqual({
      xPct: 0,
      yPct: 11.11,
      dockSide: "left",
      collapsed: true,
    });
    const merged = mergeSettings(DEFAULT_SETTINGS, {
      overlay: {
        modulePositions: {
          rating: { x: 980, y: 240, dockSide: "right", collapsed: true },
        },
      },
    });
    expect(merged.overlay.modulePositions.rating).toEqual({
      xPct: 51.04,
      yPct: 22.22,
      dockSide: "right",
      collapsed: true,
    });
    expect(normalizeModulePositions({ rating: { x: 12, y: 18 } }).rating).toEqual({
      xPct: 0.63,
      yPct: 1.67,
      dockSide: null,
      collapsed: false,
    });
  });

  it("clamps percentage coordinates inside the viewport", () => {
    expect(normalizeModulePlacement({ xPct: 140, yPct: -12 })).toEqual({
      xPct: 100,
      yPct: 0,
      dockSide: null,
      collapsed: false,
    });
    expect(normalizeModulePlacement({ xPct: 33.333, yPct: 66.666 })).toEqual({
      xPct: 33.33,
      yPct: 66.67,
      dockSide: null,
      collapsed: false,
    });
  });

  it("docks when released near an edge or projected past it", () => {
    expect(EDGE_DOCK_PX).toBe(56);
    expect(dockedX("left", 400, 1280)).toBe(0);
    expect(dockedX("right", 400, 1280)).toBe(880);
    expect(dockSideForRelease({ x: 20, width: 400, velocityX: 0, viewportWidth: 1280 })).toBe("left");
    expect(dockSideForRelease({ x: 860, width: 400, velocityX: 0, viewportWidth: 1280 })).toBe("right");
    expect(dockSideForRelease({ x: 200, width: 400, velocityX: 0, viewportWidth: 1280 })).toBeNull();
    expect(dockSideForRelease({ x: 90, width: 400, velocityX: -400, viewportWidth: 1280 })).toBe("left");
    expect(dockSideForRelease({ x: 820, width: 400, velocityX: 500, viewportWidth: 1280 })).toBe("right");
  });
});
