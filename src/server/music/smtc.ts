import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { emptyLyric } from "../../shared/lyrics.js";
import type { AdapterStatus, PlaybackSnapshot, PlaybackState, TrackInfo } from "../../shared/types.js";
import type { MusicSource } from "./types.js";

const execFileAsync = promisify(execFile);

/**
 * Enumerates every Windows SMTC session (not just the focused one) so SongRate can
 * prefer real music apps over browser video sessions.
 */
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
$current = $mgr.GetCurrentSession()
$currentId = ''
if ($current) { $currentId = [string]$current.SourceAppUserModelId }
$list = @()
foreach ($session in $mgr.GetSessions()) {
  try {
    $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $playback = $session.GetPlaybackInfo()
    $timeline = $session.GetTimelineProperties()
    $appId = [string]$session.SourceAppUserModelId
    $list += @{
      appId = $appId
      title = $props.Title
      artist = $props.Artist
      album = $props.AlbumTitle
      status = $playback.PlaybackStatus.ToString()
      positionMs = [int]$timeline.Position.TotalMilliseconds
      durationMs = [int]$timeline.EndTime.TotalMilliseconds
      isCurrent = ($appId -eq $currentId)
    }
  } catch {}
}
ConvertTo-Json -Compress -InputObject @{ sessions = @($list) }
`;

export interface SmtcSessionInfo {
  appId?: string;
  title?: string;
  artist?: string;
  album?: string;
  status?: string;
  positionMs?: number;
  durationMs?: number;
  isCurrent?: boolean;
}

export interface SmtcSelectionOptions {
  /** Default true: ignore browser media sessions (e.g. a Bilibili video tab) when a music app exists or at all. */
  ignoreBrowsers?: boolean;
  /** Optional substring of the app id to always prefer, e.g. "CloudMusic" or "Spotify". */
  preferredApp?: string;
}

export type SmtcAppKind = "music" | "browser" | "other";

const MUSIC_APP_PATTERNS = [
  "cloudmusic",
  "netease",
  "qqmusic",
  "spotify",
  "applemusic",
  "appleinc.applemusic",
  "apple music",
  "kugou",
  "kuwo",
  "foobar",
  "musicbee",
  "lxmusic",
  "lx-music",
  "lx_music",
  "yesplaymusic",
  "potplayer",
  "aimp",
];

const BROWSER_PATTERNS = ["chrome", "msedge", "microsoftedge", "edge", "firefox", "brave", "opera", "vivaldi", "chromium", "360se", "qqbrowser"];

export function classifySmtcApp(appId: string | undefined): SmtcAppKind {
  const id = (appId || "").toLowerCase();
  if (!id) return "other";
  if (MUSIC_APP_PATTERNS.some((p) => id.includes(p))) return "music";
  if (BROWSER_PATTERNS.some((p) => id.includes(p))) return "browser";
  return "other";
}

function isPlaying(session: SmtcSessionInfo): boolean {
  return session.status === "Playing";
}

/**
 * Picks the session SongRate should follow.
 * Order: preferred app > music apps > other apps > browsers (unless ignored) ;
 * within a tier, playing sessions and the system "current" session win.
 */
export function selectSmtcSession(
  sessions: SmtcSessionInfo[],
  options: SmtcSelectionOptions = {},
): SmtcSessionInfo | null {
  const ignoreBrowsers = options.ignoreBrowsers !== false;
  const preferred = (options.preferredApp || "").trim().toLowerCase();
  const usable = sessions.filter((s) => s && typeof s.title === "string" && s.title.trim());
  if (usable.length === 0) return null;

  const score = (s: SmtcSessionInfo): number => {
    const kind = classifySmtcApp(s.appId);
    let value = 0;
    if (preferred && (s.appId || "").toLowerCase().includes(preferred)) value += 1000;
    if (kind === "music") value += 100;
    else if (kind === "other") value += 40;
    else value += ignoreBrowsers && !(preferred && (s.appId || "").toLowerCase().includes(preferred)) ? -1000 : 10;
    if (isPlaying(s)) value += 20;
    if (s.isCurrent) value += 5;
    return value;
  };

  let best: SmtcSessionInfo | null = null;
  let bestScore = -Infinity;
  for (const s of usable) {
    const value = score(s);
    if (value > bestScore) {
      bestScore = value;
      best = s;
    }
  }
  if (!best || bestScore < 0) return null;
  return best;
}

/** Accepts the new multi-session payload and the legacy single-session payload. */
export function parseSmtcPayload(raw: unknown): SmtcSessionInfo[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as { sessions?: unknown; empty?: boolean } & SmtcSessionInfo;
  if (Array.isArray(obj.sessions)) return obj.sessions.filter((s): s is SmtcSessionInfo => Boolean(s) && typeof s === "object");
  if (obj.sessions && typeof obj.sessions === "object") return [obj.sessions as SmtcSessionInfo];
  if (obj.empty) return [];
  if (typeof obj.title === "string") return [{ ...obj, isCurrent: true }];
  return [];
}

/**
 * Smooth local playback position.
 *
 * Windows players (NetEase / QQ Music in particular) often report a position that only
 * updates occasionally. The overlay extrapolates from updatedAt, so re-stamping updatedAt
 * on every poll with a stagnant position made the progress rail jump back every second.
 * This tracker keeps an anchor (position + wall time) and only re-anchors on a real
 * position change / seek, freezes on pause and resets on track change.
 */
export class PositionInterpolator {
  private trackId: string | null = null;
  private state: PlaybackState = "none";
  private anchorPos = 0;
  private anchorAt = 0;
  private lastReported: number | null = null;
  private stagnantReports = 0;
  private frozenPos = 0;
  /** Reported positions within this tolerance are treated as "the same" report. */
  private readonly sameToleranceMs = 400;

  reset(): void {
    this.trackId = null;
    this.state = "none";
    this.anchorPos = 0;
    this.anchorAt = 0;
    this.lastReported = null;
    this.stagnantReports = 0;
    this.frozenPos = 0;
  }

  update(trackId: string, state: PlaybackState, reportedMs: number, now: number): void {
    const reported = Number.isFinite(reportedMs) && reportedMs > 0 ? reportedMs : 0;
    if (this.trackId !== trackId) {
      this.trackId = trackId;
      this.state = state;
      this.anchorPos = reported;
      this.anchorAt = now;
      this.frozenPos = reported;
      this.lastReported = reported;
      this.stagnantReports = 0;
      return;
    }

    const previousState = this.state;
    const estimated = this.estimate(now);
    const changed = this.lastReported === null || Math.abs(reported - this.lastReported) > this.sameToleranceMs;
    this.lastReported = reported;

    if (state === "playing") {
      if (previousState !== "playing") {
        // Resume: trust the reported position if the player provides one, else continue from the frozen spot.
        const resumeFrom = reported > 0 ? reported : this.frozenPos;
        this.anchorPos = resumeFrom;
        this.anchorAt = now;
        this.stagnantReports = 0;
      } else if (changed) {
        // Real progress update or seek: snap to the reported position.
        this.anchorPos = reported;
        this.anchorAt = now;
        this.stagnantReports = 0;
      } else {
        this.stagnantReports += 1;
        // Keep extrapolating from the anchor. Guard against players that never report position
        // and players that are "playing" but stuck: nothing else to do, the anchor keeps moving.
      }
      this.state = state;
      return;
    }

    // Paused / stopped: freeze.
    if (previousState === "playing") {
      // If the player reported a fresh position on pause, use it; otherwise freeze the estimate.
      this.frozenPos = changed && reported > 0 ? reported : estimated;
    } else if (changed && reported > 0) {
      this.frozenPos = reported;
    }
    this.state = state;
    this.anchorPos = this.frozenPos;
    this.anchorAt = now;
  }

  private estimate(now: number): number {
    if (this.state !== "playing") return this.frozenPos;
    return Math.max(0, this.anchorPos + Math.max(0, now - this.anchorAt));
  }

  read(now: number, durationMs = 0): { positionMs: number; updatedAt: number } {
    if (this.state !== "playing") {
      return { positionMs: Math.round(this.frozenPos), updatedAt: now };
    }
    let position = this.estimate(now);
    if (durationMs > 0) position = Math.min(position, durationMs);
    // updatedAt is "now" and positionMs is the interpolated position at "now",
    // so the overlay's own extrapolation (now - updatedAt) adds nothing and never jumps back.
    return { positionMs: Math.round(position), updatedAt: now };
  }

  get stagnantCount(): number {
    return this.stagnantReports;
  }
}

export interface SmtcMusicSourceOptions {
  getSelection?: () => SmtcSelectionOptions;
  now?: () => number;
}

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
  private polling = false;
  private missingSince: number | null = null;
  /** Tolerate brief media-session dropouts (e.g. player switching sessions) before treating the track as gone. */
  private readonly dropoutGraceMs = 3000;
  private readonly interpolator = new PositionInterpolator();
  private readonly getSelection: () => SmtcSelectionOptions;
  private readonly now: () => number;
  private durationMs = 0;

  constructor(options: SmtcMusicSourceOptions = {}) {
    this.getSelection = options.getSelection ?? (() => ({ ignoreBrowsers: true }));
    this.now = options.now ?? (() => Date.now());
  }

  start(): void {
    this.status = {
      ...this.status,
      status: "connecting",
      detail: process.platform,
    };
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      void this.poll();
    }, 1000);
    void this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.status = { ...this.status, status: "disconnected", detail: "Stopped" };
  }

  getSnapshot(): PlaybackSnapshot {
    if (!this.snapshot.track) return this.snapshot;
    const smooth = this.interpolator.read(this.now(), this.durationMs);
    return { ...this.snapshot, positionMs: smooth.positionMs, updatedAt: smooth.updatedAt };
  }

  getStatus(): AdapterStatus {
    return this.status;
  }

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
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
      if (!this.timer) return;
      this.fail("Unsupported platform");
    } catch (error) {
      if (!this.timer) return;
      this.fail(error instanceof Error ? error.message : String(error));
    } finally {
      this.polling = false;
    }
  }

  /** Applies a chosen session; exposed for tests. */
  applySession(session: SmtcSessionInfo | null): void {
    if (!session || !session.title) {
      this.apply(null, "none", 0);
      return;
    }
    const track: TrackInfo = {
      id: `${session.title}::${session.artist || ""}`,
      title: session.title,
      artist: session.artist || "Unknown",
      album: session.album || "",
      coverUrl: null,
      durationMs: session.durationMs || 0,
      source: "smtc",
    };
    const state: PlaybackState =
      session.status === "Playing" ? "playing" : session.status === "Paused" ? "paused" : "stopped";
    this.apply(track, state, session.positionMs || 0);
  }

  private async pollWindows(): Promise<void> {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT],
      { timeout: 4000, windowsHide: true, encoding: "utf8" },
    );
    const sessions = parseSmtcPayload(JSON.parse(stdout.trim() || "{}"));
    const chosen = selectSmtcSession(sessions, this.getSelection());
    if (!chosen) {
      this.apply(null, "none", 0);
      const ignoredBrowser = sessions.some((s) => s.title && classifySmtcApp(s.appId) === "browser");
      this.ok(ignoredBrowser ? "Only browser media sessions (ignored)" : "No active Windows media session");
      return;
    }
    this.applySession(chosen);
    this.ok(`Windows SMTC · ${chosen.appId || "unknown app"}`);
  }

  private async pollLinux(): Promise<void> {
    try {
      const { stdout } = await execFileAsync(
        "playerctl",
        ["metadata", "--format", "{{title}}\t{{artist}}\t{{album}}\t{{mpris:length}}\t{{status}}"],
        { timeout: 2000 },
      );
      if (!this.timer) return;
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
    const now = this.now();
    if (!track && this.snapshot.track && this.snapshot.state === "paused") {
      const duration = this.snapshot.track.durationMs || 0;
      const nearEnd = duration > 0 && this.snapshot.positionMs >= duration - 3000;
      if (!nearEnd) {
        // Paused mid-song: some players drop the media session while paused.
        // Keep the paused track (and its rating) until it resumes or a different song appears.
        return;
      }
    }
    if (!track && this.snapshot.track) {
      if (this.missingSince === null) this.missingSince = now;
      if (now - this.missingSince < this.dropoutGraceMs) {
        // Brief dropout: keep showing the last known track instead of ending it.
        return;
      }
    }
    if (track) this.missingSince = null;
    if (!track) this.interpolator.reset();
    else this.interpolator.update(track.id, state, positionMs, now);
    this.durationMs = track?.durationMs || 0;
    const smooth = this.interpolator.read(now, this.durationMs);
    this.snapshot = {
      track,
      state,
      positionMs: track ? smooth.positionMs : 0,
      updatedAt: now,
      lyric: emptyLyric(),
    };
  }

  private ok(detail: string): void {
    this.status = { ...this.status, status: "connected", detail };
  }

  private fail(detail: string): void {
    this.status = { ...this.status, status: "error", detail };
  }
}
