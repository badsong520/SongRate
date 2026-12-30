import type { AppSettings, LeaderboardEntry } from "../shared/types.js";

export const SECRET_CONNECTION_KEYS = ["bilibiliSessdata", "tiktokApiKey"] as const;

/** Settings backup without secrets, so sharing the file never leaks Bilibili SESSDATA or a TikTok API key. */
export function exportableSettings(settings: AppSettings, version: string): Record<string, unknown> {
  const clone = structuredClone(settings) as unknown as Record<string, unknown>;
  const connections = { ...((clone.connections as Record<string, unknown>) ?? {}) };
  for (const key of SECRET_CONNECTION_KEYS) delete connections[key];
  clone.connections = connections;
  return {
    app: "songrate",
    kind: "settings-backup",
    version,
    exportedAt: new Date().toISOString(),
    settings: clone,
  };
}

export type ImportParseResult =
  | { ok: true; patch: Record<string, unknown> }
  | { ok: false; error: string };

/** Accepts either the wrapped backup file or a bare settings object; strips secrets and unknown top-level keys. */
export function parseSettingsImport(body: unknown): ImportParseResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Settings backup must be a JSON object" };
  }
  const root = body as Record<string, unknown>;
  const source =
    root.settings && typeof root.settings === "object" && !Array.isArray(root.settings)
      ? (root.settings as Record<string, unknown>)
      : root;
  const patch: Record<string, unknown> = {};
  for (const key of ["language", "musicSource", "demoAutoAdvanceSec", "rating", "overlay", "connections"]) {
    if (key in source) patch[key] = source[key];
  }
  if (patch.connections && typeof patch.connections === "object" && !Array.isArray(patch.connections)) {
    const connections = { ...(patch.connections as Record<string, unknown>) };
    for (const key of SECRET_CONNECTION_KEYS) delete connections[key];
    for (const key of Object.keys(connections)) {
      if (connections[key] === "********") delete connections[key];
    }
    patch.connections = connections;
  } else if ("connections" in patch) {
    delete patch.connections;
  }
  for (const key of ["rating", "overlay"]) {
    if (key in patch && (!patch[key] || typeof patch[key] !== "object" || Array.isArray(patch[key]))) delete patch[key];
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, error: "No SongRate settings found in this file" };
  }
  return { ok: true, patch };
}

function csvCell(value: string | number | null): string {
  const text = value === null || value === undefined ? "" : String(value);
  // Guard against spreadsheet formula injection in viewer-influenced titles.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

/** Session song list + ratings as CSV with UTF-8 BOM so Excel on Windows shows Chinese correctly. */
export function sessionSongsToCsv(entries: LeaderboardEntry[]): string {
  const header = ["title", "artist", "average", "votes", "settledAt"];
  const rows = entries
    .filter((entry) => !entry.skipped)
    .map((entry) =>
      [
        csvCell(entry.track.title),
        csvCell(entry.track.artist),
        csvCell(entry.average === null ? "" : Math.round(entry.average * 100) / 100),
        csvCell(entry.voterCount),
        csvCell(entry.lockedAt ? new Date(entry.lockedAt).toISOString() : ""),
      ].join(","),
    );
  return `\uFEFF${[header.join(","), ...rows].join("\r\n")}\r\n`;
}
