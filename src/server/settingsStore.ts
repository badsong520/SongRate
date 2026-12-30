import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { normalizeAppearance } from "../shared/appearance.js";
import { isDistributionMode, resolveDistributionMode } from "../shared/distribution.js";
import { normalizeModulePositions } from "../shared/modulePositions.js";
import { normalizeOverlayStyle } from "../shared/overlayUrl.js";
import { normalizeRatingIndicator, normalizeRatingLayout, normalizeRatingStyle } from "../shared/ratingStyle.js";
import { DEFAULT_SETTINGS, type AppSettings } from "../shared/types.js";

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function mergeSettings(base: AppSettings, patch: unknown): AppSettings {
  if (!isObject(patch)) return structuredClone(base);
  const next = structuredClone(base);
  const previousPositions = normalizeModulePositions(base.overlay.modulePositions);
  const previousAppearance = normalizeAppearance(base.overlay.appearance);
  const previousRatingStyle = base.overlay.ratingStyle;
  const previousRatingIndicator = base.overlay.ratingIndicator;
  const previousRatingLineShowMeta = base.overlay.ratingLineShowMeta;
  if (patch.language === "zh" || patch.language === "en") next.language = patch.language;
  if (
    patch.musicSource === "auto" ||
    patch.musicSource === "demo" ||
    patch.musicSource === "now-playing" ||
    patch.musicSource === "smtc"
  ) {
    next.musicSource = patch.musicSource;
  }
  if (typeof patch.demoAutoAdvanceSec === "number") {
    next.demoAutoAdvanceSec = Math.max(0, patch.demoAutoAdvanceSec);
  }
  if (isObject(patch.rating)) Object.assign(next.rating, patch.rating);
  if (isObject(patch.overlay)) Object.assign(next.overlay, patch.overlay);
  if (isObject(patch.connections)) Object.assign(next.connections, patch.connections);
  next.connections = normalizeConnections(next.connections, base.connections);
  next.rating.ratingDurationSec = clamp(next.rating.ratingDurationSec, 5, 600);
  next.rating.minPlayDurationSec = clamp(next.rating.minPlayDurationSec, 0, 600);
  const settlementRaw =
    isObject(patch.rating) && typeof patch.rating.settlementDurationSec === "number"
      ? patch.rating.settlementDurationSec
      : isObject(patch.rating) && typeof patch.rating.finalDisplaySec === "number"
        ? patch.rating.finalDisplaySec
        : (next.rating.settlementDurationSec ?? next.rating.finalDisplaySec);
  next.rating.settlementDurationSec = clamp(Number(settlementRaw), 5, 60);
  next.rating.finalDisplaySec = next.rating.settlementDurationSec;
  next.overlay.scale = clamp(Number(next.overlay.scale), 0.6, 1.3);
  next.overlay.opacity = clamp(Number(next.overlay.opacity), 0, 0.85);
  next.overlay.marqueeSpeed = clamp(Number(next.overlay.marqueeSpeed), 12, 80);
  const style = normalizeOverlayStyle(String(next.overlay.style || next.overlay.theme || ""));
  next.overlay.style = style ?? DEFAULT_SETTINGS.overlay.style;
  next.overlay.showCover = next.overlay.showCover !== false;
  next.overlay.coverSpin = next.overlay.coverSpin === true;
  next.overlay.nowPlayingExpanded = next.overlay.nowPlayingExpanded !== false;
  next.overlay.showTitle = next.overlay.showTitle !== false;
  next.overlay.showLyrics = next.overlay.showLyrics !== false;
  next.overlay.marquee = next.overlay.marquee !== false;
  next.overlay.brightSceneFallback = next.overlay.brightSceneFallback === true;
  next.overlay.showNowPlaying = next.overlay.showNowPlaying !== false;
  next.overlay.showRating = next.overlay.showRating !== false;
  const overlayPatch = isObject(patch.overlay) ? patch.overlay : null;
  if (overlayPatch && typeof overlayPatch.showLeaderboard === "boolean") {
    next.overlay.showLeaderboard = overlayPatch.showLeaderboard;
  } else if (overlayPatch && typeof overlayPatch.showTicker === "boolean") {
    next.overlay.showLeaderboard = overlayPatch.showTicker;
  } else if (typeof next.overlay.showLeaderboard !== "boolean") {
    next.overlay.showLeaderboard = next.overlay.showTicker !== false;
  }
  next.overlay.showTicker = next.overlay.showLeaderboard;
  next.overlay.leaderboardMaxItems = clamp(Number(next.overlay.leaderboardMaxItems ?? 5), 1, 10);
  next.overlay.leaderboardAutoPeek = next.overlay.leaderboardAutoPeek === true;
  next.overlay.leaderboardPeekSec = clamp(Number(next.overlay.leaderboardPeekSec ?? 5), 2, 15);
  if (overlayPatch && (isDistributionMode(overlayPatch.distributionMode) || overlayPatch.distributionMode === "bars")) {
    next.overlay.distributionMode = resolveDistributionMode(overlayPatch.distributionMode, overlayPatch.showDistribution);
  } else if (overlayPatch && typeof overlayPatch.showDistribution === "boolean") {
    next.overlay.distributionMode = overlayPatch.showDistribution ? "curve" : "off";
  } else {
    next.overlay.distributionMode = resolveDistributionMode(
      next.overlay.distributionMode,
      next.overlay.showDistribution,
      DEFAULT_SETTINGS.overlay.distributionMode,
    );
  }
  next.overlay.showDistribution = next.overlay.distributionMode !== "off";
  next.overlay.ratingLayout = normalizeRatingLayout(
    next.overlay.ratingLayout,
    normalizeRatingLayout(base.overlay.ratingLayout),
  );
  next.overlay.ratingStyle = normalizeRatingStyle(
    next.overlay.ratingStyle,
    normalizeRatingStyle(previousRatingStyle),
  );
  next.overlay.ratingIndicator = normalizeRatingIndicator(
    next.overlay.ratingIndicator,
    normalizeRatingIndicator(previousRatingIndicator),
  );
  next.overlay.ratingLineShowMeta =
    typeof next.overlay.ratingLineShowMeta === "boolean"
      ? next.overlay.ratingLineShowMeta
      : previousRatingLineShowMeta !== false;
  next.overlay.modulePositions = normalizeModulePositions(
    overlayPatch && "modulePositions" in overlayPatch ? overlayPatch.modulePositions : previousPositions,
    previousPositions,
  );
  next.overlay.appearance = normalizeAppearance(
    overlayPatch && "appearance" in overlayPatch
      ? { ...previousAppearance, ...(isObject(overlayPatch.appearance) ? overlayPatch.appearance : {}) }
      : previousAppearance,
    previousAppearance,
  );
  if (next.rating.scoreStep !== 0.5) next.rating.scoreStep = 1;
  next.rating.ratingTimingMode = normalizeRatingTimingMode(
    next.rating.ratingTimingMode,
    normalizeRatingTimingMode(base.rating.ratingTimingMode),
  );
  next.rating.scoreTriggerMode = normalizeScoreTriggerMode(
    next.rating.scoreTriggerMode,
    normalizeScoreTriggerMode(base.rating.scoreTriggerMode),
  );
  next.rating.switchCooldownSec = normalizeSwitchCooldownSec(
    next.rating.switchCooldownSec,
    normalizeSwitchCooldownSec(base.rating.switchCooldownSec),
  );
  return next;
}

/** Strictly accepts "during-song" | "after-song"; anything else keeps the fallback (default "during-song"). */
export function normalizeRatingTimingMode(
  value: unknown,
  fallback: "during-song" | "after-song" = "during-song",
): "during-song" | "after-song" {
  if (value === "during-song" || value === "after-song") return value;
  return fallback === "during-song" ? "during-song" : "after-song";
}

/** Strictly accepts "any-number" | "prefix"; anything else keeps the fallback (default "any-number"). */
export function normalizeScoreTriggerMode(
  value: unknown,
  fallback: "any-number" | "prefix" = "any-number",
): "any-number" | "prefix" {
  if (value === "any-number" || value === "prefix") return value;
  return fallback === "prefix" ? "prefix" : "any-number";
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}


const CONNECTION_STRING_KEYS = [
  "twitchChannel",
  "bilibiliRoomId",
  "bilibiliSessdata",
  "tiktokUsername",
  "tiktokApiKey",
  "douyinWsUrl",
  "douyinRoomId",
  "nowPlayingUrl",
] as const;

/** Keep every connection field a string so null/objects from PUT /api/settings cannot crash startup. */
function normalizeConnections(
  connections: AppSettings["connections"],
  previous: AppSettings["connections"],
): AppSettings["connections"] {
  const next = { ...connections };
  for (const key of CONNECTION_STRING_KEYS) {
    if (typeof next[key] === "string") continue;
    const fallback = typeof previous[key] === "string" ? previous[key] : DEFAULT_SETTINGS.connections[key];
    next[key] = fallback;
  }
  // SMTC music-app lock: boolean defaults to true; preferred app is a trimmed string.
  next.smtcIgnoreBrowsers =
    typeof next.smtcIgnoreBrowsers === "boolean"
      ? next.smtcIgnoreBrowsers
      : typeof previous.smtcIgnoreBrowsers === "boolean"
        ? previous.smtcIgnoreBrowsers
        : true;
  next.smtcPreferredApp =
    typeof next.smtcPreferredApp === "string"
      ? next.smtcPreferredApp.trim().slice(0, 120)
      : typeof previous.smtcPreferredApp === "string"
        ? previous.smtcPreferredApp
        : "";
  return next;
}

export class SettingsStore {
  private settings: AppSettings;
  private filePath: string;
  private saveTimer: NodeJS.Timeout | null = null;
  private readonly debounceMs: number;

  constructor(filePath = join(process.cwd(), "data", "settings.json"), debounceMs = 300) {
    this.filePath = filePath;
    this.debounceMs = debounceMs;
    this.settings = this.load();
  }

  get(): AppSettings {
    return structuredClone(this.settings);
  }

  update(patch: unknown): AppSettings {
    this.settings = mergeSettings(this.settings, patch);
    this.scheduleSave();
    return this.get();
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.save();
  }

  private load(): AppSettings {
    try {
      const raw = JSON.parse(readFileSync(this.filePath, "utf8")) as unknown;
      return mergeSettings(DEFAULT_SETTINGS, raw);
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save();
    }, this.debounceMs);
  }

  private save(): void {
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      writeFileSync(tmpPath, JSON.stringify(this.settings, null, 2));
      renameSync(tmpPath, this.filePath);
    } catch (error) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // ignore temp cleanup error
      }
      console.warn(
        `[SongRate] Failed to save settings to ${this.filePath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/** Integer seconds 0..15; missing/invalid values keep the fallback (default 5). */
export function normalizeSwitchCooldownSec(value: unknown, fallback = 5): number {
  const safeFallback = Number.isFinite(fallback) ? Math.min(15, Math.max(0, Math.round(fallback))) : 5;
  if (value === undefined || value === null || value === "") return safeFallback;
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(num)) return safeFallback;
  return Math.min(15, Math.max(0, Math.round(num)));
}
