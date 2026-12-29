export const OVERLAY_MODULE_IDS = ["nowPlaying", "rating", "leaderboard"] as const;

export type OverlayModuleId = (typeof OVERLAY_MODULE_IDS)[number];

export type DockSide = "left" | "right";

export type ModulePoint = {
  x: number;
  y: number;
};

export type ModulePlacement = {
  xPct: number;
  yPct: number;
  dockSide: DockSide | null;
  collapsed: boolean;
};

export type OverlayModulePositions = Record<OverlayModuleId, ModulePlacement | null>;

export const EMPTY_MODULE_POSITIONS: OverlayModulePositions = {
  nowPlaying: null,
  rating: null,
  leaderboard: null,
};

const LEGACY_CANVAS = { width: 1920, height: 1080 };

export function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(100, Math.max(0, value)) * 100) / 100;
}

export function pixelsToPct(x: number, y: number, width: number, height: number): { xPct: number; yPct: number } {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  return {
    xPct: clampPct((x / safeW) * 100),
    yPct: clampPct((y / safeH) * 100),
  };
}

export function pctToPixels(placement: Pick<ModulePlacement, "xPct" | "yPct">, width: number, height: number): ModulePoint {
  return {
    x: (clampPct(placement.xPct) / 100) * Math.max(1, width),
    y: (clampPct(placement.yPct) / 100) * Math.max(1, height),
  };
}

function readPct(point: Record<string, unknown>, axis: "x" | "y"): number | null {
  const pctKey = axis === "x" ? "xPct" : "yPct";
  if (point[pctKey] !== undefined && point[pctKey] !== null && point[pctKey] !== "") {
    const pct = Number(point[pctKey]);
    return Number.isFinite(pct) ? clampPct(pct) : null;
  }
  const raw = Number(point[axis]);
  if (!Number.isFinite(raw)) return null;
  const span = axis === "x" ? LEGACY_CANVAS.width : LEGACY_CANVAS.height;
  return clampPct((raw / span) * 100);
}

export function normalizeModulePlacement(value: unknown): ModulePlacement | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const point = value as Record<string, unknown>;
  const xPct = readPct(point, "x");
  const yPct = readPct(point, "y");
  if (xPct === null || yPct === null) return null;
  const dockSide = point.dockSide === "left" || point.dockSide === "right" ? point.dockSide : null;
  return {
    xPct,
    yPct,
    dockSide,
    collapsed: point.collapsed === true,
  };
}

export function normalizeModulePoint(value: unknown): ModulePoint | null {
  const placement = normalizeModulePlacement(value);
  if (!placement) return null;
  return pctToPixels(placement, LEGACY_CANVAS.width, LEGACY_CANVAS.height);
}

export function normalizeModulePositions(
  value: unknown,
  base: OverlayModulePositions = EMPTY_MODULE_POSITIONS,
): OverlayModulePositions {
  const next: OverlayModulePositions = {
    nowPlaying: base.nowPlaying,
    rating: base.rating,
    leaderboard: base.leaderboard,
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return next;
  const record = value as Record<string, unknown>;
  for (const id of OVERLAY_MODULE_IDS) {
    if (!(id in record)) continue;
    next[id] = record[id] === null ? null : (normalizeModulePlacement(record[id]) ?? next[id]);
  }
  return next;
}

export function modulePositionsEqual(a: OverlayModulePositions, b: OverlayModulePositions): boolean {
  return OVERLAY_MODULE_IDS.every((id) => {
    const left = a[id];
    const right = b[id];
    if (!left || !right) return left === right;
    return (
      left.xPct === right.xPct &&
      left.yPct === right.yPct &&
      left.dockSide === right.dockSide &&
      left.collapsed === right.collapsed
    );
  });
}
