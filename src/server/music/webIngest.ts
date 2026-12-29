import { emptyLyric } from "../../shared/lyrics.js";
import type { AdapterStatus, LyricSnapshot, PlaybackSnapshot, PlaybackState, TrackInfo } from "../../shared/types.js";
import { lyricStateFromLrc, parseLrc, type LrcLine, type LyricsProvider } from "./lyricsProvider.js";
import { resolveLyricAt } from "./lyricsProvider.js";
import type { MusicSource } from "./types.js";

/**
 * Receives "now playing" heartbeats pushed by the browser bridge userscript
 * (QQ Music Web / NetEase Cloud Music Web) through POST /api/music/ingest.
 *
 * The repo's music-source interface is `MusicSource` (src/server/music/types.ts);
 * this adapter implements it so AutoMusicSource can consult it like any other source.
 */

export interface WebIngestPayload {
  title: string;
  artist?: string;
  album?: string;
  coverUrl?: string | null;
  positionMs?: number;
  durationMs?: number;
  state?: PlaybackState | string;
  source?: string;
  lyricsLrc?: string;
}

export class WebIngestError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "WebIngestError";
  }
}

export interface WebIngestOptions {
  /** Mark the web source stale after this long without a heartbeat. Default 35000 ms. */
  ttlMs?: number;
  now?: () => number;
  /** Optional synced-lyrics provider used when the payload carries no inline lyricsLrc. */
  lyricsProvider?: LyricsProvider | null;
}

const MAX_TEXT = 300;
const MAX_URL = 2048;
const MAX_LRC = 200_000;
const MAX_POSITION_MS = 24 * 60 * 60 * 1000;

function cleanText(value: unknown, max = MAX_TEXT): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim().slice(0, MAX_URL);
  if (!url) return null;
  if (/^https?:\/\//i.test(url) || /^data:image\//i.test(url)) return url;
  if (url.startsWith("//")) return "https:" + url;
  return null;
}

function clampNumber(value: unknown, min: number, max: number): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

function normalizeState(value: unknown): PlaybackState {
  if (typeof value !== "string") return "playing";
  const s = value.trim().toLowerCase();
  if (s === "paused" || s === "pause") return "paused";
  if (s === "stopped" || s === "stop" || s === "ended") return "stopped";
  if (s === "none" || s === "closed" || s === "idle") return "none";
  return "playing";
}

interface IngestRecord {
  track: TrackInfo;
  state: PlaybackState;
  positionMs: number;
  receivedAt: number;
  inlineLines: LrcLine[] | null;
}

export class WebIngestMusicAdapter implements MusicSource {
  readonly id = "web-ingest";
  readonly ttlMs: number;
  private readonly now: () => number;
  private lyricsProvider: LyricsProvider | null;
  private record: IngestRecord | null = null;
  private lastHeartbeatAt: number | null = null;
  private ingestCount = 0;
  private started = false;

  constructor(options: WebIngestOptions = {}) {
    this.ttlMs = options.ttlMs && options.ttlMs > 0 ? options.ttlMs : 35_000;
    this.now = options.now ?? (() => Date.now());
    this.lyricsProvider = options.lyricsProvider ?? null;
  }

  setLyricsProvider(provider: LyricsProvider | null): void {
    this.lyricsProvider = provider;
  }

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.started = false;
  }

  /**
   * Validate and store a heartbeat payload. Throws WebIngestError (statusCode 400)
   * when the payload is not an object or `title` is missing/blank.
   */
  ingest(payload: unknown): PlaybackSnapshot {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new WebIngestError("Payload must be a JSON object");
    }
    const p = payload as Record<string, unknown>;
    const title = cleanText(p.title);
    if (!title) throw new WebIngestError("title is required");

    const now = this.now();
    const artist = cleanText(p.artist) || "Unknown";
    const album = cleanText(p.album);
    const sourceLabel = cleanText(p.source, 60);
    const state = normalizeState(p.state);
    const durationMs = Math.round(clampNumber(p.durationMs, 0, MAX_POSITION_MS) ?? 0);
    let positionMs = Math.round(clampNumber(p.positionMs, 0, MAX_POSITION_MS) ?? -1);

    const id = `web:${title}::${artist}`;
    const previous = this.record;
    const sameTrack = previous !== null && previous.track.id === id;
    if (positionMs < 0) {
      positionMs = sameTrack && previous ? this.extrapolatedPosition(previous, now) : 0;
    }
    if (durationMs > 0) positionMs = Math.min(positionMs, durationMs);

    let inlineLines: LrcLine[] | null = sameTrack && previous ? previous.inlineLines : null;
    if (typeof p.lyricsLrc === "string") {
      const lrc = p.lyricsLrc.slice(0, MAX_LRC);
      inlineLines = lrc.trim() ? parseLrc(lrc) : null;
    }

    const track: TrackInfo = {
      id,
      title,
      artist,
      album,
      coverUrl: cleanUrl(p.coverUrl),
      durationMs,
      source: sourceLabel ? `web:${sourceLabel}` : "web-ingest",
    };

    this.record = { track, state, positionMs, receivedAt: now, inlineLines };
    this.lastHeartbeatAt = now;
    this.ingestCount += 1;
    return this.getSnapshot();
  }

  /** Forget the current web track immediately (e.g. bridge reports the tab closed). */
  clear(): void {
    this.record = null;
    this.lastHeartbeatAt = null;
  }

  isActive(now: number = this.now()): boolean {
    if (!this.record || this.lastHeartbeatAt === null) return false;
    if (now - this.lastHeartbeatAt > this.ttlMs) return false;
    return this.record.state === "playing" || this.record.state === "paused";
  }

  isStale(now: number = this.now()): boolean {
    if (this.lastHeartbeatAt === null) return true;
    return now - this.lastHeartbeatAt > this.ttlMs;
  }

  getSnapshot(): PlaybackSnapshot {
    const now = this.now();
    const record = this.record;
    if (!record || !this.isActive(now)) {
      return { track: null, state: "none", positionMs: 0, updatedAt: now, lyric: emptyLyric() };
    }
    const positionMs = this.extrapolatedPosition(record, now);
    return {
      track: { ...record.track },
      state: record.state,
      positionMs,
      updatedAt: now,
      lyric: this.lyricFor(record, positionMs),
    };
  }

  getStatus(): AdapterStatus {
    const now = this.now();
    const active = this.isActive(now);
    return {
      id: this.id,
      label: "Web player bridge",
      status: active ? "connected" : this.started ? "connecting" : "disconnected",
      detail: active && this.record
        ? `${this.record.track.title} · ${this.ingestCount} updates`
        : this.lastHeartbeatAt === null
          ? "Waiting for browser bridge"
          : "Browser bridge idle (no heartbeat)",
    };
  }

  private extrapolatedPosition(record: IngestRecord, now: number): number {
    let position = record.positionMs;
    if (record.state === "playing") position += Math.max(0, now - record.receivedAt);
    if (record.track.durationMs > 0) position = Math.min(position, record.track.durationMs);
    return Math.max(0, Math.round(position));
  }

  private lyricFor(record: IngestRecord, positionMs: number): LyricSnapshot {
    if (record.inlineLines && record.inlineLines.length > 0) {
      return resolveLyricAt(record.inlineLines, positionMs);
    }
    if (this.lyricsProvider) return this.lyricsProvider.getLyricState(record.track, positionMs);
    return emptyLyric();
  }
}

export { lyricStateFromLrc };
