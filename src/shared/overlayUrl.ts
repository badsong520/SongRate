import { resolveDistributionMode } from "./distribution.js";
import { normalizeRatingIndicator, normalizeRatingLayout, normalizeRatingStyle } from "./ratingStyle.js";
import type { Language, OverlaySettings } from "./types.js";

export function normalizeOverlayStyle(value: string | null | undefined): OverlaySettings["style"] | null {
  if (value === "frameless" || value === "light-frost" || value === "dark-glass") return value;
  if (value === "minimal-light") return "light-frost";
  if (value === "neon") return "dark-glass";
  return null;
}

export function buildOverlaySearch(
  overlay: OverlaySettings,
  extra?: Record<string, string>,
  language?: Language,
): string {
  const params = new URLSearchParams({
    style: overlay.style,
    theme: overlay.style,
    position: overlay.position,
    scale: String(overlay.scale),
    opacity: String(overlay.opacity),
    nowPlaying: overlay.showNowPlaying ? "1" : "0",
    rating: overlay.showRating ? "1" : "0",
    ticker: overlay.showTicker ? "1" : "0",
    leaderboard: "0",
    leaderboardMax: String(overlay.leaderboardMaxItems ?? 5),
    showCover: overlay.showCover ? "true" : "false",
    coverSpin: overlay.coverSpin ? "true" : "false",
    nowPlayingExpanded: overlay.nowPlayingExpanded === false ? "false" : "true",
    showDistribution: resolveDistributionMode(overlay.distributionMode, overlay.showDistribution) !== "off" ? "true" : "false",
    distributionMode: resolveDistributionMode(overlay.distributionMode, overlay.showDistribution),
    ratingLayout: normalizeRatingLayout(overlay.ratingLayout),
    ratingStyle: normalizeRatingStyle(overlay.ratingStyle),
    ratingIndicator: normalizeRatingIndicator(overlay.ratingIndicator),
    ratingLineMeta: overlay.ratingLineShowMeta === false ? "false" : "true",
    idleReturnSec: String(overlay.ratingIdleReturnSec ?? 7),
    showTitle: overlay.showTitle ? "true" : "false",
    showLyrics: overlay.showLyrics ? "true" : "false",
    marquee: overlay.marquee ? "true" : "false",
    marqueeSpeed: String(overlay.marqueeSpeed),
    ...(language ? { lang: language } : {}),
    ...extra,
  });
  return params.toString();
}

export function buildOverlayUrl(
  overlay: OverlaySettings,
  origin = "http://127.0.0.1:8787",
  language?: Language,
): string {
  return `${origin.replace(/\/+$/, "")}/overlay?${buildOverlaySearch(overlay, undefined, language)}`;
}
