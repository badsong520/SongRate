import { useEffect, useRef } from "react";
import type { RatingIndicator, RatingStyle } from "../../shared/ratingStyle";
import { ratingLuminance } from "../../shared/ratingStyle";
import { createSpring, type SpringState } from "./spring";

/** Calm, critically damped glide (ζ = 12 / (2·√36) = 1). */
export const LINE_SPRING = { mass: 1, stiffness: 36, damping: 12 } as const;
const FADE_IN_MS = 450;

function integrate(spring: SpringState, target: number, dt: number): void {
  const { mass, stiffness, damping } = LINE_SPRING;
  const steps = Math.max(1, Math.ceil(dt / 0.004));
  const slice = dt / steps;
  for (let i = 0; i < steps; i += 1) {
    const accel = (-stiffness * (spring.value - target) - damping * spring.velocity) / mass;
    spring.velocity += accel * slice;
    spring.value += spring.velocity * slice;
  }
}

function easeOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - (1 - c) ** 3;
}

export function accentRgbTriplet(hex: string | undefined): string {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!match) return "182, 238, 224";
  const n = parseInt(match[1]!, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export function LineRating({
  variant,
  indicator,
  showMeta,
  average,
  votes,
  sessionKey,
  votesLabel,
  accent,
  standalone = false,
  dockRight = false,
}: {
  standalone?: boolean;
  dockRight?: boolean;
  variant: Exclude<RatingStyle, "card">;
  indicator: RatingIndicator;
  showMeta: boolean;
  average: number | null;
  votes: number;
  sessionKey: string;
  votesLabel: string;
  accent?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scoreRef = useRef<HTMLSpanElement>(null);
  const votesRef = useRef<HTMLSpanElement>(null);
  const spring = useRef<SpringState>(createSpring(0));
  const target = useRef(0);
  const hasVotes = useRef(false);
  const fadeStart = useRef<number | null>(null);
  const session = useRef(sessionKey);
  const wake = useRef<() => void>(() => undefined);

  const voted = votes > 0 && average !== null && Number.isFinite(average);

  useEffect(() => {
    if (session.current !== sessionKey) {
      session.current = sessionKey;
      spring.current = createSpring(0);
      hasVotes.current = false;
      fadeStart.current = null;
    }
    if (voted) {
      // Only the target moves; the current velocity is kept so 10 → 9 → 7 glides continuously.
      target.current = Math.min(1, Math.max(0, (average as number) / 10));
      if (!hasVotes.current) {
        hasVotes.current = true;
        spring.current.value = 0;
        spring.current.velocity = 0;
        fadeStart.current = performance.now();
      }
    } else {
      hasVotes.current = false;
      fadeStart.current = null;
      target.current = 0;
    }
    if (votesRef.current) votesRef.current.textContent = `${votes} ${votesLabel}`;
    wake.current();
  }, [voted, average, votes, sessionKey, votesLabel]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let running = false;

    const paint = (now: number) => {
      const root = rootRef.current;
      if (!root) return;
      const s = spring.current;
      const score = s.value * 10;
      const lum = ratingLuminance(score);
      root.style.setProperty("--progress", s.value.toFixed(5));
      root.style.setProperty("--lum", lum.toFixed(5));
      const boost = Math.min(Math.abs(s.velocity) * 3, 4);
      root.style.setProperty("--vel-boost", `${boost.toFixed(2)}px`);
      let opacity = 0;
      if (hasVotes.current) {
        const t = fadeStart.current === null ? 1 : (now - fadeStart.current) / FADE_IN_MS;
        opacity = easeOut(t);
      }
      root.style.setProperty("--sr-enter", opacity.toFixed(3));
      if (scoreRef.current) scoreRef.current.textContent = hasVotes.current ? score.toFixed(1) : "–";
    };

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const s = spring.current;
      integrate(s, target.current, dt);
      const settled =
        Math.abs(s.value - target.current) < 0.0004 && Math.abs(s.velocity) < 0.002;
      if (settled) {
        s.value = target.current;
        s.velocity = 0;
      }
      paint(now);
      const fading = fadeStart.current !== null && now - fadeStart.current < FADE_IN_MS + 40;
      if (settled && !fading) {
        running = false;
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };

    wake.current = () => {
      if (running) return;
      running = true;
      last = performance.now();
      frame = window.requestAnimationFrame(tick);
    };
    paint(performance.now());
    wake.current();
    return () => {
      window.cancelAnimationFrame(frame);
      wake.current = () => undefined;
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className={`sr-line sr-${variant} ${showMeta ? "has-meta" : "no-meta"} indicator-${indicator}${standalone ? " sr-standalone" : ""}${standalone && dockRight ? " is-dock-right" : ""}`}
      style={{
        ["--progress" as string]: "0",
        ["--lum" as string]: "0",
        ["--vel-boost" as string]: "0px",
        ["--sr-accent-rgb" as string]: accentRgbTriplet(accent),
        ["--sr-enter" as string]: "0",
      }}
      data-rating-style={variant}
      data-indicator={indicator}
    >
      <div className="sr-line-track">
        <div className="sr-track-bg" />
        <div className="sr-track-fill" />
        {indicator === "rocket" ? (
          <span className="sr-indicator-rocket" aria-hidden="true">
            <span className="sr-indicator-rocket-glyph">🚀</span>
          </span>
        ) : (
          <span className="sr-indicator-dot" aria-hidden="true" />
        )}
      </div>
      {showMeta && (
        <div className="sr-readout">
          <span className="sr-readout-score" ref={scoreRef}>–</span>
          <span className="sr-readout-votes" ref={votesRef}>{votes} {votesLabel}</span>
        </div>
      )}
    </div>
  );
}
