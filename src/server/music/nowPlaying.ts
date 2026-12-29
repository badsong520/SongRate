import { emptyLyric, lyricAt, parseLrc, type LyricLine } from "../../shared/lyrics.js";
import type { AdapterStatus, PlaybackSnapshot, TrackInfo } from "../../shared/types.js";
import type { MusicSource } from "./types.js";

export interface NowPlayingQuery {
  player?: {
    hasSong?: boolean;
    isPaused?: boolean;
    seekbarCurrentPosition?: number;
  };
  track?: {
    title?: string;
    author?: string;
    artist?: string;
    album?: string;
    cover?: string;
    duration?: number;
    id?: string | number;
  };
}

export function secondsToMs(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.floor(numeric * 1000);
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "") || "http://127.0.0.1:9863";
}

export function normalizeNowPlayingTrack(raw: NowPlayingQuery["track"] | unknown): TrackInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const track = raw as NonNullable<NowPlayingQuery["track"]>;
  const title = (track.title || "").trim();
  const artist = (track.author || track.artist || "").trim();
  if (!title && !artist) return null;
  const identity = `${title}::${artist}`;
  const rawId = track.id === undefined || track.id === null ? "" : String(track.id).trim();
  return {
    id: rawId || identity,
    title: title || "Unknown",
    artist: artist || "Unknown",
    album: (track.album || "").trim(),
    coverUrl: (track.cover || "").trim() || null,
    durationMs: secondsToMs(track.duration),
    source: "now-playing",
  };
}

export class NowPlayingMusicSource implements MusicSource {
  readonly id = "now-playing";
  private baseUrl: string;
  private snapshot: PlaybackSnapshot = emptySnapshot();
  private lyricLines: LyricLine[] = [];
  private status: AdapterStatus = {
    id: "now-playing",
    label: "Now Playing",
    status: "disconnected",
    detail: "Idle",
  };
  private pollTimer: NodeJS.Timeout | null = null;
  private socket: WebSocket | null = null;
  private stopped = true;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
  }

  setBaseUrl(url: string): void {
    this.baseUrl = normalizeBaseUrl(url);
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.status = { ...this.status, status: "connecting", detail: this.baseUrl };
    await this.pollOnce();
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, 1000);
    this.openSocket();
  }

  stop(): void {
    this.stopped = true;
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.pollTimer = null;
    this.reconnectTimer = null;
    this.socket?.close();
    this.socket = null;
    this.status = { ...this.status, status: "disconnected", detail: "Stopped" };
  }

  getSnapshot(): PlaybackSnapshot {
    return this.snapshot;
  }

  getStatus(): AdapterStatus {
    return this.status;
  }

  private async pollOnce(): Promise<void> {
    const url = `${this.baseUrl}/api/query`;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = (await response.json()) as NowPlayingQuery;
      this.applyQuery(json);
      this.status = {
        ...this.status,
        status: "connected",
        detail: `Polling ${url}`,
      };
    } catch {
      if (this.status.status !== "connected") {
        this.status = {
          ...this.status,
          status: "error",
          detail: `Cannot reach ${url}`,
        };
      }
    }
  }

  applyQuery(json: NowPlayingQuery): void {
    const track = normalizeNowPlayingTrack(json.track);
    const hasSong = json.player?.hasSong !== false && Boolean(track);
    const positionMs = secondsToMs(json.player?.seekbarCurrentPosition ?? 0);
    if (!hasSong || (track && this.snapshot.track && track.id !== this.snapshot.track.id)) {
      this.lyricLines = [];
    }
    this.snapshot = {
      track: hasSong ? track : null,
      state: !hasSong ? "none" : json.player?.isPaused ? "paused" : "playing",
      positionMs,
      updatedAt: Date.now(),
      lyric: hasSong ? lyricAt(this.lyricLines, positionMs) : emptyLyric(),
    };
  }

  private openSocket(): void {
    if (this.stopped) return;
    const wsUrl = this.baseUrl.replace(/^http/, "ws") + "/api/ws/lyric";
    try {
      const socket = new WebSocket(wsUrl);
      this.socket = socket;
      socket.addEventListener("open", () => {
        this.status = { ...this.status, status: "connected", detail: `WS ${wsUrl}` };
      });
      socket.addEventListener("message", (event) => {
        this.handleWsMessage(String(event.data));
      });
      socket.addEventListener("close", () => {
        this.socket = null;
        this.scheduleReconnect();
      });
      socket.addEventListener("error", () => {
        socket.close();
      });
    } catch {
      this.scheduleReconnect();
    }
  }

  handleWsMessage(raw: string): void {
    try {
      const payload = JSON.parse(raw) as { event?: string; data?: unknown };
      if (payload.event === "Track") {
        const track = normalizeNowPlayingTrack(payload.data);
        if (!track || track.id !== this.snapshot.track?.id) this.lyricLines = [];
        this.snapshot = {
          ...this.snapshot,
          track,
          state: track ? (this.snapshot.state === "paused" ? "paused" : "playing") : "none",
          lyric: track ? lyricAt(this.lyricLines, this.snapshot.positionMs) : emptyLyric(),
          updatedAt: Date.now(),
        };
      } else if (payload.event === "Lyric") {
        this.applyLyric(payload.data);
      } else if (payload.event === "PlayerPauseState") {
        const data = payload.data as { isPaused?: boolean; seekbarCurrentPosition?: number };
        const positionMs = secondsToMs(data?.seekbarCurrentPosition ?? this.snapshot.positionMs / 1000);
        this.snapshot = {
          ...this.snapshot,
          state: data?.isPaused ? "paused" : this.snapshot.track ? "playing" : "none",
          positionMs,
          lyric: lyricAt(this.lyricLines, positionMs),
          updatedAt: Date.now(),
        };
      } else if (payload.event === "PlayerProgress") {
        const data = payload.data as { progress?: number };
        // Progress events are milliseconds in now-playing-service.
        const positionMs = Math.max(0, Number(data?.progress) || 0);
        this.snapshot = {
          ...this.snapshot,
          positionMs,
          lyric: lyricAt(this.lyricLines, positionMs),
          updatedAt: Date.now(),
        };
      } else if (payload.event === "PlayerProgressReplay") {
        this.snapshot = {
          ...this.snapshot,
          positionMs: 0,
          lyric: lyricAt(this.lyricLines, 0),
          updatedAt: Date.now(),
        };
      }
    } catch {
      // ignore malformed frames
    }
  }

  applyLyric(raw: unknown): void {
    const data = raw && typeof raw === "object" ? (raw as { lrc?: unknown; hasLyric?: unknown }) : null;
    const lrc = typeof data?.lrc === "string" ? data.lrc : "";
    this.lyricLines = parseLrc(lrc);
    this.snapshot = {
      ...this.snapshot,
      lyric: lyricAt(this.lyricLines, this.snapshot.positionMs),
      updatedAt: Date.now(),
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, 2500);
  }
}

function emptySnapshot(): PlaybackSnapshot {
  return { track: null, state: "none", positionMs: 0, updatedAt: Date.now(), lyric: emptyLyric() };
}
