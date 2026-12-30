/**
 * The ONE unified fallback cover: the user-selected classic obsidian vinyl record (黑胶唱片).
 * Served as a static asset from public/assets/vinyl-default.png so it is never embedded as a
 * 412 KB Base64 blob in the JS bundle, leaderboard.json, or 200ms WebSocket broadcasts.
 */
export const VINYL_COVER_PATH = "/assets/vinyl-default.png";
export const VINYL_COVER_DATA_URL = VINYL_COVER_PATH;

/** True when a cover URL is missing or blank. */
export function isMissingCover(coverUrl: string | null | undefined): boolean {
  return typeof coverUrl !== "string" || coverUrl.trim() === "";
}

/** Return the real cover, or the unified vinyl disc when it is missing. */
export function coverOrVinyl(coverUrl: string | null | undefined): string {
  return isMissingCover(coverUrl) ? VINYL_COVER_DATA_URL : (coverUrl as string).trim();
}
