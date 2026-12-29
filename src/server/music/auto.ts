import type { AdapterStatus, PlaybackSnapshot } from "../../shared/types.js";
import { DemoMusicSource } from "./demo.js";
import { NowPlayingMusicSource } from "./nowPlaying.js";
import { SmtcMusicSource } from "./smtc.js";
import type { MusicSource } from "./types.js";

export type AutoChoice = "now-playing" | "smtc" | "demo";

export async function probeNowPlaying(baseUrl: string): Promise<boolean> {
  const url = `${baseUrl.replace(/\/+$/, "") || "http://127.0.0.1:9863"}/api/query`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(800) });
    return response.ok;
  } catch {
    return false;
  }
}

export async function probeSmtc(source = new SmtcMusicSource()): Promise<boolean> {
  await source.start();
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const status = source.getStatus();
  const snapshot = source.getSnapshot();
  source.stop();
  return status.status === "connected" && Boolean(snapshot.track);
}

export class AutoMusicSource implements MusicSource {
  readonly id = "auto";
  private choice: AutoChoice = "demo";
  private active: MusicSource;
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private switching = false;

  constructor(
    private nowPlayingUrl: string,
    private readonly demo: DemoMusicSource,
  ) {
    this.active = demo;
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
    return this.active.getSnapshot();
  }

  getStatus(): AdapterStatus {
    const inner = this.active.getStatus();
    const label =
      this.choice === "now-playing"
        ? "Auto: Now Playing"
        : this.choice === "smtc"
          ? "Auto: system media"
          : "Auto: demo preview";
    return {
      id: "auto",
      label: "Auto",
      status: this.choice === "demo" ? "connected" : inner.status,
      detail: this.choice === "demo" ? label : `${label} · ${inner.detail}`,
    };
  }

  private async reconcile(): Promise<void> {
    if (this.stopped || this.switching) return;
    this.switching = true;
    try {
      const next = await this.detect();
      if (this.stopped || next === this.choice) {
        if (next === this.choice && this.active.getStatus().status === "disconnected") {
          await this.active.start();
        }
        return;
      }
      await this.active.stop();
      this.choice = next;
      this.active = this.create(next);
      await this.active.start();
    } finally {
      this.switching = false;
    }
  }

  private async detect(): Promise<AutoChoice> {
    if (await probeNowPlaying(this.nowPlayingUrl)) return "now-playing";
    if (await probeSmtc()) return "smtc";
    return "demo";
  }

  private create(choice: AutoChoice): MusicSource {
    if (choice === "now-playing") return new NowPlayingMusicSource(this.nowPlayingUrl);
    if (choice === "smtc") return new SmtcMusicSource();
    return this.demo;
  }
}
