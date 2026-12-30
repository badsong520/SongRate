import { useEffect, useRef, useState } from "react";
import {
  computePlaybackPositionMs,
  computePlaybackProgress,
  createMorphRailState,
  DEFAULT_IDLE_RETURN_MS,
  stepMorphRail,
  type MorphRailState,
  type RailMode,
} from "../../shared/morphState";
import { ratingLuminance, type RatingIndicator } from "../../shared/ratingStyle";
import type { PlaybackSnapshot } from "../../shared/types";
import { accentRgbTriplet } from "./LineRating";

function formatTimestamp(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function MorphingRail({
  variant,
  indicator,
  playback,
  ratingActive,
  sessionId,
  average,
  voteCount,
  latestVoteAt,
  votesLabel,
  accent,
  idleReturnMs = DEFAULT_IDLE_RETURN_MS,
  idle = false,
  onModeChange,
}: {
  variant: "line-bare" | "line-glass";
  indicator: RatingIndicator;
  playback: PlaybackSnapshot | null;
  ratingActive: boolean;
  sessionId: string | null;
  average: number | null;
  voteCount: number;
  latestVoteAt: number | null;
  votesLabel: string;
  accent?: string;
  idleReturnMs?: number;
  /** No song connected: calm static 0:00 / 0:00 resting line at 0%. */
  idle?: boolean;
  onModeChange?: (mode: RailMode) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const scoreRef = useRef<HTMLSpanElement>(null);
  const votesRef = useRef<HTMLSpanElement>(null);

  const [mode, setMode] = useState<RailMode>("playback");
  const modeRef = useRef<RailMode>("playback");
  const onModeChangeRef = useRef(onModeChange);
  onModeChangeRef.current = onModeChange;

  const initialProgress = playback?.track
    ? computePlaybackProgress(
        playback.positionMs,
        playback.track.durationMs,
        playback.state,
        playback.updatedAt,
        Date.now(),
      )
    : 0;

  const railRef = useRef<MorphRailState>(createMorphRailState(initialProgress, idleReturnMs));
  // Visual playback<->rating mix (--sr-mode), critically damped k=400 / c=40 (~320ms).
  // Position springs (slow calm glide 36/12 and 28/11) are untouched.
  const modeMixRef = useRef({ x: 0, v: 0 });
  // Last rating luminance, kept while gliding back to playback (faded by --sr-mode instead of zeroed).
  const heldLumRef = useRef(0);
  const reduceMotionRef = useRef<MediaQueryList | null>(null);

  const latestProps = useRef({
    playback,
    ratingActive,
    sessionId,
    average,
    voteCount,
    latestVoteAt,
    votesLabel,
    idleReturnMs,
    idle,
  });
  latestProps.current = {
    playback,
    ratingActive,
    sessionId,
    average,
    voteCount,
    latestVoteAt,
    votesLabel,
    idleReturnMs,
    idle,
  };

  useEffect(() => {
    let frame = 0;
    let lastPerf = performance.now();

    const paint = () => {
      const nowWall = Date.now();
      const nowPerf = performance.now();
      const dtSec = Math.min(0.05, Math.max(0.001, (nowPerf - lastPerf) / 1000));
      lastPerf = nowPerf;

      const props = latestProps.current;
      const pb = props.playback;
      const durationMs = pb?.track?.durationMs ?? 0;
      const pbProgress = pb?.track
        ? computePlaybackProgress(pb.positionMs, durationMs, pb.state, pb.updatedAt, nowWall)
        : 0;
      const pbPosMs = pb?.track
        ? computePlaybackPositionMs(pb.positionMs, durationMs, pb.state, pb.updatedAt, nowWall)
        : 0;

      const nextState = stepMorphRail(railRef.current, {
        now: nowWall,
        dtSec,
        playbackProgress: pbProgress,
        ratingActive: props.ratingActive,
        sessionId: props.sessionId,
        voteCount: props.voteCount,
        average: props.average,
        latestVoteAt: props.latestVoteAt,
        idleReturnMs: props.idleReturnMs,
      });
      railRef.current = nextState;

      if (nextState.mode !== modeRef.current) {
        modeRef.current = nextState.mode;
        setMode(nextState.mode);
        onModeChangeRef.current?.(nextState.mode);
      }

      const root = rootRef.current;
      if (root) {
        if (nextState.mode === "rating") {
          heldLumRef.current = ratingLuminance(nextState.position * 10);
        }
        const lum = heldLumRef.current;
        if (!reduceMotionRef.current && typeof window.matchMedia === "function") {
          reduceMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)");
        }
        const mix = modeMixRef.current;
        const mixTarget = nextState.mode === "rating" ? 1 : 0;
        if (reduceMotionRef.current?.matches) {
          mix.x = mixTarget;
          mix.v = 0;
        } else {
          const w = Math.sqrt(400);
          const h = Math.min(Math.max(dtSec, 0), 0.064);
          const d = mix.x - mixTarget;
          const b = mix.v + w * d;
          const e = Math.exp(-w * h);
          mix.x = mixTarget + (d + b * h) * e;
          mix.v = (mix.v - w * b * h) * e;
        }
        const boost = nextState.mode === "rating" ? Math.min(Math.abs(nextState.velocity) * 2.8, 3.6) : 0;
        root.style.setProperty("--progress", nextState.position.toFixed(5));
        root.style.setProperty("--lum", lum.toFixed(5));
        root.style.setProperty("--vel-boost", `${boost.toFixed(2)}px`);
        root.style.setProperty("--sr-mode", Math.min(1, Math.max(0, mix.x)).toFixed(5));
      }

      if (timeRef.current) {
        timeRef.current.textContent = props.idle || !pb?.track
          ? "0:00 / 0:00"
          : `${formatTimestamp(pbPosMs)} / ${formatTimestamp(durationMs)}`;
      }
      if (scoreRef.current) {
        const shownScore = props.average !== null && Number.isFinite(props.average)
          ? (nextState.mode === "rating" ? nextState.position * 10 : props.average)
          : null;
        scoreRef.current.textContent = shownScore !== null ? shownScore.toFixed(1) : "–";
      }
      if (votesRef.current) {
        votesRef.current.textContent = `· ${props.voteCount} ${props.votesLabel}`;
      }

      frame = window.requestAnimationFrame(paint);
    };

    frame = window.requestAnimationFrame(paint);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      ref={rootRef}
      className={`sr-mini-rail sr-mini-${variant} indicator-${indicator}`}
      data-mode={mode}
      data-rating-style={variant}
      data-indicator={indicator}
      style={{
        ["--progress" as string]: "0",
        ["--lum" as string]: "0",
        ["--vel-boost" as string]: "0px",
        ["--sr-mode" as string]: "0",
        ["--sr-accent-rgb" as string]: accentRgbTriplet(accent),
      }}
    >
      <div className="sr-mini-track-wrap">
        <div className="sr-mini-track">
          <div className="sr-mini-fill" />
        </div>
        {indicator === "rocket" ? (
          <span className="sr-mini-rocket" aria-hidden="true">
            <span className="sr-mini-rocket-glyph">🚀</span>
          </span>
        ) : (
          <span className="sr-mini-dot" aria-hidden="true" />
        )}
      </div>

      <div className="sr-readout-slot" aria-live="polite">
        <span
          className="sr-readout-layer sr-readout-time"
          data-active={mode === "playback" ? "true" : "false"}
        >
          <span ref={timeRef}>{idle ? "0:00 / 0:00" : "00:00"}</span>
        </span>
        <span
          className="sr-readout-layer sr-readout-rating"
          data-active={mode === "rating" ? "true" : "false"}
        >
          <span className="sr-readout-score-num" ref={scoreRef}>–</span>
          <span className="sr-readout-votes-num" ref={votesRef}>· 0 {votesLabel}</span>
        </span>
      </div>
    </div>
  );
}
