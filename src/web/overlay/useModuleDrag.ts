import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { dockSideForRelease, dockedX } from "../../shared/moduleDock";
import {
  EMPTY_MODULE_POSITIONS,
  modulePositionsEqual,
  normalizeModulePositions,
  pctToPixels,
  pixelsToPct,
  type DockSide,
  type ModulePlacement,
  type OverlayModuleId,
  type OverlayModulePositions,
} from "../../shared/modulePositions";
import type { OverlayPosition } from "../../shared/types";
import { saveSettings } from "../shared/api";
import {
  clampModulePoint,
  defaultModuleLayout,
  readStoredModulePositions,
  type ModuleLayout,
} from "./moduleLayout";
import { createSpring, stepSpring, type SpringState } from "./spring";
import { fitOverlayModule } from "../../shared/livePreview";

const DRAG_THRESHOLD = 4;
const UNDOCK_PX = 56;
const FOLLOW_STIFFNESS = 520;
const FOLLOW_DAMPING = 44;
const SETTLE_STIFFNESS = 120;
const SETTLE_DAMPING = 22;
const LIFT_STIFFNESS = 180;
const LIFT_DAMPING = 24;
const RELEASE_PROJECTION_SEC = 0.16;
const MAX_VELOCITY = 2400;

type ModuleMotion = {
  x: SpringState;
  y: SpringState;
  lift: SpringState;
  targetX: number;
  targetY: number;
  dockSide: DockSide | null;
  collapsed: boolean;
  seeded: boolean;
};

type DragSession = {
  id: OverlayModuleId;
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
  lastX: number;
  lastY: number;
  lastT: number;
  velocityX: number;
  velocityY: number;
  stop: () => void;
};

function defaultDock(position: OverlayPosition): DockSide | null {
  if (position === "center") return null;
  return position.endsWith("right") ? "right" : "left";
}

function clampVelocity(value: number): number {
  return Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, value));
}

function measureMinimalVisualBounds(anchor: HTMLElement, widget: HTMLElement) {
  const transform = getComputedStyle(anchor).transform;
  const currentScale = transform && transform !== "none" ? new DOMMatrixReadOnly(transform).a : 1;
  if (!Number.isFinite(currentScale) || currentScale <= 0) {
    return { height: widget.offsetHeight, leftOverflow: 0, bottomOverflow: 0 };
  }
  const origin = anchor.getBoundingClientRect();
  const box = widget.getBoundingClientRect();
  let left = box.left;
  let bottom = box.bottom;
  const cover = widget.querySelector<HTMLElement>(".sr-mini-cover");
  if (cover) {
    const coverRect = cover.getBoundingClientRect();
    if (coverRect.width > 0 && coverRect.height > 0) {
      left = Math.min(left, coverRect.left);
      bottom = Math.max(bottom, coverRect.bottom);
    }
  }
  const height = (box.bottom - origin.top) / currentScale;
  return {
    height: height > 0 ? height : widget.offsetHeight,
    leftOverflow: Math.max(0, (origin.left - left) / currentScale),
    bottomOverflow: Math.max(0, (bottom - box.bottom) / currentScale),
  };
}

export function useModuleDrag(options: {
  position: OverlayPosition;
  coverVisible: boolean;
  scale: number;
  saved: OverlayModulePositions | undefined;
  persistPositions?: boolean;
  scales?: Partial<Record<OverlayModuleId, number>>;
  onActivate?: (id: OverlayModuleId) => void;
}) {
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === "undefined" ? 1280 : window.innerWidth,
    height: typeof window === "undefined" ? 720 : window.innerHeight,
  }));
  const [placements, setPlacements] = useState<OverlayModulePositions>(() =>
    normalizeModulePositions(options.saved ?? readStoredModulePositions()),
  );
  const [draggingId, setDraggingId] = useState<OverlayModuleId | null>(null);
  const placementsRef = useRef(placements);
  const dragRef = useRef<DragSession | null>(null);
  const anchors = useRef<Partial<Record<OverlayModuleId, HTMLElement | null>>>({});
  const motion = useRef<Record<OverlayModuleId, ModuleMotion>>({
    nowPlaying: freshMotion(),
    rating: freshMotion(),
    leaderboard: freshMotion(),
  });
  const frame = useRef(0);
  const lastTs = useRef(0);
  const scaleRef = useRef(options.scale);
  const viewportRef = useRef(viewport);
  const layoutRef = useRef<ModuleLayout | null>(null);
  const onActivateRef = useRef(options.onActivate);
  const persistPositionsRef = useRef(options.persistPositions !== false);
  const scalesRef = useRef(options.scales ?? {});
  const positionRef = useRef(options.position);
  positionRef.current = options.position;
  const visibleRef = useRef<Partial<Record<OverlayModuleId, { x: number; y: number; scale: number }>>>({});
  const savedKey = JSON.stringify(normalizeModulePositions(options.saved ?? EMPTY_MODULE_POSITIONS));
  placementsRef.current = placements;
  scaleRef.current = options.scale;
  viewportRef.current = viewport;
  onActivateRef.current = options.onActivate;
  persistPositionsRef.current = options.persistPositions !== false;
  scalesRef.current = options.scales ?? {};

  const layout = defaultModuleLayout({
    position: options.position,
    coverVisible: options.coverVisible,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    scale: options.scale,
    scales: options.scales,
  });
  layoutRef.current = layout;

  const paint = (id: OverlayModuleId) => {
    const el = anchors.current[id];
    const item = motion.current[id];
    if (!el || !item) return;
    let scale = scaleRef.current * (scalesRef.current[id] ?? 1) * item.lift.value;
    let x = item.x.value;
    let y = item.y.value;
    const widget = el.querySelector<HTMLElement>(":scope > .sr-mini-widget");
    if (widget && widget.offsetWidth > 0 && widget.offsetHeight > 0) {
      const isDefault = !placementsRef.current[id] && !dragRef.current;
      const visual =
        isDefault && positionRef.current === "bottom-left" && window.innerWidth >= 960 && window.innerHeight >= 540
          ? measureMinimalVisualBounds(el, widget)
          : null;
      const fitted = fitOverlayModule({
        x, y, scale,
        width: widget.offsetWidth,
        height: visual?.height ?? widget.offsetHeight,
        coverLeftOverflow: visual?.leftOverflow,
        coverBottomOverflow: visual?.bottomOverflow,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        position: positionRef.current,
        isDefault,
        dockSide: dragRef.current ? null : placementsRef.current[id]?.dockSide,
      });
      x = fitted.x;
      y = fitted.y;
      scale = fitted.scale;
      visibleRef.current[id] = { x, y, scale };
      const bubbles = el.querySelector<HTMLElement>(".sr-mini-bubbles");
      if (bubbles) {
        const above = y / scale;
        const below = (window.innerHeight - y) / scale - widget.offsetHeight;
        const compactBubbles = above < 165;
        const flipBubbles = compactBubbles && above < 65 && below > above;
        bubbles.classList.toggle("is-compact", compactBubbles);
        if (flipBubbles) {
          // Place bubbles below widgets that sit near the top, keeping text upright.
          const flipFit = Math.max(0.05, Math.min(1, below / 120));
          bubbles.style.transformOrigin = "center bottom";
          bubbles.style.transform = "translateY(" + widget.offsetHeight + "px) scale(" + flipFit.toFixed(4) + ", " + (-flipFit).toFixed(4) + ")";
        } else {
          const bubbleFit = Math.max(0.05, Math.min(1, above / (compactBubbles ? 110 : 165)));
          bubbles.style.transformOrigin = "center bottom";
          bubbles.style.transform = bubbleFit < 1 ? "scale(" + bubbleFit.toFixed(4) + ")" : "";
        }
        bubbles.classList.toggle("is-below", flipBubbles);
      }
    }
    el.style.transform = "translate3d(" + x.toFixed(2) + "px, " + y.toFixed(2) + "px, 0) scale(" + scale.toFixed(4) + ")";
  };

  const paintAll = () => {
    paint("nowPlaying");
    paint("rating");
    paint("leaderboard");
  };

  const ensureLoop = () => {
    if (frame.current) return;
    lastTs.current = 0;
    const tick = (ts: number) => {
      const previous = lastTs.current || ts;
      const dt = Math.min(0.032, Math.max(0.001, (ts - previous) / 1000));
      lastTs.current = ts;
      let moving = Boolean(dragRef.current);
      for (const id of ["nowPlaying", "rating", "leaderboard"] as OverlayModuleId[]) {
        const item = motion.current[id];
        const dragging = dragRef.current?.id === id;
        const stiffness = dragging ? FOLLOW_STIFFNESS : SETTLE_STIFFNESS;
        const damping = dragging ? FOLLOW_DAMPING : SETTLE_DAMPING;
        const xSettled = stepSpring(item.x, item.targetX, dt, stiffness, damping);
        const ySettled = stepSpring(item.y, item.targetY, dt, stiffness, damping);
        const liftSettled = stepSpring(item.lift, dragging ? 1.02 : 1, dt, LIFT_STIFFNESS, LIFT_DAMPING);
        if (!xSettled || !ySettled || !liftSettled) moving = true;
        paint(id);
      }
      if (moving) {
        frame.current = window.requestAnimationFrame(tick);
      } else {
        frame.current = 0;
        lastTs.current = 0;
      }
    };
    frame.current = window.requestAnimationFrame(tick);
  };

  const resolvedPlacement = (id: OverlayModuleId): { x: number; y: number; dockSide: DockSide | null; collapsed: boolean } => {
    const box = layout[id];
    const savedPlacement = placements[id];
    if (!savedPlacement) {
      return {
        x: box.x,
        y: box.y,
        dockSide: defaultDock(options.position),
        collapsed: false,
      };
    }
    const savedPixels = pctToPixels(savedPlacement, viewport.width, viewport.height);
    const point = clampModulePoint(savedPixels, box, viewport.width, viewport.height, options.scale);
    const visualWidth = box.width * options.scale * (scalesRef.current[id] ?? 1);
    const x = savedPlacement.dockSide ? dockedX(savedPlacement.dockSide, visualWidth, viewport.width) : point.x;
    return { x, y: point.y, dockSide: savedPlacement.dockSide, collapsed: savedPlacement.collapsed };
  };

  const syncFromPlacements = (next: OverlayModulePositions, animate: boolean) => {
    placementsRef.current = next;
    setPlacements(next);
    for (const id of ["nowPlaying", "rating", "leaderboard"] as OverlayModuleId[]) {
      const box = layoutRef.current?.[id];
      if (!box) continue;
      const savedPlacement = next[id];
      const dockSide = savedPlacement ? savedPlacement.dockSide : defaultDock(options.position);
      const raw = savedPlacement
        ? pctToPixels(savedPlacement, viewportRef.current.width, viewportRef.current.height)
        : { x: box.x, y: box.y };
      const point = clampModulePoint(raw, box, viewportRef.current.width, viewportRef.current.height, scaleRef.current);
      const visualWidth = box.width * scaleRef.current * (scalesRef.current[id] ?? 1);
      const x = savedPlacement?.dockSide ? dockedX(savedPlacement.dockSide, visualWidth, viewportRef.current.width) : (savedPlacement ? point.x : box.x);
      const y = savedPlacement ? point.y : box.y;
      const item = motion.current[id];
      item.dockSide = dockSide;
      item.collapsed = savedPlacement?.collapsed === true;
      item.targetX = x;
      item.targetY = y;
      if (!animate || !item.seeded) {
        item.x.value = x;
        item.y.value = y;
        item.x.velocity = 0;
        item.y.velocity = 0;
        item.seeded = true;
        paint(id);
      }
    }
    if (animate) ensureLoop();
  };

  useEffect(() => {
    const update = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    if (dragRef.current) return;
    syncFromPlacements(placementsRef.current, false);
  }, [viewport.width, viewport.height, options.position, options.coverVisible, options.scale, layout.nowPlaying.x, layout.rating.y]);

  useEffect(() => {
    if (!options.saved || dragRef.current) return;
    const next = normalizeModulePositions(options.saved);
    if (modulePositionsEqual(placementsRef.current, next)) return;
    syncFromPlacements(next, true);
  }, [savedKey]);

  useLayoutEffect(() => {
    paintAll();
  });

  const observedWidget = useRef<HTMLElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const paintRef = useRef(paintAll);
  paintRef.current = paintAll;
  useLayoutEffect(() => {
    const widget = anchors.current.nowPlaying?.querySelector<HTMLElement>(":scope > .sr-mini-widget") ?? null;
    if (widget === observedWidget.current) return;
    observer.current?.disconnect();
    observedWidget.current = widget;
    if (widget && typeof ResizeObserver !== "undefined") {
      observer.current = new ResizeObserver(() => paintRef.current());
      observer.current.observe(widget);
    }
  });
  useEffect(() => () => {
    observer.current?.disconnect();
    observedWidget.current = null;
  }, []);

  useEffect(() => () => {
    dragRef.current?.stop();
    if (frame.current) window.cancelAnimationFrame(frame.current);
  }, []);

  const persist = (next: OverlayModulePositions) => {
    placementsRef.current = next;
    setPlacements(next);
    if (!persistPositionsRef.current) return;
    void saveSettings({ overlay: { modulePositions: next } }).catch(() => undefined);
  };

  const commitMotion = (
    id: OverlayModuleId,
    patch: { x?: number; y?: number; dockSide?: DockSide | null; collapsed?: boolean },
  ) => {
    const item = motion.current[id];
    const current = placementsRef.current[id];
    const pct = pixelsToPct(
      patch.x ?? item.targetX,
      patch.y ?? item.targetY,
      viewportRef.current.width,
      viewportRef.current.height,
    );
    const nextPlacement: ModulePlacement = {
      xPct: pct.xPct,
      yPct: pct.yPct,
      dockSide: patch.dockSide === undefined ? item.dockSide : patch.dockSide,
      collapsed: patch.collapsed ?? item.collapsed,
    };
    item.dockSide = nextPlacement.dockSide;
    item.collapsed = nextPlacement.collapsed;
    const next = { ...placementsRef.current, [id]: nextPlacement };
    if (current && modulePositionsEqual({ ...EMPTY_MODULE_POSITIONS, [id]: current }, { ...EMPTY_MODULE_POSITIONS, [id]: nextPlacement })) {
      onActivateRef.current?.(id);
      return;
    }
    persist(next);
    if (!nextPlacement.collapsed) onActivateRef.current?.(id);
  };

  const expand = (id: OverlayModuleId) => {
    const item = motion.current[id];
    if (!item.collapsed && placementsRef.current[id]?.collapsed !== true) {
      onActivateRef.current?.(id);
      return;
    }
    item.collapsed = false;
    commitMotion(id, { collapsed: false });
  };

  const onPointerDown = (id: OverlayModuleId, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (!target?.closest(".hud, .now-disc")) return;
    dragRef.current?.stop();
    const item = motion.current[id];
    const visible = visibleRef.current[id];
    if (visible) {
      item.x.value = visible.x;
      item.y.value = visible.y;
      item.targetX = visible.x;
      item.targetY = visible.y;
    }
    const session: DragSession = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: item.x.value,
      originY: item.y.value,
      moved: false,
      lastX: event.clientX,
      lastY: event.clientY,
      lastT: performance.now(),
      velocityX: 0,
      velocityY: 0,
      stop: () => undefined,
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== session.pointerId) return;
      const dx = moveEvent.clientX - session.startX;
      const dy = moveEvent.clientY - session.startY;
      if (!session.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      session.moved = true;
      setDraggingId(id);
      const now = performance.now();
      const dt = Math.max(0.008, (now - session.lastT) / 1000);
      const instantX = clampVelocity((moveEvent.clientX - session.lastX) / dt);
      const instantY = clampVelocity((moveEvent.clientY - session.lastY) / dt);
      session.velocityX = session.velocityX * 0.65 + instantX * 0.35;
      session.velocityY = session.velocityY * 0.65 + instantY * 0.35;
      session.lastX = moveEvent.clientX;
      session.lastY = moveEvent.clientY;
      session.lastT = now;

      const box = layoutRef.current?.[id];
      if (!box) return;
      const scale = scaleRef.current * (scalesRef.current[id] ?? 1);
      const visualWidth = box.width * scale;
      const nextPoint = clampModulePoint(
        { x: session.originX + dx, y: session.originY + dy },
        box,
        viewportRef.current.width,
        viewportRef.current.height,
        scale,
      );
      if (item.dockSide) {
        const away = item.dockSide === "left"
          ? nextPoint.x > UNDOCK_PX
          : nextPoint.x < dockedX("right", visualWidth, viewportRef.current.width) - UNDOCK_PX;
        if (away) {
          item.dockSide = null;
          item.collapsed = false;
          setPlacements((current) => {
            const next = {
              ...current,
              [id]: {
                ...pixelsToPct(item.x.value, item.y.value, viewportRef.current.width, viewportRef.current.height),
                dockSide: null,
                collapsed: false,
              },
            };
            placementsRef.current = next;
            return next;
          });
        }
      }
      item.targetX = nextPoint.x;
      item.targetY = nextPoint.y;
      ensureLoop();
    };

    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== session.pointerId) return;
      session.stop();
      if (dragRef.current === session) dragRef.current = null;
      setDraggingId(null);
      const box = layoutRef.current?.[id];
      if (!session.moved) {
        expand(id);
        ensureLoop();
        return;
      }
      if (!box) return;
      const scale = scaleRef.current * (scalesRef.current[id] ?? 1);
      const visualWidth = box.width * scale;
      item.x.velocity = session.velocityX;
      item.y.velocity = session.velocityY;
      const dock = dockSideForRelease({
        x: item.x.value,
        width: visualWidth,
        velocityX: session.velocityX,
        viewportWidth: viewportRef.current.width,
      });
      if (dock) {
        item.dockSide = dock;
        item.collapsed = true;
        item.targetX = dockedX(dock, visualWidth, viewportRef.current.width);
        item.targetY = clampModulePoint(
          { x: item.targetX, y: item.y.value },
          box,
          viewportRef.current.width,
          viewportRef.current.height,
          scale,
        ).y;
      } else {
        item.dockSide = null;
        item.collapsed = false;
        const projected = clampModulePoint(
          {
            x: item.x.value + session.velocityX * RELEASE_PROJECTION_SEC,
            y: item.y.value + session.velocityY * RELEASE_PROJECTION_SEC,
          },
          box,
          viewportRef.current.width,
          viewportRef.current.height,
          scale,
        );
        item.targetX = projected.x;
        item.targetY = projected.y;
      }
      commitMotion(id, {
        x: item.targetX,
        y: item.targetY,
        dockSide: item.dockSide,
        collapsed: item.collapsed,
      });
      ensureLoop();
    };

    session.stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    dragRef.current = session;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    event.preventDefault();
  };

  return {
    layout,
    draggingId,
    placementFor: resolvedPlacement,
    expand,
    setAnchor: (id: OverlayModuleId, node: HTMLElement | null) => {
      anchors.current[id] = node;
      if (node) {
        const item = motion.current[id];
        if (!item.seeded) {
          const placement = resolvedPlacement(id);
          item.x.value = placement.x;
          item.y.value = placement.y;
          item.targetX = placement.x;
          item.targetY = placement.y;
          item.dockSide = placement.dockSide;
          item.collapsed = placement.collapsed;
          item.seeded = true;
        }
        paint(id);
      }
    },
    bind: (id: OverlayModuleId) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => onPointerDown(id, event),
    }),
    dockFor: (id: OverlayModuleId): "left" | "right" | "free" => resolvedPlacement(id).dockSide ?? "free",
    collapsedFor: (id: OverlayModuleId) => resolvedPlacement(id).collapsed,
  };
}

function freshMotion(): ModuleMotion {
  return {
    x: createSpring(0),
    y: createSpring(0),
    lift: createSpring(1),
    targetX: 0,
    targetY: 0,
    dockSide: null,
    collapsed: false,
    seeded: false,
  };
}

export { EMPTY_MODULE_POSITIONS };
