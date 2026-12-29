import type { PlaybackState } from "./types.js";

export type RailMode = "playback" | "rating";

export interface SpringParams {
  mass: number;
  stiffness: number;
  damping: number;
}

/** Calm, critically damped glide into live rating (ζ = 12 / (2·√36) = 1.0, zero overshoot). */
export const ENTER_RATING_SPRING: SpringParams = { mass: 1, stiffness: 36, damping: 12 };

/** Gentle, unhurried return glide back to live playback progress (ζ ≈ 1.04, zero overshoot). */
export const RETURN_PLAYBACK_SPRING: SpringParams = { mass: 1, stiffness: 28, damping: 11 };

export const DEFAULT_IDLE_RETURN_MS = 7000;

export interface MorphRailState {
  mode: RailMode;
  position: number;
  velocity: number;
  lastVoteAt: number | null;
  lastVoteCount: number;
  lastAverage: number | null;
  lastVoteTs: number | null;
  sessionId: string | null;
  idleReturnMs: number;
  returningToPlayback: boolean;
}

export interface MorphRailInput {
  now: number;
  dtSec: number;
  playbackProgress: number;
  ratingActive: boolean;
  sessionId: string | null;
  voteCount: number;
  average: number | null;
  latestVoteAt: number | null;
  idleReturnMs?: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function computePlaybackProgress(
  positionMs: number,
  durationMs: number,
  state: PlaybackState,
  updatedAt: number,
  now: number,
): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  const elapsed = state === "playing" ? Math.max(0, now - updatedAt) : 0;
  const currentMs = Math.max(0, positionMs + elapsed);
  return clamp01(currentMs / durationMs);
}

export function computePlaybackPositionMs(
  positionMs: number,
  durationMs: number,
  state: PlaybackState,
  updatedAt: number,
  now: number,
): number {
  const elapsed = state === "playing" ? Math.max(0, now - updatedAt) : 0;
  const currentMs = Math.max(0, positionMs + elapsed);
  if (Number.isFinite(durationMs) && durationMs > 0) {
    return Math.min(durationMs, currentMs);
  }
  return currentMs;
}

export function createMorphRailState(
  initialProgress = 0,
  idleReturnMs = DEFAULT_IDLE_RETURN_MS,
): MorphRailState {
  return {
    mode: "playback",
    position: clamp01(initialProgress),
    velocity: 0,
    lastVoteAt: null,
    lastVoteCount: 0,
    lastAverage: null,
    lastVoteTs: null,
    sessionId: null,
    idleReturnMs: Math.max(1000, idleReturnMs),
    returningToPlayback: false,
  };
}

function integrateSpring(
  position: number,
  velocity: number,
  target: number,
  dtSec: number,
  params: SpringParams,
): { position: number; velocity: number } {
  const clampedDt = Math.min(0.05, Math.max(0.0005, dtSec));
  const steps = Math.max(1, Math.ceil(clampedDt / 0.004));
  const slice = clampedDt / steps;
  let pos = position;
  let vel = velocity;
  const mass = Math.max(0.001, params.mass);
  for (let i = 0; i < steps; i += 1) {
    const accel = (-params.stiffness * (pos - target) - params.damping * vel) / mass;
    vel += accel * slice;
    pos += vel * slice;
  }
  return { position: clamp01(pos), velocity: vel };
}

/**
 * Advances the unified Morphing Rail state machine by one frame.
 * - Preserves position & velocity across playback <-> rating transitions so there is never a jump.
 * - Resets the 7-second idle timer on every incoming or updated vote.
 * - Glides smoothly back to live continuously advancing playback progress after idleReturnMs.
 */
export function stepMorphRail(
  prev: MorphRailState,
  input: MorphRailInput,
  springs?: { enter?: SpringParams; exit?: SpringParams },
): MorphRailState {
  const enterSpring = springs?.enter ?? ENTER_RATING_SPRING;
  const exitSpring = springs?.exit ?? RETURN_PLAYBACK_SPRING;
  const idleReturnMs = Math.max(1000, input.idleReturnMs ?? prev.idleReturnMs ?? DEFAULT_IDLE_RETURN_MS);
  const playbackProgress = clamp01(input.playbackProgress);

  let mode = prev.mode;
  let position = prev.position;
  let velocity = prev.velocity;
  let lastVoteAt = prev.lastVoteAt;
  let lastVoteCount = prev.lastVoteCount;
  let lastAverage = prev.lastAverage;
  let lastVoteTs = prev.lastVoteTs;
  let sessionId = prev.sessionId;
  let returningToPlayback = prev.returningToPlayback;

  const hasValidVotes =
    input.ratingActive &&
    input.voteCount > 0 &&
    input.average !== null &&
    Number.isFinite(input.average);

  // Detect track/session change
  if (input.sessionId !== sessionId) {
    sessionId = input.sessionId;
    if (!hasValidVotes) {
      if (mode === "rating") {
        mode = "playback";
        returningToPlayback = true;
      }
      lastVoteAt = null;
      lastVoteCount = 0;
      lastAverage = null;
      lastVoteTs = null;
    }
  }

  if (hasValidVotes) {
    const voteChanged =
      input.voteCount !== lastVoteCount ||
      (input.latestVoteAt !== null && input.latestVoteAt !== lastVoteTs) ||
      (input.average !== lastAverage && input.average !== null) ||
      (prev.sessionId !== input.sessionId && input.voteCount > 0);

    if (voteChanged) {
      mode = "rating";
      lastVoteAt = input.now;
      lastVoteCount = input.voteCount;
      lastAverage = input.average;
      lastVoteTs = input.latestVoteAt;
      returningToPlayback = false;
    }
  } else if (mode === "rating") {
    mode = "playback";
    returningToPlayback = true;
  }

  // Check 7s idle return timeout while in rating mode
  if (mode === "rating" && lastVoteAt !== null && input.now - lastVoteAt >= idleReturnMs) {
    mode = "playback";
    returningToPlayback = true;
  }

  if (mode === "rating" && hasValidVotes && input.average !== null) {
    const target = clamp01(input.average / 10);
    const next = integrateSpring(position, velocity, target, input.dtSec, enterSpring);
    position = next.position;
    velocity = next.velocity;
    if (Math.abs(position - target) < 0.0004 && Math.abs(velocity) < 0.002) {
      position = target;
      velocity = 0;
    }
  } else {
    mode = "playback";
    if (returningToPlayback) {
      const next = integrateSpring(position, velocity, playbackProgress, input.dtSec, exitSpring);
      position = next.position;
      velocity = next.velocity;
      if (Math.abs(position - playbackProgress) < 0.0015 && Math.abs(velocity) < 0.005) {
        position = playbackProgress;
        velocity = 0;
        returningToPlayback = false;
      }
    } else {
      position = playbackProgress;
      velocity = 0;
    }
  }

  return {
    mode,
    position,
    velocity,
    lastVoteAt,
    lastVoteCount,
    lastAverage,
    lastVoteTs,
    sessionId,
    idleReturnMs,
    returningToPlayback,
  };
}
