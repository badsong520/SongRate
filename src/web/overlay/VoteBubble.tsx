import { useEffect, useRef } from "react";
import { createSpring, stepSpring } from "./spring";

const LIFE_MS = 3400;
const FADE_START = 2.35;

export function VoteBubble({
  score,
  slot,
  phase,
  size,
  persist = false,
  onDone,
}: {
  score: number;
  slot: number;
  phase: number;
  size: number;
  persist?: boolean;
  onDone: () => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const born = Date.now();
    let last = born;
    let frame = 0;
    let y = 12;
    let vy = -42;
    const scale = createSpring(0.35);
    let finished = false;

    const tick = () => {
      const now = Date.now();
      const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000));
      last = now;
      const t = (now - born) / 1000;

      stepSpring(scale, 1, dt, 168, 11.4);
      const wobble = Math.sin(t * 8.4) * 0.02 * Math.exp(-t * 1.8);
      const targetVy = -13 - 18 * Math.exp(-t * 1.15);
      vy += (targetVy - vy) * (1 - Math.exp(-dt * 2.6));
      y += vy * dt;
      const x = Math.sin(t * 1.38 + phase) * 8.5 * Math.min(1, t / 0.42);

      let opacity = 1;
      if (t < 0.18) opacity = t / 0.18;
      const fade = persist ? 0 : t > FADE_START ? Math.min(1, (t - FADE_START) / 0.95) : 0;
      if (fade > 0) opacity = Math.max(0, 1 - fade);
      const expand = 1 + fade * 0.08;
      const sx = scale.value * (1 + wobble) * expand;
      const sy = scale.value * (1 - wobble) * expand;

      el.style.opacity = String(opacity);
      el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

      if (!persist && now - born >= LIFE_MS) {
        if (!finished) {
          finished = true;
          done.current();
        }
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [phase, persist]);

  return (
    <span
      ref={ref}
      className="vote-chip"
      style={{
        ["--slot" as string]: String(slot),
        ["--size" as string]: `${size}px`,
        opacity: 0,
      }}
    >
      <span className="vote-chip-core">+{score}</span>
    </span>
  );
}
