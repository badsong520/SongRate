import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { DockHandle, EdgeMorph } from "./EdgeMorph";
import { createSpring, stepSpring } from "./spring";

const DISC = 56;
const EXPAND_STIFFNESS = 148;
const EXPAND_DAMPING = 18.6;
const COLLAPSE_STIFFNESS = 176;
const COLLAPSE_DAMPING = 20.2;

export function NowPlayingMorph({
  mode,
  expanded,
  dock = "left",
  signature,
  disc,
  children,
}: {
  mode: "disc" | "bar";
  expanded: boolean;
  dock?: "left" | "right" | "free";
  signature: string;
  disc: ReactNode;
  children: ReactNode;
}) {
  if (mode === "bar") {
    return (
      <EdgeMorph
        expanded={expanded}
        dock={dock}
        collapsedWidth={28}
        cardRadius={28}
        fitHeight
        className="now-bar-stage"
        shellClassName="now-bar"
        handle={<DockHandle />}
      >
        <div className="now-bar-copy">{children}</div>
      </EdgeMorph>
    );
  }

  return (
    <DiscMorph expanded={expanded} dock={dock} signature={signature} disc={disc}>
      {children}
    </DiscMorph>
  );
}

function DiscMorph({
  expanded,
  dock,
  signature,
  disc,
  children,
}: {
  expanded: boolean;
  dock: "left" | "right" | "free";
  signature: string;
  disc: ReactNode;
  children: ReactNode;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const widthSpring = useRef(createSpring(DISC));
  const heightSpring = useRef(createSpring(DISC));
  const targetWidth = useRef(DISC);
  const targetHeight = useRef(DISC);
  const stageHeight = useRef(DISC);
  const frame = useRef(0);
  const lastTs = useRef(0);
  const primed = useRef(false);
  const [copyIn, setCopyIn] = useState(expanded);
  const [collapsed, setCollapsed] = useState(!expanded);
  const held = useRef(children);
  if (expanded) held.current = children;

  const measure = () => {
    const copy = copyRef.current;
    const stage = stageRef.current;
    if (!copy || !stage) return { width: DISC, height: DISC };
    const previous = copy.style.width;
    copy.style.width = "max-content";
    const copyWidth = Math.ceil(copy.getBoundingClientRect().width);
    const copyHeight = Math.ceil(copy.getBoundingClientRect().height);
    copy.style.width = previous;
    const limit = stage.parentElement?.clientWidth || Math.max(copyWidth + DISC + 48, 248);
    const width = Math.max(DISC, Math.min(limit, Math.max(copyWidth + DISC + 48, 248)));
    const height = Math.max(DISC, copyHeight + 34);
    return { width, height };
  };

  const apply = () => {
    const shell = shellRef.current;
    const stage = stageRef.current;
    if (!shell || !stage) return;
    const width = Math.max(DISC, widthSpring.current.value);
    const height = Math.max(DISC, heightSpring.current.value);
    const open = Math.min(1, Math.max(0, (width - DISC) / Math.max(1, targetWidth.current - DISC || 1)));
    shell.style.width = `${width}px`;
    shell.style.height = `${height}px`;
    shell.style.top = `${Math.max(0, (stageHeight.current - height) / 2)}px`;
    const pill = Math.min(width, height) / 2;
    shell.style.borderRadius = `${pill + (999 - pill) * open}px`;
    shell.style.opacity = `${open}`;
    stage.style.height = `${stageHeight.current}px`;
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
    const collapsing = targetWidth.current < widthSpring.current.value - 0.4;
    const stiffness = collapsing ? COLLAPSE_STIFFNESS : EXPAND_STIFFNESS;
    const damping = collapsing ? COLLAPSE_DAMPING : EXPAND_DAMPING;
    const widthSettled = stepSpring(widthSpring.current, targetWidth.current, dt, stiffness, damping);
    const heightSettled = stepSpring(heightSpring.current, targetHeight.current, dt, stiffness, damping);
    apply();
    if (!collapsing && widthSpring.current.value > DISC + (targetWidth.current - DISC) * 0.28) {
      setCopyIn(true);
    }
    if (widthSettled && heightSettled) {
      widthSpring.current.value = targetWidth.current;
      heightSpring.current.value = targetHeight.current;
      widthSpring.current.velocity = 0;
      heightSpring.current.velocity = 0;
      apply();
      setCollapsed(targetWidth.current <= DISC + 0.5);
      setCopyIn(targetWidth.current > DISC + 0.5);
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

  const aimExpanded = () => {
    const size = measure();
    stageHeight.current = size.height;
    targetWidth.current = size.width;
    targetHeight.current = size.height;
  };

  useLayoutEffect(() => {
    if (!expanded) return;
    const size = measure();
    stageHeight.current = Math.max(stageHeight.current, size.height);
    if (!primed.current) {
      primed.current = true;
      widthSpring.current.value = size.width;
      heightSpring.current.value = size.height;
      targetWidth.current = size.width;
      targetHeight.current = size.height;
      apply();
      setCopyIn(true);
      setCollapsed(false);
      return;
    }
    if (Math.abs(targetWidth.current - size.width) > 0.5 || Math.abs(targetHeight.current - size.height) > 0.5) {
      targetWidth.current = size.width;
      targetHeight.current = size.height;
      startLoop();
    }
  });

  useEffect(() => {
    if (expanded) {
      aimExpanded();
      setCollapsed(false);
      if (!primed.current) {
        primed.current = true;
        widthSpring.current.value = targetWidth.current;
        heightSpring.current.value = targetHeight.current;
        apply();
        setCopyIn(true);
        return;
      }
      setCopyIn(false);
      startLoop();
      const timer = window.setTimeout(() => setCopyIn(true), 160);
      return () => window.clearTimeout(timer);
    }

    setCopyIn(false);
    const timer = window.setTimeout(() => {
      targetWidth.current = DISC;
      targetHeight.current = DISC;
      startLoop();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [expanded, signature]);

  useEffect(() => () => stopLoop(), []);

  return (
    <div
      ref={stageRef}
      className={`now-disc-stage ${copyIn ? "copy-in" : "copy-out"} ${collapsed ? "is-collapsed" : ""} ${dock === "right" ? "dock-right" : dock === "free" ? "dock-free" : "dock-left"}`}
    >
      <div ref={shellRef} className="now-disc-shell hud">
        <div ref={copyRef} className="now-disc-copy">
          {expanded ? children : held.current}
        </div>
      </div>
      <div className="now-disc">{disc}</div>
    </div>
  );
}
