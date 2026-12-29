import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createSpring, stepSpring } from "./spring";

const EXPAND_STIFFNESS = 172;
const EXPAND_DAMPING = 18.2;
const COLLAPSE_STIFFNESS = 158;
const COLLAPSE_DAMPING = 20.4;

type MorphMode = "handle" | "expanding" | "card" | "collapsing";

export function DockHandle() {
  return (
    <div className="morph-handle" aria-hidden="true">
      <span className="handle-accent" />
      <span className="handle-dot" />
    </div>
  );
}

export function EdgeMorph({
  expanded,
  dock = "left",
  collapsedWidth = 28,
  cardRadius = 24,
  fixedHeight,
  fitHeight = false,
  className = "",
  shellClassName = "",
  handle,
  overlay,
  children,
}: {
  expanded: boolean;
  dock?: "left" | "right" | "free";
  collapsedWidth?: number;
  cardRadius?: number;
  fixedHeight?: number;
  fitHeight?: boolean;
  className?: string;
  shellClassName?: string;
  handle: ReactNode;
  /** Decorative layer rendered inside the shell, separate from the content body. */
  overlay?: ReactNode;
  children: ReactNode;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const widthSpring = useRef(createSpring(collapsedWidth));
  const targetWidth = useRef(collapsedWidth);
  const lockedHeight = useRef(fixedHeight ?? 72);
  const modeRef = useRef<MorphMode>(expanded ? "card" : "handle");
  const contentTimer = useRef<number | null>(null);
  const collapseTimer = useRef<number | null>(null);
  const frame = useRef(0);
  const lastTs = useRef(0);
  const [mode, setMode] = useState<MorphMode>(expanded ? "card" : "handle");
  const [contentIn, setContentIn] = useState(expanded);
  const [handleReveal, setHandleReveal] = useState(!expanded);
  const prevExpanded = useRef(expanded);

  const cardWidth = () => {
    const stage = stageRef.current;
    if (!stage) return collapsedWidth;
    return Math.max(collapsedWidth, stage.clientWidth - 12);
  };

  const measureHeight = () => {
    if (fixedHeight) {
      lockedHeight.current = fixedHeight;
      return fixedHeight;
    }
    const body = bodyRef.current;
    if (!fitHeight || !body) return lockedHeight.current;
    body.style.width = `${cardWidth()}px`;
    lockedHeight.current = Math.max(56, Math.ceil(body.scrollHeight));
    return lockedHeight.current;
  };

  const applyShell = () => {
    const shell = shellRef.current;
    const body = bodyRef.current;
    if (!shell || !body) return;
    const width = widthSpring.current.value;
    const open = Math.min(1, Math.max(0, (width - collapsedWidth) / Math.max(1, cardWidth() - collapsedWidth)));
    const handleRadius = collapsedWidth / 2;
    const radius = handleRadius + (cardRadius - handleRadius) * open;
    shell.style.width = `${width}px`;
    shell.style.height = `${lockedHeight.current}px`;
    // Free cards interpolate the corner radius continuously (no snap at 0.88).
    shell.style.borderRadius = dock === "free"
      ? `${radius}px`
      : dock === "right"
        ? `${radius}px 0 0 ${radius}px`
        : `0 ${radius}px ${radius}px 0`;
    body.style.width = `${cardWidth()}px`;
  };

  const stopLoop = () => {
    if (frame.current) window.cancelAnimationFrame(frame.current);
    frame.current = 0;
    lastTs.current = 0;
  };

  const tick = (ts: number) => {
    const previous = lastTs.current || ts;
    const dt = Math.min(0.032, Math.max(0.001, (ts - previous) / 1000));
    lastTs.current = ts;
    const collapsing = modeRef.current === "collapsing" || modeRef.current === "handle";
    const settled = stepSpring(
      widthSpring.current,
      targetWidth.current,
      dt,
      collapsing ? COLLAPSE_STIFFNESS : EXPAND_STIFFNESS,
      collapsing ? COLLAPSE_DAMPING : EXPAND_DAMPING,
    );
    applyShell();

    const progress = (widthSpring.current.value - collapsedWidth) / Math.max(1, cardWidth() - collapsedWidth);
    if (modeRef.current === "expanding" && progress >= 0.35) {
      setContentIn(true);
      setHandleReveal(false);
    }
    if (modeRef.current === "collapsing" && progress <= 0.45) {
      setHandleReveal(true);
    }

    if (settled) {
      widthSpring.current.value = targetWidth.current;
      widthSpring.current.velocity = 0;
      applyShell();
      if (modeRef.current === "expanding") {
        modeRef.current = "card";
        setMode("card");
        setContentIn(true);
        setHandleReveal(false);
      } else if (modeRef.current === "collapsing") {
        modeRef.current = "handle";
        setMode("handle");
        setContentIn(false);
        setHandleReveal(true);
      }
      stopLoop();
      return;
    }
    frame.current = window.requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (frame.current) return;
    lastTs.current = 0;
    frame.current = window.requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    measureHeight();
    if (modeRef.current === "card") {
      widthSpring.current.value = cardWidth();
      targetWidth.current = cardWidth();
    }
    applyShell();
  });

  useEffect(() => {
    const clearTimers = () => {
      if (contentTimer.current) window.clearTimeout(contentTimer.current);
      if (collapseTimer.current) window.clearTimeout(collapseTimer.current);
      contentTimer.current = null;
      collapseTimer.current = null;
    };

    measureHeight();
    const expandedChanged = prevExpanded.current !== expanded;
    prevExpanded.current = expanded;

    // Ordinary re-renders / dock changes while the open state is unchanged must not
    // restart the expand animation or hide the inner content.
    if (!expandedChanged) {
      if (expanded) {
        targetWidth.current = cardWidth();
        if (modeRef.current === "card") {
          widthSpring.current.value = targetWidth.current;
          applyShell();
        } else if (modeRef.current === "expanding") {
          startLoop();
        }
      } else {
        targetWidth.current = collapsedWidth;
        if (modeRef.current === "handle") {
          applyShell();
        } else if (modeRef.current === "collapsing" && collapseTimer.current === null && frame.current === 0) {
          // The previous collapse delay was cleared by this effect's cleanup; reschedule it.
          collapseTimer.current = window.setTimeout(() => {
            targetWidth.current = collapsedWidth;
            startLoop();
          }, 140);
        }
      }
      return clearTimers;
    }

    if (expanded) {
      clearTimers();
      targetWidth.current = cardWidth();
      if (modeRef.current === "card" && Math.abs(widthSpring.current.value - targetWidth.current) < 0.5) {
        widthSpring.current.value = targetWidth.current;
        applyShell();
        setMode("card");
        setContentIn(true);
        setHandleReveal(false);
        return clearTimers;
      }
      modeRef.current = "expanding";
      setMode("expanding");
      setHandleReveal(true);
      setContentIn(false);
      contentTimer.current = window.setTimeout(() => setContentIn(true), 200);
      startLoop();
      return clearTimers;
    }

    clearTimers();
    setContentIn(false);
    if (modeRef.current === "handle") {
      targetWidth.current = collapsedWidth;
      setMode("handle");
      setHandleReveal(true);
      applyShell();
      return clearTimers;
    }
    modeRef.current = "collapsing";
    setMode("collapsing");
    setHandleReveal(false);
    collapseTimer.current = window.setTimeout(() => {
      targetWidth.current = collapsedWidth;
      startLoop();
    }, 140);
    return clearTimers;
  }, [expanded, dock, collapsedWidth]);

  useEffect(() => () => stopLoop(), []);

  return (
    <div
      ref={stageRef}
      className={`edge-stage morph mode-${mode} ${contentIn ? "content-in" : "content-out"} ${handleReveal ? "handle-reveal" : ""} ${dock === "right" ? "dock-right" : dock === "free" ? "dock-free" : "dock-left"} ${className}`}
    >
      <div ref={shellRef} className={`morph-shell hud ${shellClassName}`}>
        {handle}
        <div ref={bodyRef} className="morph-body">
          {children}
        </div>
        {overlay}
      </div>
    </div>
  );
}
