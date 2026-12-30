import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LyricSnapshot, TrackInfo } from "../../shared/types.js";

/**
 * Synced-lyrics provider for music sources that do not ship lyrics themselves
 * (Windows SMTC in particular reports hasLyric: false).
 *
 * - parseLrc / resolveLyricAt: pure helpers for standard synced LRC.
 * - LyricsProvider: LRCLIB lookup (get -> search fallback) with a local disk cache,
 *   negative caching, in-flight dedupe and a non-blocking synchronous read path.
 */

/** Same shape as the overlay's LyricSnapshot. */
export type LyricState = LyricSnapshot;

export interface LrcLine {
  timeMs: number;
  text: string;
}

export function emptyLyricState(): LyricState {
  return { currentLine: null, nextLine: null, hasLyric: false };
}

// [mm:ss], [mm:ss.x], [mm:ss.xx], [mm:ss.xxx] and the colon fraction variant [mm:ss:xx].
const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
// Metadata tags such as [ti:], [ar:], [al:], [by:], [offset:], [re:], [ve:], [length:].
const META_TAG = /^\[[a-zA-Z#][^\]:]*:/;
// Word-level (enhanced LRC) timing tags like <00:12.34>.
const WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\s*\]/i;

function fractionToMs(fraction: string | undefined): number {
  if (!fraction) return 0;
  if (fraction.length === 1) return Number(fraction) * 100;
  if (fraction.length === 2) return Number(fraction) * 10;
  return Number(fraction);
}

/** Parse standard synced LRC text into a timeline sorted by time. */
export function parseLrc(lrcText: string | null | undefined): LrcLine[] {
  if (!lrcText || typeof lrcText !== "string") return [];
  const rawLines = lrcText.replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n");
  let offsetMs = 0;
  for (const raw of rawLines) {
    const m = OFFSET_TAG.exec(raw.trim());
    // Positive offset means lyrics should appear earlier.
    if (m) offsetMs = Number(m[1]) || 0;
  }
  const lines: LrcLine[] = [];
  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line || META_TAG.test(line)) continue;
    const stamps: number[] = [];
    TIME_TAG.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TIME_TAG.exec(line))) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      stamps.push(minutes * 60_000 + seconds * 1000 + fractionToMs(match[3]));
    }
    if (stamps.length === 0) continue;
    const text = line.replace(TIME_TAG, "").replace(WORD_TAG, "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    for (const timeMs of stamps) lines.push({ timeMs: Math.max(0, timeMs - offsetMs), text });
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Resolve the lyric shown at a playback position.
 * Empty timeline -> hasLyric false with null lines (overlay hides the lyric row, no blank gap).
 * Before the first timestamp -> currentLine null, nextLine = first line, hasLyric true.
 */
export function resolveLyricAt(lines: LrcLine[], positionMs: number): LyricState {
  if (!lines || lines.length === 0) return emptyLyricState();
  const pos = Number.isFinite(positionMs) ? positionMs : 0;
  // Binary search: last line with timeMs <= pos.
  let lo = 0;
  let hi = lines.length - 1;
  let index = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.timeMs <= pos) {
      index = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (index < 0) {
    return { currentLine: null, nextLine: lines[0]!.text, hasLyric: true };
  }
  const next = lines[index + 1] ?? null;
  return { currentLine: lines[index]!.text, nextLine: next ? next.text : null, hasLyric: true };
}

export function lyricStateFromLrc(lrc: string | null | undefined, positionMs: number): LyricState {
  return resolveLyricAt(parseLrc(lrc), positionMs);
}


/**
 * Strip decorations that stop lyrics databases from matching a song:
 * "(Live)", "(Official Video)", "[Official MV]", "【官方MV】", "（纯享版）", "feat. X", "ft. X" ...
 * Returns the original (trimmed) title when cleaning would leave nothing.
 */
export function cleanLyricsTitle(title: string): string {
  const original = (title || "").trim();
  if (!original) return "";
  let s = original.normalize("NFKC");
  const keyword =
    /(live|official|\bmv\b|\bpv\b|video|audio|lyrics?|visuali[sz]er|remaster(?:ed)?|version|ver\.|edit|hd|4k|mv版|官方|完整版|纯享|现场|歌词|字幕|高清|超清|动态|伴奏|翻自|cover|主题曲|片尾曲|片头曲|插曲|op|ed)/i;
  // Bracketed segments that contain a decoration keyword.
  s = s.replace(/[\(\[]([^\)\]]*)[\)\]]/g, (m, inner: string) => (keyword.test(inner) ? " " : m));
  s = s.replace(/【([^】]*)】/g, (m, inner: string) => (keyword.test(inner) ? " " : m));
  s = s.replace(/「([^」]*)」/g, (m, inner: string) => (keyword.test(inner) ? " " : m));
  // Trailing "feat." / "ft." / "featuring" credits, with or without brackets.
  s = s.replace(/\s*[\(\[]?\s*\b(?:feat\.?|ft\.?|featuring)\s+[^\)\]]*[\)\]]?\s*$/i, "");
  s = s.replace(/\s+[-–—|]\s+(?:official\s+)?(?:music\s+)?(?:video|mv|audio|lyrics?)\s*$/i, "");
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/[-–—|·]\s*$/, "").trim();
  return s || original;
}

export function lyricCacheKey(title: string, artist: string, durationMs: number): string {
  const norm = (s: string) => (s || "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const seconds = Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs / 1000) : 0;
  return `${norm(title)}|${norm(artist)}|${seconds}`;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface LyricsProviderOptions {
  /** Directory that holds lyrics-cache.json (same folder as settings.json). */
  dataDir?: string;
  /** Explicit cache file path; overrides dataDir. Omit both for memory-only cache. */
  cachePath?: string;
  fetchImpl?: FetchLike;
  /** Abort timeout for the whole lookup (get + search). Default 5000 ms. */
  timeoutMs?: number;
  maxEntries?: number;
  /** TTL for "no synced lyrics found" entries. Default 7 days. */
  negativeTtlMs?: number;
  /** Cooldown after a network error / timeout before retrying. Default 60 s. */
  errorCooldownMs?: number;
  baseUrl?: string;
  userAgent?: string;
  now?: () => number;
  /** NetEase Cloud Music fallback when LRCLIB has no synced lyrics. Default true. */
  neteaseFallback?: boolean;
  neteaseBaseUrl?: string;
  /** Strict timeout for the NetEase fallback. Default 3500 ms. */
  neteaseTimeoutMs?: number;
}

interface CacheEntry {
  /** Synced LRC text, or null for a confirmed miss. */
  lrc: string | null;
  fetchedAt: number;
  lastUsedAt: number;
}

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

type LookupOutcome = { kind: "found"; lrc: string } | { kind: "missing" } | { kind: "error" };

export class LyricsProvider {
  readonly cachePath: string | null;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxEntries: number;
  private readonly negativeTtlMs: number;
  private readonly errorCooldownMs: number;
  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly now: () => number;
  private readonly neteaseFallback: boolean;
  private readonly neteaseBaseUrl: string;
  private readonly neteaseTimeoutMs: number;

  private readonly cache = new Map<string, CacheEntry>();
  private readonly parsed = new Map<string, LrcLine[]>();
  private readonly inflight = new Map<string, Promise<LookupOutcome>>();
  private readonly errorUntil = new Map<string, number>();
  private loaded = false;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(options: LyricsProviderOptions = {}) {
    this.cachePath = options.cachePath ?? (options.dataDir ? join(options.dataDir, "lyrics-cache.json") : null);
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.maxEntries = Math.max(1, options.maxEntries ?? 300);
    this.negativeTtlMs = options.negativeTtlMs ?? 7 * 24 * 60 * 60 * 1000;
    this.errorCooldownMs = options.errorCooldownMs ?? 60_000;
    this.baseUrl = (options.baseUrl ?? "https://lrclib.net").replace(/\/+$/, "");
    this.userAgent = options.userAgent ?? "SongRate (https://github.com/badsong520/SongRate)";
    this.now = options.now ?? (() => Date.now());
    this.neteaseFallback = options.neteaseFallback !== false;
    this.neteaseBaseUrl = (options.neteaseBaseUrl ?? "https://music.163.com").replace(/\/+$/, "");
    this.neteaseTimeoutMs = options.neteaseTimeoutMs ?? 3500;
  }

  /**
   * Non-blocking synchronous lookup. Returns the lyric state from cache when available;
   * on a cache miss it starts a background fetch and returns an empty lyric state until ready.
   */
  getLyricState(track: TrackInfo | null | undefined, positionMs: number): LyricState {
    if (!track || !track.title || !track.title.trim()) return emptyLyricState();
    this.ensureLoaded();
    const key = lyricCacheKey(track.title, track.artist, track.durationMs);
    const entry = this.cache.get(key);
    const now = this.now();
    if (entry) {
      if (entry.lrc !== null) {
        entry.lastUsedAt = now;
        return resolveLyricAt(this.linesFor(key, entry.lrc), positionMs);
      }
      if (now - entry.fetchedAt < this.negativeTtlMs) {
        entry.lastUsedAt = now;
        return emptyLyricState();
      }
      this.cache.delete(key);
    }
    const cooldown = this.errorUntil.get(key);
    if (cooldown !== undefined && now < cooldown) return emptyLyricState();
    void this.fetchTrack(track);
    return emptyLyricState();
  }

  /** True when the track has a cached result (positive, or negative still within TTL). */
  hasCached(track: TrackInfo): boolean {
    this.ensureLoaded();
    const entry = this.cache.get(lyricCacheKey(track.title, track.artist, track.durationMs));
    if (!entry) return false;
    return entry.lrc !== null || this.now() - entry.fetchedAt < this.negativeTtlMs;
  }

  /** Awaitable lookup (used by background fetch; also handy for tests / manual refresh). */
  async fetchTrack(track: TrackInfo): Promise<LookupOutcome> {
    this.ensureLoaded();
    const key = lyricCacheKey(track.title, track.artist, track.durationMs);
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const task = this.lookup(track)
      .then((outcome) => {
        const now = this.now();
        if (outcome.kind === "found") {
          this.put(key, { lrc: outcome.lrc, fetchedAt: now, lastUsedAt: now });
          this.errorUntil.delete(key);
        } else if (outcome.kind === "missing") {
          this.put(key, { lrc: null, fetchedAt: now, lastUsedAt: now });
          this.errorUntil.delete(key);
        } else {
          this.errorUntil.set(key, now + this.errorCooldownMs);
        }
        return outcome;
      })
      .catch((): LookupOutcome => {
        this.errorUntil.set(key, this.now() + this.errorCooldownMs);
        return { kind: "error" };
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, task);
    return task;
  }

  /** Resolves when all background lookups have settled. */
  async whenIdle(): Promise<void> {
    while (this.inflight.size > 0) {
      await Promise.allSettled([...this.inflight.values()]);
    }
  }

  cacheSize(): number {
    this.ensureLoaded();
    return this.cache.size;
  }

  /** Flush pending cache writes to disk (call on shutdown). */
  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.writeCache();
  }

  private linesFor(key: string, lrc: string): LrcLine[] {
    let lines = this.parsed.get(key);
    if (!lines) {
      lines = parseLrc(lrc);
      this.parsed.set(key, lines);
    }
    return lines;
  }

  private put(key: string, entry: CacheEntry): void {
    this.cache.set(key, entry);
    this.parsed.delete(key);
    if (this.cache.size > this.maxEntries) {
      const ordered = [...this.cache.entries()].sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt);
      for (const [oldKey] of ordered.slice(0, this.cache.size - this.maxEntries)) {
        this.cache.delete(oldKey);
        this.parsed.delete(oldKey);
      }
    }
    this.scheduleSave();
  }

  private async lookup(track: TrackInfo): Promise<LookupOutcome> {
    const original = track.title.trim();
    const cleaned = cleanLyricsTitle(original);
    const artist = (track.artist || "").trim();
    const durationSec = track.durationMs > 0 ? Math.round(track.durationMs / 1000) : 0;

    // Query the cleaned title first, then the original title if it differs.
    const titles = cleaned && cleaned !== original ? [cleaned, original] : [original];
    let sawError = false;
    for (const title of titles) {
      const outcome = await this.lookupLrclib(title, artist, track.album, durationSec);
      if (outcome.kind === "found") return outcome;
      if (outcome.kind === "error") sawError = true;
    }

    // Only fall back when LRCLIB answered and confirmed a miss; a network error keeps the retry cooldown behavior.
    if (this.neteaseFallback && !sawError) {
      const netease = await this.lookupNetease(cleaned || original, artist, durationSec);
      if (netease.kind === "found") return netease;
      if (netease.kind === "error") sawError = true;
    }
    // A transient failure must not be negative-cached as a confirmed miss.
    return sawError ? { kind: "error" } : { kind: "missing" };
  }

  private async lookupLrclib(
    title: string,
    artist: string,
    album: string,
    durationSec: number,
  ): Promise<LookupOutcome> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      // 1) Exact signature lookup.
      const getParams = new URLSearchParams({ track_name: title });
      if (artist && artist !== "Unknown") getParams.set("artist_name", artist);
      if (album) getParams.set("album_name", album);
      if (durationSec > 0) getParams.set("duration", String(durationSec));
      const exact = await this.requestJson(`${this.baseUrl}/api/get?${getParams.toString()}`, controller.signal);
      if (exact.kind === "error") return { kind: "error" };
      if (exact.kind === "ok") {
        const lrc = syncedOf(exact.data as LrclibRecord);
        if (lrc) return { kind: "found", lrc };
      }

      // 2) Fallback search.
      const searchParams = new URLSearchParams({ track_name: title });
      if (artist && artist !== "Unknown") searchParams.set("artist_name", artist);
      const search = await this.requestJson(`${this.baseUrl}/api/search?${searchParams.toString()}`, controller.signal);
      // A transient search failure (429/5xx/network/timeout) is not a confirmed miss.
      // Only a successful search response with no synced match may be negative-cached.
      if (search.kind === "error") return { kind: "error" };
      if (search.kind === "ok" && Array.isArray(search.data)) {
        const best = pickBest(search.data as LrclibRecord[], title, artist, durationSec);
        const lrc = best ? syncedOf(best) : null;
        if (lrc) return { kind: "found", lrc };
      }
      return { kind: "missing" };
    } catch {
      return { kind: "error" };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * NetEase Cloud Music public search + lyric endpoints, used only when LRCLIB misses.
   * Strict timeout, silent degradation on any failure.
   */
  private async lookupNetease(title: string, artist: string, durationSec: number): Promise<LookupOutcome> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.neteaseTimeoutMs);
    try {
      const query = artist && artist !== "Unknown" ? `${title} ${artist}` : title;
      const params = new URLSearchParams({ s: query, type: "1", limit: "8", offset: "0" });
      const search = await this.requestJson(
        `${this.neteaseBaseUrl}/api/cloudsearch/pc?${params.toString()}`,
        controller.signal,
        { Referer: "https://music.163.com/" },
      );
      if (search.kind === "error") return { kind: "error" };
      const songs =
        search.kind === "ok" ? (search.data as { result?: { songs?: NeteaseSong[] } } | null)?.result?.songs : undefined;
      if (!Array.isArray(songs) || songs.length === 0) return { kind: "missing" };
      const best = pickBestNetease(songs, title, artist, durationSec);
      if (!best?.id) return { kind: "missing" };
      const lyric = await this.requestJson(
        `${this.neteaseBaseUrl}/api/song/lyric?id=${encodeURIComponent(String(best.id))}&lv=1&kv=1&tv=-1`,
        controller.signal,
        { Referer: "https://music.163.com/" },
      );
      if (lyric.kind === "error") return { kind: "error" };
      const lrc = lyric.kind === "ok" ? (lyric.data as { lrc?: { lyric?: unknown } } | null)?.lrc?.lyric : undefined;
      if (typeof lrc === "string" && parseLrc(lrc).length > 0) return { kind: "found", lrc };
      return { kind: "missing" };
    } catch {
      return { kind: "error" };
    } finally {
      clearTimeout(timer);
    }
  }

  private async requestJson(
    url: string,
    signal: AbortSignal,
    extraHeaders: Record<string, string> = {},
  ): Promise<{ kind: "ok"; data: unknown } | { kind: "notfound" } | { kind: "error" }> {
    try {
      const response = await this.fetchImpl(url, {
        signal,
        headers: { Accept: "application/json", "User-Agent": this.userAgent, ...extraHeaders },
      });
      if (response.status === 404) return { kind: "notfound" };
      if (!response.ok) return { kind: "error" };
      return { kind: "ok", data: await response.json() };
    } catch {
      return { kind: "error" };
    }
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.cachePath) return;
    try {
      const raw = JSON.parse(readFileSync(this.cachePath, "utf8")) as { entries?: Record<string, unknown> };
      const entries = raw && typeof raw === "object" && raw.entries && typeof raw.entries === "object" ? raw.entries : {};
      for (const [key, value] of Object.entries(entries)) {
        if (!value || typeof value !== "object") continue;
        const e = value as Partial<CacheEntry>;
        if (e.lrc !== null && typeof e.lrc !== "string") continue;
        this.cache.set(key, {
          lrc: e.lrc ?? null,
          fetchedAt: Number(e.fetchedAt) || 0,
          lastUsedAt: Number(e.lastUsedAt) || Number(e.fetchedAt) || 0,
        });
      }
      if (this.cache.size > this.maxEntries) {
        const ordered = [...this.cache.entries()].sort((a, b) => b[1].lastUsedAt - a[1].lastUsedAt);
        this.cache.clear();
        for (const [k, v] of ordered.slice(0, this.maxEntries)) this.cache.set(k, v);
      }
    } catch {
      // Missing or corrupt cache: start empty.
    }
  }

  private scheduleSave(): void {
    if (!this.cachePath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeCache();
    }, 250);
    this.saveTimer.unref?.();
  }

  private writeCache(): void {
    if (!this.cachePath) return;
    try {
      mkdirSync(dirname(this.cachePath), { recursive: true });
      const entries: Record<string, CacheEntry> = {};
      for (const [k, v] of this.cache) entries[k] = v;
      const tmpPath = `${this.cachePath}.${process.pid}.tmp`;
      writeFileSync(tmpPath, JSON.stringify({ version: 1, savedAt: this.now(), entries }));
      renameSync(tmpPath, this.cachePath);
    } catch {
      // Cache persistence failure must never break playback.
    }
  }
}

function syncedOf(record: LrclibRecord | null | undefined): string | null {
  if (!record || typeof record !== "object" || record.instrumental) return null;
  const lrc = typeof record.syncedLyrics === "string" ? record.syncedLyrics.trim() : "";
  if (!lrc) return null;
  return parseLrc(lrc).length > 0 ? lrc : null;
}

function normText(s: string | undefined): string {
  return (s || "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

function pickBest(records: LrclibRecord[], title: string, artist: string, durationSec: number): LrclibRecord | null {
  const wantTitle = normText(title);
  const wantArtist = normText(artist);
  let best: LrclibRecord | null = null;
  let bestScore = -Infinity;
  for (const r of records) {
    if (!r || typeof r !== "object" || !syncedOf(r)) continue;
    const t = normText(r.trackName);
    const a = normText(r.artistName);
    let score = 0;
    if (t === wantTitle) score += 4;
    else if (t && wantTitle && (t.includes(wantTitle) || wantTitle.includes(t))) score += 2;
    else continue;
    if (wantArtist && wantArtist !== "unknown") {
      if (a === wantArtist) score += 3;
      else if (a && (a.includes(wantArtist) || wantArtist.includes(a))) score += 1;
    }
    if (durationSec > 0 && Number.isFinite(r.duration)) {
      const diff = Math.abs(Number(r.duration) - durationSec);
      if (diff <= 2) score += 3;
      else if (diff <= 5) score += 1;
      else if (diff > 15) score -= 3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

interface NeteaseSong {
  id?: number | string;
  name?: string;
  ar?: { name?: string }[];
  artists?: { name?: string }[];
  dt?: number;
  duration?: number;
}

function pickBestNetease(songs: NeteaseSong[], title: string, artist: string, durationSec: number): NeteaseSong | null {
  const wantTitle = normText(cleanLyricsTitle(title));
  const wantArtist = normText(artist);
  let best: NeteaseSong | null = null;
  let bestScore = -Infinity;
  for (const song of songs) {
    if (!song || typeof song !== "object" || !song.id) continue;
    const t = normText(cleanLyricsTitle(song.name || ""));
    const names = (song.ar || song.artists || []).map((a) => normText(a?.name)).filter(Boolean);
    let score = 0;
    if (t === wantTitle) score += 4;
    else if (t && wantTitle && (t.includes(wantTitle) || wantTitle.includes(t))) score += 2;
    else continue;
    if (wantArtist && wantArtist !== "unknown") {
      if (names.some((a) => a === wantArtist)) score += 3;
      else if (names.some((a) => a.includes(wantArtist) || wantArtist.includes(a))) score += 1;
      else score -= 2;
    }
    const dur = Number(song.dt ?? song.duration ?? 0) / 1000;
    if (durationSec > 0 && dur > 0) {
      const diff = Math.abs(dur - durationSec);
      if (diff <= 2) score += 3;
      else if (diff <= 5) score += 1;
      else if (diff > 15) score -= 3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = song;
    }
  }
  return bestScore >= 2 ? best : null;
}
