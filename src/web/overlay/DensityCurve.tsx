import { useEffect, useRef } from "react";
import type { ScoreBucket } from "../../shared/types";
import { createSpring, stepSpring } from "./spring";

const SAMPLES = 56;
const WIDTH = 248;
const HEIGHT = 58;
const PAD_X = 8;
const BASE_Y = 44;
const TOP_Y = 8;
const BANDWIDTH = 0.86;
const MASS = 1;
const STIFFNESS = 110;
const DAMPING = 21;

function scoreToX(score: number): number {
  return PAD_X + ((score - 1) / 9) * (WIDTH - PAD_X * 2);
}

function sampleScores(): number[] {
  return Array.from({ length: SAMPLES }, (_, index) => 1 + (index / (SAMPLES - 1)) * 9);
}

function densityAt(distribution: ScoreBucket[], x: number): number {
  let weighted = 0;
  let total = 0;
  for (const bucket of distribution) {
    total += bucket.count;
    if (bucket.count <= 0) continue;
    const z = (x - bucket.score) / BANDWIDTH;
    weighted += bucket.count * Math.exp(-0.5 * z * z);
  }
  if (total <= 0) return 0.08;
  return weighted / total;
}

function weightedMean(distribution: ScoreBucket[]): number {
  let sum = 0;
  let total = 0;
  for (const bucket of distribution) {
    sum += bucket.score * bucket.count;
    total += bucket.count;
  }
  return total > 0 ? sum / total : 5.5;
}

function peakScore(distribution: ScoreBucket[]): number {
  let best = 5.5;
  let count = -1;
  for (const bucket of distribution) {
    if (bucket.count > count) {
      count = bucket.count;
      best = bucket.score;
    }
  }
  return count > 0 ? best : 5.5;
}

function curveY(density: number, maxDensity: number): number {
  const norm = Math.max(0, Math.min(1, density / Math.max(0.12, maxDensity)));
  return BASE_Y - norm * (BASE_Y - TOP_Y);
}

export function DensityCurve({ distribution }: { distribution: ScoreBucket[] }) {
  const pathRef = useRef<SVGPathElement>(null);
  const fillRef = useRef<SVGPathElement>(null);
  const beadRef = useRef<SVGCircleElement>(null);
  const glowRef = useRef<SVGCircleElement>(null);
  const scores = useRef(sampleScores());
  const heights = useRef(scores.current.map(() => createSpring(BASE_Y)));
  const beadX = useRef(createSpring(scoreToX(5.5)));
  const beadY = useRef(createSpring(BASE_Y - 4));
  const targetHeights = useRef(scores.current.map(() => BASE_Y));
  const targetBead = useRef({ x: scoreToX(5.5), y: BASE_Y - 4 });

  useEffect(() => {
    const densities = scores.current.map((score) => densityAt(distribution, score));
    const maxDensity = Math.max(...densities, 0.12);
    targetHeights.current = densities.map((density) => curveY(density, maxDensity));
    const mean = weightedMean(distribution);
    const peak = peakScore(distribution);
    const focus = distribution.some((bucket) => bucket.count > 0) ? mean * 0.72 + peak * 0.28 : 5.5;
    const clamped = Math.min(10, Math.max(1, focus));
    const index = Math.min(SAMPLES - 1, Math.max(0, Math.round(((clamped - 1) / 9) * (SAMPLES - 1))));
    targetBead.current = {
      x: scoreToX(clamped),
      y: targetHeights.current[index] ?? BASE_Y,
    };
  }, [distribution]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000));
      last = now;
      for (let i = 0; i < heights.current.length; i += 1) {
        stepSpring(heights.current[i]!, targetHeights.current[i] ?? BASE_Y, dt, STIFFNESS, DAMPING, MASS);
      }
      stepSpring(beadX.current, targetBead.current.x, dt, STIFFNESS, DAMPING, MASS);
      const beadIndex = Math.min(
        SAMPLES - 1,
        Math.max(0, Math.round(((beadX.current.value - PAD_X) / (WIDTH - PAD_X * 2)) * (SAMPLES - 1))),
      );
      const liveY = heights.current[beadIndex]?.value ?? targetBead.current.y;
      stepSpring(beadY.current, liveY, dt, STIFFNESS, DAMPING, MASS);

      const points = scores.current.map((score, index) => {
        const x = scoreToX(score);
        const y = heights.current[index]?.value ?? BASE_Y;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      });
      const line = `M ${points.join(" L ")}`;
      const fill = `${line} L ${scoreToX(10).toFixed(2)},${BASE_Y} L ${scoreToX(1).toFixed(2)},${BASE_Y} Z`;
      if (pathRef.current) pathRef.current.setAttribute("d", line);
      if (fillRef.current) fillRef.current.setAttribute("d", fill);
      const cx = beadX.current.value.toFixed(2);
      const cy = beadY.current.value.toFixed(2);
      if (beadRef.current) {
        beadRef.current.setAttribute("cx", cx);
        beadRef.current.setAttribute("cy", cy);
      }
      if (glowRef.current) {
        glowRef.current.setAttribute("cx", cx);
        glowRef.current.setAttribute("cy", cy);
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="density-curve stagger">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" height={HEIGHT} aria-hidden="true">
        <defs>
          <linearGradient id="density-mist" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(186,236,228,0.34)" />
            <stop offset="100%" stopColor="rgba(186,236,228,0)" />
          </linearGradient>
          <filter id="density-bead-glow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <path ref={fillRef} className="density-fill" d="" />
        <path ref={pathRef} className="density-stroke" d="" />
        <circle ref={glowRef} className="density-bead-glow" r="5.4" />
        <circle ref={beadRef} className="density-bead" r="2.9" />
      </svg>
      <div className="density-marks">
        <span>1</span>
        <span>5</span>
        <span>10</span>
      </div>
    </div>
  );
}
