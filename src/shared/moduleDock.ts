export const EDGE_DOCK_PX = 56;
export const DOCK_PROJECTION_SEC = 0.18;

export function dockSideForRelease(options: {
  x: number;
  width: number;
  velocityX: number;
  viewportWidth: number;
}): "left" | "right" | null {
  const projected = options.x + options.velocityX * DOCK_PROJECTION_SEC;
  const right = options.x + options.width;
  const projectedRight = projected + options.width;
  const nearLeft = options.x <= EDGE_DOCK_PX || projected <= EDGE_DOCK_PX;
  const nearRight =
    right >= options.viewportWidth - EDGE_DOCK_PX || projectedRight >= options.viewportWidth - EDGE_DOCK_PX;
  if (nearLeft && nearRight) return options.x + options.width / 2 < options.viewportWidth / 2 ? "left" : "right";
  if (nearLeft) return "left";
  if (nearRight) return "right";
  return null;
}

export function dockedX(side: "left" | "right", width: number, viewportWidth: number): number {
  return side === "left" ? 0 : Math.max(0, viewportWidth - width);
}
