import { VINYL_COVER_DATA_URL } from "../../shared/vinylCover.js";

/**
 * Fallback cover for tracks without artwork. Always the ONE unified vinyl record disc (黑胶唱片);
 * the title/artist/seed arguments are kept for call-site compatibility but no longer vary the image.
 */
export function svgCoverDataUrl(_title?: string, _artist?: string, _seed?: number): string {
  return VINYL_COVER_DATA_URL;
}

export { VINYL_COVER_DATA_URL };
