/**
 * The ONE unified fallback cover: a restrained dark-studio vinyl record (黑胶唱片).
 * Used whenever an album cover is missing, empty, or fails to load — never random/colored placeholders.
 */
const VINYL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
<defs>
<radialGradient id="v" cx="42%" cy="38%" r="70%">
<stop offset="0%" stop-color="#23262e"/>
<stop offset="60%" stop-color="#14161b"/>
<stop offset="100%" stop-color="#0a0b0e"/>
</radialGradient>
<radialGradient id="l" cx="50%" cy="45%" r="60%">
<stop offset="0%" stop-color="#d9dde6"/>
<stop offset="100%" stop-color="#9aa3b5"/>
</radialGradient>
<linearGradient id="s" x1="0" y1="0" x2="1" y2="1">
<stop offset="0%" stop-color="#ffffff" stop-opacity="0.10"/>
<stop offset="45%" stop-color="#ffffff" stop-opacity="0"/>
<stop offset="100%" stop-color="#ffffff" stop-opacity="0.05"/>
</linearGradient>
</defs>
<circle cx="320" cy="320" r="308" fill="url(#v)"/>
<circle cx="320" cy="320" r="308" fill="none" stroke="#2c303a" stroke-width="2"/>
<g fill="none" stroke="#ffffff" stroke-opacity="0.055" stroke-width="2">
<circle cx="320" cy="320" r="286"/>
<circle cx="320" cy="320" r="266"/>
<circle cx="320" cy="320" r="246"/>
<circle cx="320" cy="320" r="226"/>
<circle cx="320" cy="320" r="206"/>
<circle cx="320" cy="320" r="186"/>
<circle cx="320" cy="320" r="166"/>
</g>
<g fill="none" stroke="#000000" stroke-opacity="0.35" stroke-width="3">
<circle cx="320" cy="320" r="276"/>
<circle cx="320" cy="320" r="236"/>
<circle cx="320" cy="320" r="196"/>
</g>
<circle cx="320" cy="320" r="308" fill="url(#s)"/>
<circle cx="320" cy="320" r="104" fill="url(#l)"/>
<circle cx="320" cy="320" r="104" fill="none" stroke="#6f7788" stroke-opacity="0.6" stroke-width="2"/>
<circle cx="320" cy="320" r="12" fill="#0a0b0e"/>
</svg>`;

export const VINYL_COVER_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(VINYL_SVG)}`;

/** True when a cover URL is missing or blank. */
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

export function isMissingCover(coverUrl: string | null | undefined): boolean {
  if (typeof coverUrl !== "string" || coverUrl.trim() === "") return true;
  return isLegacyGeneratedCover(coverUrl.trim());
}

/** Return the real cover, or the unified vinyl disc when it is missing. */
export function coverOrVinyl(coverUrl: string | null | undefined): string {
  return isMissingCover(coverUrl) ? VINYL_COVER_DATA_URL : (coverUrl as string).trim();
}
