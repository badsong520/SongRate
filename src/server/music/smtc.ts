import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { emptyLyric } from "../../shared/lyrics.js";
import type { AdapterStatus, PlaybackSnapshot, TrackInfo } from "../../shared/types.js";
import type { MusicSource } from "./types.js";

const execFileAsync = promisify(execFile);

// Enumerate every active media session (not just the system "current" one) so a
// dedicated music app can be preferred over a browser tab that grabbed focus.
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
$currentId = if ($current) { [string]$current.SourceAppUserModelId } else { "" }
$sessions = @($mgr.GetSessions())
if ($sessions.Count -eq 0 -and $current) { $sessions = @($current) }
$list = @()
foreach ($session in $sessions) {
  if (-not $session) { continue }
  try {
    $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $playback = $session.GetPlaybackInfo()
    $timeline = $session.GetTimelineProperties()
    $appId = [string]$session.SourceAppUserModelId
    $list += @{
      appId = $appId
      isCurrent = ($current -and $appId -eq $currentId)
      title = $props.Title
      artist = $props.Artist
      album = $props.AlbumTitle
      status = $playback.PlaybackStatus.ToString()
      positionMs = [int]$timeline.Position.TotalMilliseconds
      durationMs = [int]$timeline.EndTime.TotalMilliseconds
    }
  } catch { }
}
@{ sessions = @($list) } | ConvertTo-Json -Compress -Depth 4
`;

export interface SmtcSessionInfo {
  appId: string;
  isCurrent: boolean;
  title: string;
  artist: string;
  album: string;
  status: string;
  positionMs: number;
  durationMs: number;
}

export interface SmtcSelectionOptions {
  /** Ignore browser media sessions (Bilibili / YouTube tabs). Default true. */
  ignoreBrowsers?: boolean;
  /** Optional case-insensitive substring of the app id to lock onto, e.g. "CloudMusic". */
  preferredApp?: string;
}

/** Dedicated music players, matched case-insensitively against SourceAppUserModelId. */
export const SMTC_MUSIC_APP_PATTERNS = [
  "cloudmusic",
  "netease",
  "orpheus",
  "qqmusic",
  "spotify",
  "applemusic",
  "appleinc.applemusic",
  "kugou",
  "kuwo",
  "foobar2000",
  "musicbee",
  "lxmusic",
  "lx-music",
  "yesplaymusic",
  "potplayer",
  "aimp",
] as const;

export const SMTC_BROWSER_PATTERNS = [
  "chrome",
  "msedge",
  "edge",
  "firefox",
  "brave",
  "opera",
  "vivaldi",
  "360se",
] as const;

export type SmtcAppKind = "music" | "browser" | "other";

export function classifySmtcApp(appId: string): SmtcAppKind {
  const id = (appId || "").toLowerCase();
  if (SMTC_MUSIC_APP_PATTERNS.some((p) => id.includes(p))) return "music";
  if (SMTC_BROWSER_PATTERNS.some((p) => id.includes(p))) return "browser";
  return "other";
}

function normalizeSession(raw: unknown): SmtcSessionInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
  return {
    appId: typeof r.appId === "string" ? r.appId : "",
    isCurrent: r.isCurrent === true,
    title: typeof r.title === "string" ? r.title : "",
    artist: typeof r.artist === "string" ? r.artist : "",
    album: typeof r.album === "string" ? r.album : "",
    status: typeof r.status === "string" ? r.status : "",
    positionMs: Math.max(0, num(r.positionMs)),
    durationMs: Math.max(0, num(r.durationMs)),
  };
}

/** Parse the PowerShell JSON. Accepts the new { sessions: [...] } shape and the legacy single-session shape. */
export function parseSmtcSessions(stdout: string): SmtcSessionInfo[] {
  let data: unknown;
  try {
    data = JSON.parse((stdout || "").trim() || "{}");
  } catch {
    return [];
  }
  if (!data || typeof data !== "object") return [];
  const obj = data as Record<string, unknown>;
  if (obj.empty === true) return [];
  let list: unknown[];
  if (Array.isArray(obj.sessions)) list = obj.sessions;
  else if (obj.sessions && typeof obj.sessions === "object") list = [obj.sessions];
  else if (Array.isArray(data)) list = data;
  else list = [obj];
  return list.map(normalizeSession).filter((s): s is SmtcSessionInfo => s !== null);
}

/**
 * Choose which media session to follow.
 * Order: user-locked app > playing dedicated music app > paused dedicated music app >
 * other non-browser apps > (browsers, only when not ignored). Ties prefer the system current session.
 */
export function selectSmtcSession(
  sessions: SmtcSessionInfo[],
  options: SmtcSelectionOptions = {},
): SmtcSessionInfo | null {
  const withTitle = sessions.filter((s) => s.title && s.title.trim());
  if (withTitle.length === 0) return null;
  const ignoreBrowsers = options.ignoreBrowsers !== false;
  const preferred = (options.preferredApp || "").trim().toLowerCase();

  const rank = (s: SmtcSessionInfo): number => {
    const playing = s.status === "Playing";
    const paused = s.status === "Paused";
    if (preferred && s.appId.toLowerCase().includes(preferred)) return playing ? 600 : paused ? 550 : 500;
    const kind = classifySmtcApp(s.appId);
    if (kind === "music") return playing ? 400 : paused ? 350 : 300;
    if (kind === "browser") {
      if (ignoreBrowsers) return -1;
      return playing ? 150 : paused ? 120 : 100;
    }
    return playing ? 250 : paused ? 220 : 200;
  };

  let best: SmtcSessionInfo | null = null;
  let bestRank = -1;
  for (const s of withTitle) {
    const r = rank(s);
    if (r < 0) continue;
    if (r > bestRank || (r === bestRank && s.isCurrent && best && !best.isCurrent)) {
      best = s;
      bestRank = r;
    }
  }
  return best;
}

export interface PositionInterpState {
  trackId: string;
  /** Last raw position reported by the player, in seconds. */
  reportedSec: number;
  /** Wall-clock ms when reportedSec was first observed (anchor for interpolation). */
  anchorAt: number;
  /** Position we last output, in seconds. */
  outputSec: number;
  playing: boolean;
}

export interface PositionSample {
  trackId: string;
  positionSec: number;
  durationSec: number;
  playing: boolean;
  now: number;
}

const SAME_POSITION_EPSILON_SEC = 0.05;

/**
 * Smooth local position interpolation.
 * - Track change: reset to the reported position.
 * - Player reports a new position: snap to it.
 * - Playing but the reported position is unchanged since the last poll (stagnant):
 *   advance by elapsed wall-clock time, clamped to duration.
 * - Paused / stopped: freeze (snap to a newly reported seek position).
 */
export function interpolatePositionSec(
  prev: PositionInterpState | null,
  sample: PositionSample,
): { positionSec: number; state: PositionInterpState } {
  const reported = Number.isFinite(sample.positionSec) ? Math.max(0, sample.positionSec) : 0;
  const clamp = (v: number) =>
    sample.durationSec > 0 ? Math.min(v, sample.durationSec) : v;
  const reset = (playing: boolean) => ({
    positionSec: clamp(reported),
    state: { trackId: sample.trackId, reportedSec: reported, anchorAt: sample.now, outputSec: clamp(reported), playing },
  });

  if (!prev || prev.trackId !== sample.trackId) return reset(sample.playing);

  const changed = Math.abs(reported - prev.reportedSec) > SAME_POSITION_EPSILON_SEC;

  if (!sample.playing) {
    const out = changed ? reported : prev.outputSec;
    return {
      positionSec: clamp(out),
      state: { ...prev, reportedSec: changed ? reported : prev.reportedSec, anchorAt: sample.now, outputSec: clamp(out), playing: false },
    };
  }

  if (changed || !prev.playing) {
    // Real new position, or just resumed: snap and restart the anchor.
    const out = changed ? reported : prev.outputSec;
    return {
      positionSec: clamp(out),
      state: { ...prev, reportedSec: changed ? reported : prev.reportedSec, anchorAt: sample.now, outputSec: clamp(out), playing: true },
    };
  }

  const elapsedSec = Math.max(0, (sample.now - prev.anchorAt) / 1000);
  const out = clamp(reported + elapsedSec);
  return {
    positionSec: out,
    state: { ...prev, outputSec: out, playing: true },
  };
}

export interface SmtcMusicSourceOptions {
  /** Live settings lookup so dashboard changes apply on the next poll. */
  getSelectionOptions?: () => SmtcSelectionOptions;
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
  private readonly getSelectionOptions: () => SmtcSelectionOptions;
  private readonly now: () => number;
  private interp: PositionInterpState | null = null;
  /** Raw reported position (ms) of the current snapshot, before interpolation. */
  private reportedPositionMs = 0;
  selectedAppId = "";

  constructor(options: SmtcMusicSourceOptions = {}) {
    this.getSelectionOptions = options.getSelectionOptions ?? (() => ({}));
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
    const snap = this.snapshot;
    if (!snap.track || !this.interp) return snap;
    const result = interpolatePositionSec(this.interp, {
      trackId: snap.track.id,
      positionSec: this.reportedPositionMs / 1000,
      durationSec: (snap.track.durationMs || 0) / 1000,
      playing: snap.state === "playing",
      now: this.now(),
    });
    this.interp = result.state;
    return { ...snap, positionMs: Math.round(result.positionSec * 1000) };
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

  private async pollWindows(): Promise<void> {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT],
      { timeout: 4000, windowsHide: true, encoding: "utf8" },
    );
    if (!this.timer) return;
    const sessions = parseSmtcSessions(stdout);
    const data = selectSmtcSession(sessions, this.getSelectionOptions());
    if (!data || !data.title) {
      this.apply(null, "none", 0);
      this.selectedAppId = "";
      this.ok(
        sessions.length > 0
          ? "Windows SMTC: only ignored media sessions (browser)"
          : "No active Windows media session",
      );
      return;
    }
    this.selectedAppId = data.appId;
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
    this.ok(data.appId ? `Windows SMTC · ${data.appId}` : "Windows SMTC");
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
    const now = Date.now();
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
    this.reportedPositionMs = positionMs;
    if (!track) {
      this.interp = null;
    } else {
      const result = interpolatePositionSec(this.interp, {
        trackId: track.id,
        positionSec: positionMs / 1000,
        durationSec: (track.durationMs || 0) / 1000,
        playing: state === "playing",
        now,
      });
      this.interp = result.state;
    }
    this.snapshot = { track, state, positionMs, updatedAt: now, lyric: emptyLyric() };
  }

  private ok(detail: string): void {
    this.status = { ...this.status, status: "connected", detail };
  }

  private fail(detail: string): void {
    this.status = { ...this.status, status: "error", detail };
  }
}
