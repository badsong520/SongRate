export type RatingStyle = "card" | "line-bare" | "line-glass";
export type RatingIndicator = "dot" | "rocket";

export const RATING_STYLES: readonly RatingStyle[] = ["card", "line-bare", "line-glass"];
export const RATING_INDICATORS: readonly RatingIndicator[] = ["dot", "rocket"];

export const DEFAULT_RATING_STYLE: RatingStyle = "card";
export const DEFAULT_RATING_INDICATOR: RatingIndicator = "dot";
export const DEFAULT_RATING_LINE_SHOW_META = true;

export function normalizeRatingStyle(value: unknown, fallback: RatingStyle = DEFAULT_RATING_STYLE): RatingStyle {
  if (typeof value !== "string") return fallback;
  const key = value.trim().toLowerCase();
  if (key === "card" || key === "line-bare" || key === "line-glass") return key;
  if (key === "line" || key === "bare" || key === "a") return "line-bare";
  if (key === "glass" || key === "capsule" || key === "b") return "line-glass";
  return fallback;
}

export function normalizeRatingIndicator(
  value: unknown,
  fallback: RatingIndicator = DEFAULT_RATING_INDICATOR,
): RatingIndicator {
  if (typeof value !== "string") return fallback;
  const key = value.trim().toLowerCase();
  if (key === "dot" || key === "rocket") return key;
  return fallback;
}

export function isLineRatingStyle(style: RatingStyle): boolean {
  return style === "line-bare" || style === "line-glass";
}

/** Outer rating module: the original card, or a standalone minimalist line. */
export type RatingLayout = "card" | "standalone-bare" | "standalone-glass";
export const DEFAULT_RATING_LAYOUT: RatingLayout = "card";

export function normalizeRatingLayout(value: unknown, fallback: RatingLayout = DEFAULT_RATING_LAYOUT): RatingLayout {
  if (typeof value !== "string") return fallback;
  const key = value.trim().toLowerCase();
  if (key === "card" || key === "standalone-bare" || key === "standalone-glass") return key;
  return fallback;
}

/**
 * URL overrides for the rating module.
 * - ratingLayout=card | standalone-bare | standalone-glass selects the outer module.
 * - ratingStyle=card | line-bare | line-glass selects the inner line used by the card
 *   (card keeps the existing distribution curve / hidden setting).
 * - ratingStyle=standalone-bare | standalone-glass is a direct shorthand for the standalone module.
 */
export function resolveRatingView(
  params: URLSearchParams,
  settings?: { ratingLayout?: RatingLayout; ratingStyle?: RatingStyle; ratingIndicator?: RatingIndicator; ratingLineShowMeta?: boolean },
): { layout: RatingLayout; cardStyle: RatingStyle; indicator: RatingIndicator; showMeta: boolean } {
  const queryStyle = params.get("ratingStyle");
  const shorthand =
    queryStyle === "standalone-bare" || queryStyle === "standalone-glass" ? queryStyle : null;
  const savedLayout = normalizeRatingLayout(settings?.ratingLayout);
  const layout = normalizeRatingLayout(params.get("ratingLayout"), shorthand ?? savedLayout);
  const meta = params.get("ratingLineMeta") ?? params.get("ratingLineShowMeta");
  return {
    layout,
    cardStyle: normalizeRatingStyle(queryStyle, normalizeRatingStyle(settings?.ratingStyle)),
    indicator: normalizeRatingIndicator(params.get("ratingIndicator"), normalizeRatingIndicator(settings?.ratingIndicator)),
    showMeta: meta === null ? settings?.ratingLineShowMeta !== false : meta !== "0" && meta !== "false",
  };
}

/** Perceptual 0→10 brightness curve: lum = clamp(score / 10, 0, 1) ^ 1.25. */
export function ratingLuminance(score: number): number {
  const p = Number.isFinite(score) ? Math.min(1, Math.max(0, score / 10)) : 0;
  return Math.pow(p, 1.25);
}
