import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { backupCorruptFile, readJsonFileWithBackup } from "./corruptBackup.js";
import { dirname } from "node:path";
import type { LeaderboardEntry, TrackInfo } from "../shared/types.js";

function isTrack(value: unknown): value is TrackInfo {
  if (!value || typeof value !== "object") return false;
  const track = value as Record<string, unknown>;
  return typeof track.title === "string" && typeof track.artist === "string";
}

export function sanitizeLeaderboard(raw: unknown): LeaderboardEntry[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { entries?: unknown }).entries)
      ? (raw as { entries: unknown[] }).entries
      : [];
  const out: LeaderboardEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    if (!isTrack(entry.track)) continue;
    if (entry.skipped === true) continue;
    const voterCount = Number(entry.voterCount);
    if (!Number.isFinite(voterCount) || voterCount < 1) continue;
    const average = entry.average === null || entry.average === undefined ? null : Number(entry.average);
    const track = entry.track as TrackInfo;
    out.push({
      rank: 0,
      sessionId: typeof entry.sessionId === "string" ? entry.sessionId : "restored-" + (out.length + 1),
      track: {
        id: typeof track.id === "string" ? track.id : track.title + "::" + track.artist,
        title: track.title,
        artist: track.artist,
        album: typeof track.album === "string" ? track.album : "",
        coverUrl: typeof track.coverUrl === "string" ? track.coverUrl : null,
        durationMs: Number(track.durationMs) || 0,
        source: typeof track.source === "string" ? track.source : "unknown",
      },
      average: average !== null && Number.isFinite(average) ? average : null,
      voterCount,
      distribution: Array.isArray(entry.distribution) ? (entry.distribution as LeaderboardEntry["distribution"]) : [],
      lockedAt: Number(entry.lockedAt) || 0,
      skipped: false,
    });
  }
  return out;
}

/** Persists the session leaderboard next to settings.json using temp file + rename. */
export class LeaderboardStore {
  constructor(readonly filePath: string) {}

  load(): LeaderboardEntry[] {
    const loaded = readJsonFileWithBackup(this.filePath);
    if (loaded.status !== "ok") return [];
    const raw = loaded.value;
    const shaped =
      Array.isArray(raw) ||
      (Boolean(raw) && typeof raw === "object" && Array.isArray((raw as { entries?: unknown }).entries));
    if (!shaped) {
      backupCorruptFile(this.filePath, new Error("leaderboard JSON is not an entries list"));
      return [];
    }
    return sanitizeLeaderboard(raw);
  }

  save(entries: LeaderboardEntry[]): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmpPath = this.filePath + "." + process.pid + ".tmp";
      writeFileSync(tmpPath, JSON.stringify({ version: 1, savedAt: Date.now(), entries }, null, 2));
      renameSync(tmpPath, this.filePath);
    } catch {
      // Persistence failure must not break live rating.
    }
  }
}
