/**
 * The ONE unified fallback cover: the user-selected classic obsidian vinyl record (黑胶唱片).
 * Served as a static asset from public/assets/vinyl-default.png so it is never embedded as a
 * 412 KB Base64 blob in the JS bundle, leaderboard.json, or 200ms WebSocket broadcasts.
 */
export const VINYL_COVER_PATH = "/assets/vinyl-default.png";
export const VINYL_COVER_DATA_URL = VINYL_COVER_PATH;

/** Old multi-color generated placeholder covers (gradient + initials) are treated as missing artwork. */
function isLegacyGeneratedCover(coverUrl: string): boolean {
  if (!coverUrl.startsWith("data:image/svg+xml")) return false;
  try {
    const svg = decodeURIComponent(coverUrl);
    return svg.includes('<linearGradient id="g"') && svg.includes("<text ");
  } catch {
    return false;
  }
}

/** True when a cover URL is missing, blank, or a legacy generated placeholder. */
export function isMissingCover(coverUrl: string | null | undefined): boolean {
  if (typeof coverUrl !== "string" || coverUrl.trim() === "") return true;
  return isLegacyGeneratedCover(coverUrl.trim());
}

/** Return the real cover, or the unified vinyl disc when it is missing. */
export function coverOrVinyl(coverUrl: string | null | undefined): string {
  return isMissingCover(coverUrl) ? VINYL_COVER_DATA_URL : (coverUrl as string).trim();
}
