import type { ModulePoint, OverlayModuleId, OverlayPosition } from "../../shared/types";

export const MODULE_POSITION_STORAGE_KEY = "songrate.overlay.modulePositions";

export type ModuleBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ModuleLayout = Record<OverlayModuleId, ModuleBox>;

/**
 * Default edge inset (px) for the untouched default layout on a full-size canvas.
 * Was 16px, which sat almost flush against the frame edge (safe-zone audit v1).
 * 32px keeps the default restrained while no longer hugging the edge.
 */
export const OVERLAY_EDGE_MARGIN = 32;
/** Below this canvas size the old compact 16px inset is kept so small OBS sources lose no room. */
export const COMPACT_EDGE_MARGIN = 16;
const COMPACT_VIEWPORT_WIDTH = 960;
const COMPACT_VIEWPORT_HEIGHT = 540;

export function overlayEdgeMargin(viewportWidth: number, viewportHeight: number): number {
  return viewportWidth < COMPACT_VIEWPORT_WIDTH || viewportHeight < COMPACT_VIEWPORT_HEIGHT
    ? COMPACT_EDGE_MARGIN
    : OVERLAY_EDGE_MARGIN;
}

const STACK_GAP = 12;

export function overlayStackWidth(coverVisible: boolean, viewportWidth: number, edgeMargin = COMPACT_EDGE_MARGIN): number {
  const preferred = coverVisible ? 404 : 348;
  return Math.min(preferred, Math.max(160, viewportWidth - edgeMargin * 2));
}

export function defaultModuleLayout(options: {
  position: OverlayPosition;
  coverVisible: boolean;
  viewportWidth: number;
  viewportHeight: number;
  scale?: number;
  scales?: Partial<Record<OverlayModuleId, number>>;
}): ModuleLayout {
  const edge = overlayEdgeMargin(options.viewportWidth, options.viewportHeight);
  const width = overlayStackWidth(options.coverVisible, options.viewportWidth, edge);
  const scale = options.scale ?? 1;
  const scaleOf = (id: OverlayModuleId) => scale * (options.scales?.[id] ?? 1);
  const nowHeight = options.coverVisible ? 112 : 88;
  const ratingHeight = 178;
  const boardHeight = 94;
  const height =
    nowHeight * scaleOf("nowPlaying") +
    ratingHeight * scaleOf("rating") +
    boardHeight * scaleOf("leaderboard") +
    STACK_GAP * 2;
  let stackX = edge;
  let stackY = options.viewportHeight - edge - height;
  if (options.position === "bottom-right" || options.position === "top-right") {
    stackX = options.viewportWidth - width - edge;
  } else if (options.position === "center") {
    stackX = (options.viewportWidth - width) / 2;
  } else {
    stackX = edge;
  }
  if (options.position === "top-left" || options.position === "top-right") {
    stackY = edge;
  } else if (options.position === "center") {
    stackY = (options.viewportHeight - height) / 2;
  }

  const disc = options.coverVisible;
  const dockRight = options.position.endsWith("right");
  const nowWidth = disc ? Math.max(120, width - 36) : width;
  const nowX = disc ? stackX + (dockRight ? 14 : 22) : stackX;

  const ratingY = stackY + nowHeight * scaleOf("nowPlaying") + STACK_GAP;
  const boardY = ratingY + ratingHeight * scaleOf("rating") + STACK_GAP;
  return {
    nowPlaying: { x: nowX, y: stackY, width: nowWidth, height: nowHeight },
    rating: { x: stackX, y: ratingY, width, height: ratingHeight },
    leaderboard: { x: stackX, y: boardY, width, height: boardHeight },
  };
}

export function clampModulePoint(
  point: ModulePoint,
  box: Pick<ModuleBox, "width" | "height">,
  viewportWidth: number,
  viewportHeight: number,
  scale: number,
): ModulePoint {
  const visualWidth = box.width * scale;
  const visualHeight = box.height * scale;
  const minVisible = 36;
  const minX = Math.min(0, minVisible - visualWidth);
  const minY = Math.min(0, minVisible - visualHeight);
  const maxX = Math.max(0, viewportWidth - minVisible);
  const maxY = Math.max(0, viewportHeight - minVisible);
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, point.x))),
    y: Math.round(Math.min(maxY, Math.max(minY, point.y))),
  };
}

export function readStoredModulePositions(): unknown {
  try {
    const raw = localStorage.getItem(MODULE_POSITION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeStoredModulePositions(value: unknown): void {
  try {
    localStorage.setItem(MODULE_POSITION_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Ignore quota or private-mode failures; server settings remain the source of truth.
  }
}
