import type { ModulePoint, OverlayModuleId, OverlayPosition } from "../../shared/types";

export const MODULE_POSITION_STORAGE_KEY = "songrate.overlay.modulePositions";

export type ModuleBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ModuleLayout = Record<OverlayModuleId, ModuleBox>;

const STACK_BOTTOM = 16;
const STACK_TOP = 16;
const STACK_GAP = 12;

export function overlayStackWidth(coverVisible: boolean, viewportWidth: number): number {
  const preferred = coverVisible ? 404 : 348;
  return Math.min(preferred, Math.max(160, viewportWidth - 16));
}

export function defaultModuleLayout(options: {
  position: OverlayPosition;
  coverVisible: boolean;
  viewportWidth: number;
  viewportHeight: number;
  scale?: number;
  scales?: Partial<Record<OverlayModuleId, number>>;
}): ModuleLayout {
  const width = overlayStackWidth(options.coverVisible, options.viewportWidth);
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
  let stackX = 16;
  let stackY = options.viewportHeight - STACK_BOTTOM - height;
  if (options.position === "bottom-right" || options.position === "top-right") {
    stackX = options.viewportWidth - width - 16;
  } else if (options.position === "center") {
    stackX = (options.viewportWidth - width) / 2;
  } else {
    stackX = 16;
  }
  if (options.position === "top-left" || options.position === "top-right") {
    stackY = STACK_TOP;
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

/**
 * Scale factor (<= 1) that keeps the default module stack inside a small OBS browser source
 * (e.g. 520x180 or 600x200). Returns exactly 1 whenever the stack already fits, so a
 * 1920x1080 source looks identical to before.
 */
export function overlayViewportFitScale(options: {
  coverVisible: boolean;
  viewportWidth: number;
  viewportHeight: number;
  scale?: number;
  scales?: Partial<Record<OverlayModuleId, number>>;
}): number {
  const vw = options.viewportWidth;
  const vh = options.viewportHeight;
  if (!(vw > 0) || !(vh > 0)) return 1;
  const scale = options.scale ?? 1;
  const scaleOf = (id: OverlayModuleId) => scale * (options.scales?.[id] ?? 1);
  const nowHeight = options.coverVisible ? 112 : 88;
  // Module boxes shrink with scale, but the gaps between them stay STACK_GAP px.
  const scaledModules =
    nowHeight * scaleOf("nowPlaying") + 178 * scaleOf("rating") + 94 * scaleOf("leaderboard");
  const fixedGaps = STACK_GAP * 2;
  const stackWidth = overlayStackWidth(options.coverVisible, vw);
  const margin = 8;
  const fitH = (vh - STACK_TOP - STACK_BOTTOM - fixedGaps) / Math.max(1, scaledModules);
  const fitW = (vw - margin * 2) / Math.max(1, stackWidth * scale);
  const fit = Math.min(1, fitH, fitW);
  if (!Number.isFinite(fit) || fit >= 1) return 1;
  return Math.max(0.15, fit);
}
