import type {
  ActiveRating,
  ChatEvent,
  FinalRating,
  LeaderboardEntry,
  PlaybackSnapshot,
  RatingPhase,
  RatingSettings,
  ScoreLogItem,
  ScoreVote,
  TrackInfo,
} from "../../shared/types.js";
import { averageScore, buildDistribution, parseScore } from "./parseScore.js";

export type RatingTimingMode = "during-song" | "after-song";

export type TimedRatingSettings = RatingSettings & { ratingTimingMode?: RatingTimingMode };

/** Accepts either the full app settings or the engine's rating settings. */
export function getRatingTimingMode(settings: { rating: RatingSettings } | RatingSettings): RatingTimingMode {
  const rating = "rating" in settings ? settings.rating : settings;
  const mode = (rating as { ratingTimingMode?: RatingTimingMode }).ratingTimingMode ?? "during-song";
  return mode === "during-song" ? "during-song" : "after-song";
}

interface ObservedTrack {
  track: TrackInfo;
  startedAt: number;
  playedMs: number;
  lastTickAt: number;
  playing: boolean;
  positionMs?: number;
  positionAt?: number;
  /** Last reported state was "paused" (used to tell a pause dropout from a real stop). */
  paused?: boolean;
  /** A live round was already opened for this playback; do not reopen automatically. */
  liveHandled?: boolean;
}

interface RatingSession {
  sessionId: string;
  track: TrackInfo;
  startedAt: number;
  endsAt: number;
  durationMs: number;
  votes: Map<string, ScoreVote>;
  live?: boolean;
  /** Bound sessions last until the observed track changes or stops. */
  playbackBound?: boolean;
  /** Manual "start rating" rounds skip the track-switch cooldown. */
  manual?: boolean;
}

interface QueuedRating {
  track: TrackInfo;
}

export interface EngineSnapshot {
  phase: RatingPhase;
  rating: ActiveRating | null;
  finalRating: FinalRating | null;
  queuedCount: number;
  leaderboard: LeaderboardEntry[];
  scoreLog: ScoreLogItem[];
}

function normalizeIdentityPart(value: string): string {
  return value.trim().toLowerCase();
}

function titleAuthorKey(track: TrackInfo): string {
  return `${normalizeIdentityPart(track.title)}::${normalizeIdentityPart(track.artist)}`;
}

function hasRealTrackId(track: TrackInfo): boolean {
  const id = track.id.trim();
  if (!id) return false;
  return id !== `${track.title}::${track.artist}` && id !== titleAuthorKey(track);
}

function sameTrack(a: TrackInfo | null, b: TrackInfo | null): boolean {
  if (!a || !b) return a === b;
  if (a.source !== b.source) return false;
  // Identity is track id or title+author. Duration is ignored because
  // now-playing-service falls back to a 5-minute duration when unknown.
  if (hasRealTrackId(a) && hasRealTrackId(b) && a.id === b.id) return true;
  return titleAuthorKey(a) === titleAuthorKey(b);
}

function positiveMs(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function voteKey(event: ChatEvent): string {
  const rawId = (event.userId || "").trim();
  const anonymous = !rawId || rawId === "0";
  const identity = anonymous ? event.username || rawId || "viewer" : rawId;
  return `${event.platform}:${identity}`;
}

let sessionSeq = 0;
function nextSessionId(): string {
  sessionSeq += 1;
  return `s${Date.now().toString(36)}-${sessionSeq}`;
}

export class RatingEngine {
  private settings: RatingSettings;
  private observed: ObservedTrack | null = null;
  private session: RatingSession | null = null;
  private finalRating: FinalRating | null = null;
  private queue: QueuedRating[] = [];
  private leaderboard: LeaderboardEntry[] = [];
  private scoreLog: ScoreLogItem[] = [];
  private lastTrack: TrackInfo | null = null;
  private liveActivationPending = false;
  /**
   * Live mode: a playing song vanished (missing / stopped) while its round had no votes.
   * Held for a short grace window instead of being ended immediately, so a transient
   * dropout followed by the same song continuing does not open a second rating round.
   */
  private dropoutHoldSince: number | null = null;
  /** Live mode: the playback that most recently disappeared, used to recognise a continuation. */
  private lastEndedPlayback: { track: TrackInfo; positionMs: number; endedAt: number; liveHandled: boolean } | null = null;

  constructor(settings: RatingSettings) {
    this.settings = { ...settings };
  }

  updateSettings(settings: RatingSettings): void {
    const wasLive = this.isLiveMode();
    this.settings = { ...settings };
    const isLive = this.isLiveMode();
    if (!wasLive && isLive) this.liveActivationPending = true;
    if (wasLive && !isLive) this.liveActivationPending = false;
  }

  private isLiveMode(): boolean {
    const mode = (this.settings as { ratingTimingMode?: RatingTimingMode }).ratingTimingMode ?? "during-song";
    return mode === "during-song";
  }

  getSettings(): RatingSettings {
    return { ...this.settings };
  }

  /** Alias for observePlayback. */
  onPlaybackUpdate(snapshot: PlaybackSnapshot, now: number): void {
    this.observePlayback(snapshot, now);
  }

  observePlayback(snapshot: PlaybackSnapshot, now: number): void {
    if (this.isLiveMode()) {
      this.observeLivePlayback(snapshot, now);
      return;
    }
    this.accumulatePlayTime(now);

    const incoming = snapshot.track;
    const current = this.observed?.track ?? null;

    if (!incoming) {
      if (this.observed && this.isPausedDropout(snapshot)) {
        // Player vanished while paused: keep the track (and any rating) until it resumes or another song starts.
        this.observed.playing = false;
        this.observed.paused = true;
        return;
      }
      if (this.observed) {
        this.finishObservedTrack(now, "stopped");
      }
      return;
    }

    if (!this.observed || !sameTrack(current, incoming)) {
      if (this.observed) {
        this.finishObservedTrack(now, "changed");
      }
      this.observed = {
        track: incoming,
        startedAt: now,
        playedMs: 0,
        lastTickAt: now,
        playing: snapshot.state === "playing",
        positionMs: snapshot.positionMs,
        paused: snapshot.state === "paused",
      };
      this.lastTrack = incoming;
      return;
    }

    this.observed.track = incoming;
    this.observed.playing = snapshot.state === "playing";
    this.observed.positionMs = snapshot.positionMs;
    this.observed.paused = snapshot.state === "paused";
    this.lastTrack = incoming;
  }

  /**
   * A paused song whose player briefly reports nothing (or "stopped") is still the same song:
   * pausing must never settle or reset its rating. Only a pause at the very end of the track
   * (within 3s of its duration) followed by the track disappearing counts as the song ending.
   */
  private isPausedDropout(snapshot: PlaybackSnapshot): boolean {
    const observed = this.observed;
    if (!observed || !observed.paused) return false;
    if (snapshot.track && !sameTrack(observed.track, snapshot.track)) return false;
    const duration = positiveMs(observed.track.durationMs);
    const position = positiveMs(observed.positionMs ?? 0);
    if (duration > 0 && position >= duration - 3000) return false;
    return true;
  }

  /** Move a vote recorded under one user id to another (anonymous -> real UID duplicate migration). */
  migrateVote(platform: string, fromUserId: string, toUserId: string): boolean {
    if (!this.session || !fromUserId || !toUserId || fromUserId === toUserId) return false;
    const fromKey = voteKey({ platform, userId: fromUserId, username: "", message: "", timestamp: 0 });
    const toKey = voteKey({ platform, userId: toUserId, username: "", message: "", timestamp: 0 });
    if (fromKey === toKey) return false;
    const vote = this.session.votes.get(fromKey);
    if (!vote) return false;
    this.session.votes.delete(fromKey);
    if (!this.session.votes.has(toKey)) {
      this.session.votes.set(toKey, { ...vote, userId: toUserId });
    }
    return true;
  }

  private switchCooldownMs(): number {
    const raw = (this.settings as { switchCooldownSec?: number }).switchCooldownSec;
    const sec = typeof raw === "number" && Number.isFinite(raw) ? raw : 5;
    return Math.min(15, Math.max(0, sec)) * 1000;
  }

  ingestChat(event: ChatEvent, now: number): ScoreLogItem {
    const parsed = parseScore(event.message, this.settings);
    const log: ScoreLogItem = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: event.timestamp || now,
      platform: event.platform,
      username: event.username || event.userId || "viewer",
      message: event.message,
      score: parsed.score,
      accepted: false,
      reason: parsed.reason,
    };

    if (!parsed.ok || parsed.score === null) {
      this.pushLog(log);
      return log;
    }

    if (this.isLiveMode()) this.tick(now);

    if (!this.session) {
      log.reason = "no-active-rating";
      this.pushLog(log);
      return log;
    }

    // Track-switch anti-bleed: ignore votes right after a new song automatically started.
    if (this.session.live && this.session.playbackBound && !this.session.manual) {
      const cooldownMs = this.switchCooldownMs();
      if (cooldownMs > 0 && now - this.session.startedAt < cooldownMs) {
        log.reason = "cooldown";
        this.pushLog(log);
        return log;
      }
    }

    const key = voteKey(event);
    const existing = this.session.votes.get(key);
    if (existing && this.settings.dedupeMode === "first") {
      log.reason = "duplicate-first-kept";
      this.pushLog(log);
      return log;
    }

    this.session.votes.set(key, {
      platform: event.platform,
      userId: event.userId,
      username: event.username || event.userId,
      score: parsed.score,
      timestamp: event.timestamp || now,
    });
    log.accepted = true;
    log.reason = existing ? "updated" : "accepted";
    this.pushLog(log);
    return log;
  }

  triggerRating(now: number, track?: TrackInfo | null): boolean {
    return this.manualTrigger(now, track).ok;
  }

  /**
   * Manual "start rating". Never wipes an active round for the same track.
   * Returns a reason so the API can answer with a clear error.
   */
  manualTrigger(now: number, track?: TrackInfo | null): ManualTriggerResult {
    if (this.isLiveMode()) return this.manualTriggerLive(now, track);
    const target = track ?? this.observed?.track ?? this.lastTrack;
    if (!target) return { ok: false, reason: "no-track" };
    if (this.session && sameTrack(this.session.track, target)) {
      return { ok: false, reason: "already-active", sessionId: this.session.sessionId };
    }
    this.beginOrQueue(target, now, true);
    // An explicit legacy round follows legacy rules from here on.
    if (this.observed) this.observed.liveHandled = false;
    return { ok: true, reason: "started", sessionId: this.session?.sessionId ?? null };
  }

  /**
   * Settle early: finalize the active round normally (records finalRating and
   * adds it to the leaderboard when it has >= 1 vote). Unlike skip, votes are kept.
   */
  finishRating(now: number): FinishRatingResult {
    if (!this.session) return { ok: false, reason: "no-active-rating", ranked: false };
    const sessionId = this.session.sessionId;
    const votes = this.session.votes.size;
    this.lockSession(now, false);
    return { ok: true, reason: votes > 0 ? "settled" : "settled-no-votes", ranked: votes > 0, sessionId, voterCount: votes };
  }

  /** Alias for finishRating (settle early, keeping votes). */
  finishRatingEarly(now: number): FinishRatingResult {
    return this.finishRating(now);
  }

  hasActiveSession(): boolean {
    return this.session !== null;
  }

  restoreLeaderboard(entries: LeaderboardEntry[]): void {
    this.leaderboard = [];
    for (const entry of entries) {
      if (entry.skipped || entry.voterCount < 1) continue;
      this.addLeaderboardEntry({ ...entry });
    }
  }

  skipRating(now: number): boolean {
    // During-song: a visible result card is dismissed first, even if the next song
    // is already collecting votes in the background. Skipping must not discard that round.
    if (this.isLiveMode() && this.finalRating) {
      this.finalRating = null;
      this.activateLiveMode(now);
      this.openLiveIfReady(now);
      return true;
    }
    if (this.session) {
      this.lockSession(now, true);
      return true;
    }
    if (this.finalRating) {
      this.finalRating = null;
      this.startNextQueued(now);
      return true;
    }
    return false;
  }

  settlementDurationMs(): number {
    const seconds = this.settings.settlementDurationSec ?? this.settings.finalDisplaySec ?? 30;
    return Math.max(1, seconds) * 1000;
  }

  tick(now: number): void {
    if (this.isLiveMode()) {
      this.accumulatePlayTime(now);
      this.activateLiveMode(now);
      this.expireDropoutHold(now);
      this.advanceLiveTimers(now);
      this.openLiveIfReady(now);
      return;
    }
    this.accumulatePlayTime(now);

    if (this.session && now >= this.session.endsAt) {
      if (this.isBoundLiveSession(this.session)) {
        this.extendLiveSession(this.session, now);
      } else {
        this.lockSession(now, false);
      }
    }

    if (this.finalRating && now >= this.finalRating.hideAt) {
      this.finalRating = null;
      this.startNextQueued(now);
    }
  }

  resetLeaderboard(): void {
    this.leaderboard = [];
  }

  snapshot(now: number): EngineSnapshot {
    this.tick(now);
    // A background during-song round may already be collecting votes while the previous
    // song's result card is still on screen. Keep presenting that result until it expires
    // or is skipped, so the overlay does not flash over to the new song early.
    const showingFinal = this.finalRating !== null;
    return {
      phase: showingFinal ? "settlement" : this.session ? "rating" : "docked",
      rating: showingFinal ? null : this.session ? this.toActiveRating(this.session, now) : null,
      finalRating: this.finalRating,
      queuedCount: this.queue.length,
      leaderboard: this.rankedLeaderboard(),
      scoreLog: [...this.scoreLog],
    };
  }

  exportLeaderboard(): LeaderboardEntry[] {
    return this.rankedLeaderboard();
  }

  private accumulatePlayTime(now: number): void {
    if (!this.observed) return;
    const delta = Math.max(0, now - this.observed.lastTickAt);
    if (this.observed.playing) {
      this.observed.playedMs += delta;
    } else if (delta > 0 && this.session && this.isBoundLiveSession(this.session)) {
      // Pausing the song also pauses the live rating window.
      this.session.endsAt += delta;
      this.session.durationMs += delta;
    }
    this.observed.lastTickAt = now;
  }

  private observeLivePlayback(snapshot: PlaybackSnapshot, now: number): void {
    this.accumulatePlayTime(now);
    const incoming = snapshot.track;
    const ended = !incoming || snapshot.state === "stopped" || snapshot.state === "none";

    this.activateLiveMode(now);

    if (ended && this.observed && this.isPausedDropout(snapshot)) {
      // Paused song vanished from the player: keep it and its votes until it resumes or a different song starts.
      this.observed.playing = false;
      this.observed.paused = true;
    } else if (ended) {
      if (this.observed) {
        if (this.dropoutHoldSince !== null) {
          // Still missing: keep holding until the grace window expires.
          this.observed.playing = false;
        } else if (this.canHoldDropout()) {
          this.dropoutHoldSince = now;
          this.observed.playing = false;
        } else {
          this.endLiveObserved(now);
        }
      }
    } else if (this.dropoutHoldSince !== null && this.observed && sameTrack(this.observed.track, incoming)) {
      const restart = this.isRestartPosition(this.estimatedPosition(now), snapshot.positionMs);
      if (restart) {
        // The same song started again from the beginning: the held playback really ended.
        this.releaseDropoutHold(now);
      } else {
        // Same song continues after a transient dropout: keep its round (and votes) as is.
        this.dropoutHoldSince = null;
      }
      if (!restart) {
        this.observed.track = incoming;
        this.observed.playing = snapshot.state === "playing";
        this.observed.paused = snapshot.state === "paused";
        this.observed.positionMs = snapshot.positionMs;
        this.observed.positionAt = now;
        this.lastTrack = incoming;
      } else {
        this.beginLiveObserved(incoming, snapshot, now);
      }
    } else if (!this.observed || !sameTrack(this.observed.track, incoming)) {
      if (this.observed) {
        this.releaseDropoutHold(now);
      } else if (this.session) {
        // A manual round started while nothing was playing must not receive votes for a new song.
        this.closeLiveSession(now, true);
      }
      this.beginLiveObserved(incoming, snapshot, now);
    } else {
      this.observed.track = incoming;
      this.observed.playing = snapshot.state === "playing";
      this.observed.paused = snapshot.state === "paused";
      this.observed.positionMs = snapshot.positionMs;
      this.observed.positionAt = now;
      this.lastTrack = incoming;

      // Metadata (especially duration) can arrive after the track itself.
      if (this.session && this.isBoundLiveSession(this.session) && sameTrack(this.session.track, incoming)) {
        this.session.track = incoming;
        const duration = positiveMs(incoming.durationMs);
        const position = positiveMs(snapshot.positionMs);
        const requiredEnd = now + Math.max(0, duration - position) + 60_000;
        if (duration > 0 && requiredEnd > this.session.endsAt) {
          this.session.endsAt = requiredEnd;
          this.session.durationMs = requiredEnd - this.session.startedAt;
        }
      }
    }

    this.expireDropoutHold(now);
    this.advanceLiveTimers(now);
    this.openLiveIfReady(now);
  }

  private beginLiveObserved(incoming: TrackInfo, snapshot: PlaybackSnapshot, now: number): void {
    const ended = this.lastEndedPlayback;
    // The same playback reappearing where it left off (not restarted) is a continuation,
    // not a new play: do not open a second automatic round for it.
    const continuation =
      ended !== null &&
      ended.liveHandled &&
      titleAuthorKey(ended.track) === titleAuthorKey(incoming) &&
      !this.isRestartPosition(ended.positionMs, snapshot.positionMs);
    this.observed = {
      track: incoming,
      startedAt: now,
      playedMs: 0,
      lastTickAt: now,
      playing: snapshot.state === "playing",
      positionMs: snapshot.positionMs,
      positionAt: now,
      liveHandled: continuation,
      paused: snapshot.state === "paused",
    };
    this.lastTrack = incoming;
    if (!continuation) this.lastEndedPlayback = null;
  }

  /** Only an unvoted automatic live round is held; rounds with votes settle immediately as before. */
  private canHoldDropout(): boolean {
    if (!this.observed || !this.session) return false;
    if (!this.session.live || this.session.manual) return false;
    if (!sameTrack(this.session.track, this.observed.track)) return false;
    return this.session.votes.size === 0;
  }

  /**
   * A returning position at (or very near) the start, or clearly before where the song
   * disappeared, means the song was started again rather than continuing.
   */
  private isRestartPosition(previousPositionMs: number, incomingPositionMs: number): boolean {
    const previous = positiveMs(previousPositionMs);
    const incoming = positiveMs(incomingPositionMs);
    if (incoming <= RESTART_START_WINDOW_MS) return previous > RESTART_START_WINDOW_MS || previous === 0;
    return incoming < previous - CONTINUATION_TOLERANCE_MS;
  }

  private releaseDropoutHold(now: number): void {
    this.dropoutHoldSince = null;
    if (this.observed) this.endLiveObserved(now);
  }

  private expireDropoutHold(now: number): void {
    if (this.dropoutHoldSince === null) return;
    if (now - this.dropoutHoldSince < DROPOUT_HOLD_MS) return;
    this.releaseDropoutHold(now);
  }

  private activateLiveMode(now: number): void {
    if (!this.liveActivationPending) return;
    this.liveActivationPending = false;
    // Queued after-song rounds for past tracks are obsolete in live mode.
    this.queue = [];

    if (this.session) {
      if (this.observed && sameTrack(this.session.track, this.observed.track)) {
        const durationMs = this.liveDuration(this.observed.track, this.estimatedPosition(now));
        this.session.live = true;
        this.session.playbackBound = true;
        this.session.endsAt = Math.max(this.session.endsAt, now + durationMs);
        this.session.durationMs = this.session.endsAt - this.session.startedAt;
        this.observed.liveHandled = true;
      } else {
        // Preserve votes collected by an after-song round for the previous track.
        this.closeLiveSession(now, true);
      }
    }
  }

  private endLiveObserved(now: number): void {
    if (!this.observed) return;
    const observed = this.observed;
    this.observed = null;
    this.dropoutHoldSince = null;
    this.lastEndedPlayback = {
      track: observed.track,
      positionMs: this.estimatedPositionFor(observed, now),
      endedAt: now,
      liveHandled: Boolean(observed.liveHandled),
    };
    if (this.session) {
      const qualified = observed.playedMs >= this.settings.minPlayDurationSec * 1000;
      // A song that received votes is settled with exactly those votes when it ends or is switched away.
      this.closeLiveSession(now, qualified || this.session.votes.size > 0);
    }
  }

  private closeLiveSession(now: number, keepVotes: boolean): void {
    if (!this.session) return;
    if (!keepVotes || this.session.votes.size === 0) {
      // Quiet close: never erase or interrupt an unrelated settlement display.
      this.session = null;
      return;
    }
    this.lockSession(now, false);
  }

  private advanceLiveTimers(now: number): void {
    if (this.session && now >= this.session.endsAt) {
      if (this.isBoundLiveSession(this.session)) {
        this.extendLiveSession(this.session, now);
      } else {
        this.lockSession(now, false);
      }
    }
    if (this.finalRating && now >= this.finalRating.hideAt) {
      this.finalRating = null;
    }
  }

  private openLiveIfReady(now: number): void {
    if (this.session) return;
    // Do not wait for the previous result card: the next song starts collecting in the background.
    if (!this.observed || !this.observed.playing || this.observed.liveHandled) return;
    this.startLiveSession(this.observed.track, now);
  }

  private isBoundLiveSession(session: RatingSession): boolean {
    return Boolean(session.live && session.playbackBound && this.observed);
  }

  private estimatedPosition(now: number): number {
    if (!this.observed) return 0;
    return this.estimatedPositionFor(this.observed, now);
  }

  private estimatedPositionFor(observed: ObservedTrack, now: number): number {
    const position = positiveMs(observed.positionMs ?? 0);
    if (!observed.playing) return position;
    return position + Math.max(0, now - (observed.positionAt ?? observed.startedAt));
  }

  private liveDuration(track: TrackInfo, positionMs: number): number {
    const remaining = Math.max(0, positiveMs(track.durationMs) - positiveMs(positionMs));
    return Math.max(remaining, Math.max(1, this.settings.ratingDurationSec) * 1000) + 60_000;
  }

  private extendLiveSession(session: RatingSession, now: number): void {
    session.endsAt = now + this.liveDuration(
      this.observed?.track ?? session.track,
      this.estimatedPosition(now),
    );
    session.durationMs = session.endsAt - session.startedAt;
  }

  private startLiveSession(track: TrackInfo, now: number, manual = false): void {
    const keepFinal = !manual ? this.finalRating : null;
    this.startSession(track, now);
    if (keepFinal) this.finalRating = keepFinal;
    if (this.session && manual) this.session.manual = true;
    const session = this.session as RatingSession | null;
    if (!session) return;
    session.live = true;
    session.playbackBound = this.observed !== null;
    if (this.observed) {
      const durationMs = this.liveDuration(
        track,
        sameTrack(this.observed.track, track) ? this.estimatedPosition(now) : 0,
      );
      session.durationMs = durationMs;
      session.endsAt = now + durationMs;
      this.observed.liveHandled = true;
    }
  }

  private manualTriggerLive(now: number, track?: TrackInfo | null): ManualTriggerResult {
    this.accumulatePlayTime(now);
    this.activateLiveMode(now);
    this.advanceLiveTimers(now);

    const target = track ?? this.observed?.track ?? this.lastTrack;
    if (!target) {
      this.openLiveIfReady(now);
      return { ok: false, reason: "no-track" };
    }
    if (this.session && sameTrack(this.session.track, target)) {
      // Explicit manual start: lift the track-switch cooldown for this round.
      this.session.manual = true;
      if (this.finalRating) {
        // The round is already collecting behind the previous result card; reveal it.
        this.finalRating = null;
        return { ok: true, reason: "started", sessionId: this.session.sessionId };
      }
      return { ok: false, reason: "already-active", sessionId: this.session.sessionId };
    }
    if (this.session) this.closeLiveSession(now, true);
    this.startLiveSession(target, now, true);
    const session = this.session as RatingSession | null;
    return { ok: true, reason: "started", sessionId: session?.sessionId ?? null };
  }

  private finishObservedTrack(now: number, _reason: "changed" | "stopped"): void {
    if (!this.observed) return;
    // Switching back to after-song must not rate an already handled live playback twice.
    if (this.observed.liveHandled) {
      this.endLiveObserved(now);
      return;
    }
    const playedMs = this.observed.playedMs;
    const track = this.observed.track;
    this.observed = null;
    const qualified = playedMs >= this.settings.minPlayDurationSec * 1000;
    if (qualified) {
      this.beginOrQueue(track, now, false);
    }
  }

  private beginOrQueue(track: TrackInfo, now: number, force: boolean): void {
    if (this.session) {
      if (this.settings.overlapPolicy === "queue" && !force) {
        this.queue.push({ track });
        return;
      }
      this.lockSession(now, false);
    } else if (this.finalRating && this.settings.overlapPolicy === "queue" && !force) {
      this.queue.push({ track });
      return;
    } else if (this.finalRating) {
      this.finalRating = null;
    }

    this.startSession(track, now);
  }

  private startSession(track: TrackInfo, now: number): void {
    const durationMs = Math.max(1, this.settings.ratingDurationSec) * 1000;
    this.session = {
      sessionId: nextSessionId(),
      track,
      startedAt: now,
      endsAt: now + durationMs,
      durationMs,
      votes: new Map(),
    };
    this.finalRating = null;
  }

  private lockSession(now: number, skipped: boolean): void {
    if (!this.session) return;
    const votes = [...this.session.votes.values()];
    const scores = votes.map((vote) => vote.score);
    const entry: LeaderboardEntry = {
      rank: 0,
      sessionId: this.session.sessionId,
      track: this.session.track,
      average: skipped ? null : averageScore(scores),
      voterCount: skipped ? 0 : votes.length,
      distribution: buildDistribution(skipped ? [] : scores, this.settings),
      lockedAt: now,
      skipped,
    };

    const quietEmpty = !skipped && votes.length === 0;
    if (!skipped && !quietEmpty) {
      this.addLeaderboardEntry(entry);
    }

    if (quietEmpty) {
      // A 0-vote round must not wipe a previous song's result card that is still on screen.
      if (!(this.finalRating && now < this.finalRating.hideAt)) {
        this.finalRating = null;
      }
      this.session = null;
      this.startNextQueued(now);
      return;
    }

    const durationMs = this.settlementDurationMs();
    this.finalRating = {
      sessionId: entry.sessionId,
      track: entry.track,
      average: entry.average,
      voterCount: entry.voterCount,
      distribution: entry.distribution,
      lockedAt: now,
      hideAt: now + durationMs,
      durationMs,
    };
    this.session = null;
  }

  private startNextQueued(now: number): void {
    const next = this.queue.shift();
    if (next) this.startSession(next.track, now);
  }

  private toActiveRating(session: RatingSession, now: number): ActiveRating {
    const votes = [...session.votes.values()].sort((a, b) => a.timestamp - b.timestamp);
    const scores = votes.map((vote) => vote.score);
    return {
      sessionId: session.sessionId,
      track: session.track,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      durationMs: session.durationMs,
      votes,
      average: averageScore(scores),
      voterCount: votes.length,
      distribution: buildDistribution(scores, this.settings),
      remainingMs: Math.max(0, session.endsAt - now),
    };
  }

  /**
   * One leaderboard row per song (normalized title + artist). A repeated play of the same
   * song is merged into the existing row: vote counts add up, the average is the
   * vote-weighted mean of both plays (exact from the score distributions when available),
   * and the latest play's metadata / sessionId / lockedAt are kept.
   */
  private addLeaderboardEntry(entry: LeaderboardEntry): void {
    const key = titleAuthorKey(entry.track);
    const index = this.leaderboard.findIndex((existing) => titleAuthorKey(existing.track) === key);
    if (index < 0) {
      this.leaderboard.push(entry);
      return;
    }
    this.leaderboard[index] = mergeLeaderboardEntries(this.leaderboard[index]!, entry);
  }

  private rankedLeaderboard(): LeaderboardEntry[] {
    return [...this.leaderboard]
      .sort((a, b) => {
        const avgA = a.average ?? -1;
        const avgB = b.average ?? -1;
        if (avgB !== avgA) return avgB - avgA;
        if (b.voterCount !== a.voterCount) return b.voterCount - a.voterCount;
        return a.lockedAt - b.lockedAt;
      })
      .map((entry, index) => ({ ...entry, rank: index + 1 }));
  }

  private pushLog(item: ScoreLogItem): void {
    this.scoreLog.unshift(item);
    if (this.scoreLog.length > 200) this.scoreLog.length = 200;
  }
}

const DROPOUT_HOLD_MS = 45_000;
const RESTART_START_WINDOW_MS = 3_000;
const CONTINUATION_TOLERANCE_MS = 5_000;

function distributionCount(entry: LeaderboardEntry): number {
  return (entry.distribution ?? []).reduce((sum, bucket) => sum + (Number(bucket.count) || 0), 0);
}

function mergeLeaderboardEntries(first: LeaderboardEntry, second: LeaderboardEntry): LeaderboardEntry {
  const [previous, latest] = second.lockedAt >= first.lockedAt ? [first, second] : [second, first];
  const votes = previous.voterCount + latest.voterCount;
  let average: number | null = null;
  const prevDist = previous.distribution ?? [];
  const latestDist = latest.distribution ?? [];
  const exact =
    prevDist.length > 0 &&
    latestDist.length > 0 &&
    distributionCount(previous) === previous.voterCount &&
    distributionCount(latest) === latest.voterCount;
  if (exact) {
    const merged = new Map<number, number>();
    for (const bucket of [...prevDist, ...latestDist]) {
      merged.set(bucket.score, (merged.get(bucket.score) ?? 0) + (Number(bucket.count) || 0));
    }
    let sum = 0;
    let count = 0;
    for (const [score, n] of merged) {
      sum += score * n;
      count += n;
    }
    average = count > 0 ? Math.round((sum / count) * 10) / 10 : null;
    const distribution = [...prevDist.map((b) => ({ ...b }))];
    for (const bucket of latestDist) {
      const found = distribution.find((item) => Math.abs(item.score - bucket.score) < 1e-6);
      if (found) found.count += Number(bucket.count) || 0;
      else distribution.push({ ...bucket });
    }
    distribution.sort((a, b) => a.score - b.score);
    return {
      ...latest,
      rank: 0,
      track: { ...latest.track },
      average,
      voterCount: votes,
      distribution,
      lockedAt: Math.max(previous.lockedAt, latest.lockedAt),
      skipped: false,
    };
  }
  if (votes > 0 && previous.average !== null && latest.average !== null) {
    average = Math.round(((previous.average * previous.voterCount + latest.average * latest.voterCount) / votes) * 10) / 10;
  } else {
    average = latest.average ?? previous.average;
  }
  return {
    ...latest,
    rank: 0,
    track: { ...latest.track },
    average,
    voterCount: votes,
    distribution: latestDist.length > 0 ? latestDist : prevDist,
    lockedAt: Math.max(previous.lockedAt, latest.lockedAt),
    skipped: false,
  };
}

export type ManualTriggerResult =
  | { ok: true; reason: "started"; sessionId: string | null }
  | { ok: false; reason: "no-track" }
  | { ok: false; reason: "already-active"; sessionId: string };

export type FinishRatingResult =
  | { ok: true; reason: "settled" | "settled-no-votes"; ranked: boolean; sessionId: string; voterCount: number }
  | { ok: false; reason: "no-active-rating"; ranked: false };

export function leaderboardToCsv(entries: LeaderboardEntry[]): string {
  const header = [
    "rank",
    "title",
    "artist",
    "album",
    "average",
    "voterCount",
    "lockedAt",
    "sessionId",
  ];
  const rows = entries.map((entry) =>
    [
      entry.rank,
      csvEscape(entry.track.title),
      csvEscape(entry.track.artist),
      csvEscape(entry.track.album),
      entry.average ?? "",
      entry.voterCount,
      new Date(entry.lockedAt).toISOString(),
      entry.sessionId,
    ].join(","),
  );
  return [header.join(","), ...rows].join("\n");
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}
