import { lyricFromLrc } from "../../shared/lyrics.js";
import type { AdapterStatus, PlaybackSnapshot, TrackInfo } from "../../shared/types.js";
import { svgCoverDataUrl } from "./covers.js";
import { DEMO_LYRICS } from "./demoLyrics.js";
import type { MusicSource } from "./types.js";

const DEMO_TRACKS: Array<Omit<TrackInfo, "coverUrl" | "source" | "id"> & { id: string; noCover?: boolean }> = [
  { id: "demo-1", title: "夜航星", artist: "不才 / 三体", album: "我的三体之章北海传", durationMs: 246000 },
  { id: "demo-2", title: "起风了", artist: "买辣椒也用券", album: "起风了", durationMs: 325000 },
  { id: "demo-3", title: "Blinding Lights (Live at After Hours World Tour Extended Mix)", artist: "The Weeknd", album: "After Hours", durationMs: 200000 },
  { id: "demo-4", title: "海阔天空", artist: "Beyond", album: "乐与怒", durationMs: 326000 },
  { id: "demo-5", title: "Lemon", artist: "米津玄師", album: "Lemon", durationMs: 256000 },
  { id: "demo-6", title: "孤勇者", artist: "陈奕迅", album: "孤勇者", durationMs: 256000, noCover: true },
];

function toTrack(index: number): TrackInfo {
  const item = DEMO_TRACKS[index % DEMO_TRACKS.length]!;
  return {
    id: item.id,
    title: item.title,
    artist: item.artist,
    album: item.album,
    durationMs: item.durationMs,
    source: "demo",
    coverUrl: item.noCover ? null : svgCoverDataUrl(item.title, item.artist, index),
  };
}

export class DemoMusicSource implements MusicSource {
  readonly id = "demo";
  private index = 0;
  private state: PlaybackSnapshot["state"] = "playing";
  private positionMs = 0;
  private startedAt = Date.now();
  private autoAdvanceSec = 0;
  private timer: NodeJS.Timeout | null = null;
  private onChange: (() => void) | null = null;

  setAutoAdvance(seconds: number): void {
    this.autoAdvanceSec = Math.max(0, seconds);
    this.restartTimer();
  }

  setOnChange(listener: (() => void) | null): void {
    this.onChange = listener;
  }

  start(): void {
    this.startedAt = Date.now();
    this.state = "playing";
    this.restartTimer();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  next(): void {
    this.index = (this.index + 1) % DEMO_TRACKS.length;
    this.positionMs = 0;
    this.startedAt = Date.now();
    this.state = "playing";
    this.onChange?.();
  }

  previous(): void {
    this.index = (this.index - 1 + DEMO_TRACKS.length) % DEMO_TRACKS.length;
    this.positionMs = 0;
    this.startedAt = Date.now();
    this.state = "playing";
    this.onChange?.();
  }

  togglePause(): void {
    if (this.state === "playing") {
      this.positionMs = this.currentPosition();
      this.state = "paused";
    } else {
      this.startedAt = Date.now();
      this.state = "playing";
    }
    this.onChange?.();
  }

  getSnapshot(): PlaybackSnapshot {
    const track = toTrack(this.index);
    const positionMs = this.currentPosition();
    return {
      track,
      state: this.state,
      positionMs,
      updatedAt: Date.now(),
      lyric: lyricFromLrc(DEMO_LYRICS[track.id], positionMs),
    };
  }

  getStatus(): AdapterStatus {
    return {
      id: "demo",
      label: "Demo",
      status: "connected",
      detail: "Built-in mock track simulator",
    };
  }

  private currentPosition(): number {
    const position = this.state !== "playing"
      ? this.positionMs
      : this.positionMs + (Date.now() - this.startedAt);
    if (this.autoAdvanceSec === 0) {
      const duration = DEMO_TRACKS[this.index % DEMO_TRACKS.length]!.durationMs;
      return Math.min(Math.max(0, position), Math.max(0, duration));
    }
    return position;
  }

  private restartTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.autoAdvanceSec <= 0) return;
    this.timer = setInterval(() => {
      if (this.state === "playing") this.next();
    }, this.autoAdvanceSec * 1000);
  }
}
