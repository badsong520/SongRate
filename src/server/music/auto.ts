import type { AdapterStatus, PlaybackSnapshot } from "../../shared/types.js";
import { DemoMusicSource } from "./demo.js";
import { IdleMusicSource } from "./idle.js";
import type { LyricsProvider } from "./lyricsProvider.js";
import { NowPlayingMusicSource } from "./nowPlaying.js";
import { SmtcMusicSource, type SmtcSelectionOptions } from "./smtc.js";
import type { MusicSource } from "./types.js";
import type { WebIngestMusicAdapter } from "./webIngest.js";

export type AutoChoice = "web-ingest" | "now-playing" | "smtc" | "demo" | "idle";

export interface AutoMusicSourceExtras {
  /** Browser bridge (QQ / NetEase web players). Checked first while it has a fresh heartbeat. */
  webIngest?: WebIngestMusicAdapter | null;
  /** Synced-lyrics lookup used to fill in lyrics that the active source cannot provide (e.g. Windows SMTC). */
  lyricsProvider?: LyricsProvider | null;
  /** Live SMTC session selection preferences (music-app priority / ignore browsers). */
  getSmtcSelection?: () => SmtcSelectionOptions;
}


export async function probeNowPlaying(baseUrl: string): Promise<boolean> {
  const url = (baseUrl.replace(/\/+$/, "") || "http://127.0.0.1:9863") + "/api/query";
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(800) });
    return response.ok;
  } catch {
    return false;
  }
}

export async function probeSmtc(source?: SmtcMusicSource): Promise<boolean> {
  source ??= new SmtcMusicSource();
  await source.start();
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const status = source.getStatus();
  const snapshot = source.getSnapshot();
  source.stop();
  return status.status === "connected" && Boolean(snapshot.track);
}

export class AutoMusicSource implements MusicSource {
  readonly id = "auto";
  private choice: AutoChoice;
  private active: MusicSource;
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private switching = false;

  /**
   * @param allowDemoFallback when false (production default) auto-detect never falls back to
   * demo preview tracks; it stays idle with "Waiting for music player" instead.
   */
  constructor(
    private nowPlayingUrl: string,
    private readonly demo: DemoMusicSource,
    private readonly allowDemoFallback = true,
    private readonly extras: AutoMusicSourceExtras = {},
  ) {
    this.choice = allowDemoFallback ? "demo" : "idle";
    this.active = allowDemoFallback ? demo : new IdleMusicSource();
  }

  setNowPlayingUrl(url: string): void {
    this.nowPlayingUrl = url;
  }

  usingDemo(): boolean {
    return this.choice === "demo";
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.reconcile();
    this.timer = setInterval(() => {
      void this.reconcile();
    }, 4000);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.active.stop();
  }

  getSnapshot(): PlaybackSnapshot {
    const webIngest = this.extras.webIngest;
    // Prefer a fresh browser-bridge heartbeat immediately, without waiting for the next reconcile.
    const snapshot =
      webIngest && webIngest.isActive()
        ? webIngest.getSnapshot()
        : this.choice === "web-ingest"
          ? this.fallbackSnapshot()
          : this.active.getSnapshot();
    return this.enrichLyrics(snapshot);
  }

  private fallbackSnapshot(): PlaybackSnapshot {
    // The bridge went stale but reconcile has not switched yet: never surface the stale web track.
    if (this.active === this.extras.webIngest) {
      return { track: null, state: "none", positionMs: 0, updatedAt: Date.now(), lyric: { currentLine: null, nextLine: null, hasLyric: false } };
    }
    return this.active.getSnapshot();
  }

  private enrichLyrics(snapshot: PlaybackSnapshot): PlaybackSnapshot {
    const provider = this.extras.lyricsProvider;
    if (!provider || !snapshot.track || snapshot.lyric?.hasLyric) return snapshot;
    // Non-blocking: returns cached lyrics or kicks off a background lookup and returns empty for now.
    const lyric = provider.getLyricState(snapshot.track, snapshot.positionMs);
    return lyric.hasLyric ? { ...snapshot, lyric } : snapshot;
  }

  getStatus(): AdapterStatus {
    const webIngest = this.extras.webIngest;
    if (webIngest && webIngest.isActive()) {
      const inner = webIngest.getStatus();
      return { id: "auto", label: "Auto", status: inner.status, detail: "Auto: web player bridge · " + inner.detail };
    }
    if (this.choice === "idle") return this.active.getStatus();
    const inner = this.active.getStatus();
    const label =
      this.choice === "web-ingest"
        ? "Auto: web player bridge"
        : this.choice === "now-playing"
        ? "Auto: Now Playing"
        : this.choice === "smtc"
          ? "Auto: system media"
          : "Auto: demo preview";
    return {
      id: "auto",
      label: "Auto",
      status: this.choice === "demo" ? "connected" : inner.status,
      detail: this.choice === "demo" ? label : label + " · " + inner.detail,
    };
  }

  private async reconcile(): Promise<void> {
    if (this.stopped || this.switching) return;
    this.switching = true;
    try {
      const next = await this.detect();
      if (this.stopped) return;
      if (next === this.choice) {
        if (next === this.choice && this.active.getStatus().status === "disconnected" && next !== "idle" && next !== "web-ingest") {
          await this.active.start();
        }
        return;
      }
      if (this.active.id !== "web-ingest") await this.active.stop();
      this.choice = next;
      this.active = this.create(next);
      await this.active.start();
    } finally {
      this.switching = false;
    }
  }

  private async detect(): Promise<AutoChoice> {
    if (this.extras.webIngest?.isActive()) return "web-ingest";
    if (await probeNowPlaying(this.nowPlayingUrl)) return "now-playing";
    // Keep an already-active system media source while it still reports a track
    // (SmtcMusicSource holds the last track across brief 2-3s session dropouts).
    if (this.choice === "smtc" && this.active.getSnapshot().track) return "smtc";
    if (await probeSmtc(new SmtcMusicSource({ getSelection: this.extras.getSmtcSelection }))) return "smtc";
    return this.allowDemoFallback ? "demo" : "idle";
  }

  private create(choice: AutoChoice): MusicSource {
    if (choice === "web-ingest" && this.extras.webIngest) return this.extras.webIngest;
    if (choice === "now-playing") return new NowPlayingMusicSource(this.nowPlayingUrl);
    if (choice === "smtc") return new SmtcMusicSource({ getSelection: this.extras.getSmtcSelection });
    if (choice === "idle") return new IdleMusicSource();
    return this.demo;
  }
}
