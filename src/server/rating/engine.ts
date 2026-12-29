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

interface ObservedTrack {
  track: TrackInfo;
  startedAt: number;
  playedMs: number;
  lastTickAt: number;
  playing: boolean;
}

interface RatingSession {
  sessionId: string;
  track: TrackInfo;
  startedAt: number;
  endsAt: number;
  durationMs: number;
  votes: Map<string, ScoreVote>;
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

  constructor(settings: RatingSettings) {
    this.settings = { ...settings };
  }

  updateSettings(settings: RatingSettings): void {
    this.settings = { ...settings };
  }

  getSettings(): RatingSettings {
    return { ...this.settings };
  }

  observePlayback(snapshot: PlaybackSnapshot, now: number): void {
    this.accumulatePlayTime(now);

    const incoming = snapshot.track;
    const current = this.observed?.track ?? null;

    if (!incoming) {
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
      };
      this.lastTrack = incoming;
      return;
    }

    this.observed.track = incoming;
    this.observed.playing = snapshot.state === "playing";
    this.lastTrack = incoming;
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

    if (!this.session) {
      log.reason = "no-active-rating";
      this.pushLog(log);
      return log;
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
    const target = track ?? this.observed?.track ?? this.lastTrack;
    if (!target) return false;
    this.beginOrQueue(target, now, true);
    return true;
  }

  skipRating(now: number): boolean {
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
    this.accumulatePlayTime(now);

    if (this.session && now >= this.session.endsAt) {
      this.lockSession(now, false);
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
    return {
      phase: this.session ? "rating" : this.finalRating ? "settlement" : "docked",
      rating: this.session ? this.toActiveRating(this.session, now) : null,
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
    }
    this.observed.lastTickAt = now;
  }

  private finishObservedTrack(now: number, _reason: "changed" | "stopped"): void {
    if (!this.observed) return;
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
      this.leaderboard.push(entry);
    }

    if (quietEmpty) {
      this.finalRating = null;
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
