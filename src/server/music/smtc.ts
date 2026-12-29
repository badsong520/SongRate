import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { emptyLyric } from "../../shared/lyrics.js";
import type { AdapterStatus, PlaybackSnapshot, TrackInfo } from "../../shared/types.js";
import type { MusicSource } from "./types.js";

const execFileAsync = promisify(execFile);

const WINDOWS_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $mgr.GetCurrentSession()
if (-not $session) { @{ empty = $true } | ConvertTo-Json -Compress; exit 0 }
$props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$playback = $session.GetPlaybackInfo()
$timeline = $session.GetTimelineProperties()
@{
  title = $props.Title
  artist = $props.Artist
  album = $props.AlbumTitle
  status = $playback.PlaybackStatus.ToString()
  positionMs = [int]$timeline.Position.TotalMilliseconds
  durationMs = [int]$timeline.EndTime.TotalMilliseconds
} | ConvertTo-Json -Compress
`;

export class SmtcMusicSource implements MusicSource {
  readonly id = "smtc";
  private snapshot: PlaybackSnapshot = {
    track: null,
    state: "none",
    positionMs: 0,
    updatedAt: Date.now(),
    lyric: emptyLyric(),
  };
  private status: AdapterStatus = {
    id: "smtc",
    label: "SMTC",
    status: "disconnected",
    detail: "Idle",
  };
  private timer: NodeJS.Timeout | null = null;
  private missingSince: number | null = null;
  /** Tolerate brief media-session dropouts (e.g. player switching sessions) before treating the track as gone. */
  private readonly dropoutGraceMs = 3000;

  start(): void {
    this.status = {
      ...this.status,
      status: "connecting",
      detail: process.platform,
    };
    void this.poll();
    this.timer = setInterval(() => {
      void this.poll();
    }, 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.status = { ...this.status, status: "disconnected", detail: "Stopped" };
  }

  getSnapshot(): PlaybackSnapshot {
    return this.snapshot;
  }

  getStatus(): AdapterStatus {
    return this.status;
  }

  private async poll(): Promise<void> {
    try {
      if (process.platform === "win32") {
        await this.pollWindows();
        return;
      }
      if (process.platform === "linux") {
        await this.pollLinux();
        return;
      }
      if (process.platform === "darwin") {
        await this.pollMac();
        return;
      }
      this.fail("Unsupported platform");
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  private async pollWindows(): Promise<void> {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT],
      { timeout: 4000, windowsHide: true, encoding: "utf8" },
    );
    const data = JSON.parse(stdout.trim() || "{}") as {
      empty?: boolean;
      title?: string;
      artist?: string;
      album?: string;
      status?: string;
      positionMs?: number;
      durationMs?: number;
    };
    if (data.empty || !data.title) {
      this.apply(null, "none", 0);
      this.ok("No active Windows media session");
      return;
    }
    const track: TrackInfo = {
      id: `${data.title}::${data.artist || ""}`,
      title: data.title,
      artist: data.artist || "Unknown",
      album: data.album || "",
      coverUrl: null,
      durationMs: data.durationMs || 0,
      source: "smtc",
    };
    const state =
      data.status === "Playing" ? "playing" : data.status === "Paused" ? "paused" : "stopped";
    this.apply(track, state, data.positionMs || 0);
    this.ok("Windows SMTC");
  }

  private async pollLinux(): Promise<void> {
    try {
      const { stdout } = await execFileAsync(
        "playerctl",
        ["metadata", "--format", "{{title}}\t{{artist}}\t{{album}}\t{{mpris:length}}\t{{status}}"],
        { timeout: 2000 },
      );
      const [title, artist, album, length, status] = stdout.trim().split("\t");
      if (!title) {
        this.apply(null, "none", 0);
        this.ok("playerctl: no track");
        return;
      }
      const durationMs = Number(length) > 0 ? Math.floor(Number(length) / 1000) : 0;
      this.apply(
        {
          id: `${title}::${artist || ""}`,
          title,
          artist: artist || "Unknown",
          album: album || "",
          coverUrl: null,
          durationMs,
          source: "smtc",
        },
        status === "Playing" ? "playing" : status === "Paused" ? "paused" : "stopped",
        0,
      );
      this.ok("Linux MPRIS via playerctl");
    } catch {
      this.fail("SMTC is Windows-only. On Linux install playerctl, or use Now Playing / Demo.");
    }
  }

  private async pollMac(): Promise<void> {
    this.fail("Native SMTC is Windows-only. On macOS use Now Playing Service or Demo mode.");
  }

  private apply(
    track: TrackInfo | null,
    state: PlaybackSnapshot["state"],
    positionMs: number,
  ): void {
    const now = Date.now();
    if (!track && this.snapshot.track) {
      if (this.missingSince === null) this.missingSince = now;
      if (now - this.missingSince < this.dropoutGraceMs) {
        // Brief dropout: keep showing the last known track instead of ending it.
        return;
      }
    }
    if (track) this.missingSince = null;
    this.snapshot = { track, state, positionMs, updatedAt: now, lyric: emptyLyric() };
  }

  private ok(detail: string): void {
    this.status = { ...this.status, status: "connected", detail };
  }

  private fail(detail: string): void {
    this.status = { ...this.status, status: "error", detail };
  }
}
