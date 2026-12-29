export type AppearancePreset = "glacier" | "deepspace" | "sakura" | "custom";
export type ScaleTarget = "all" | "nowPlaying" | "rating" | "leaderboard" | "bubble";

export interface OverlayAppearance {
  preset: AppearancePreset;
  cardAlpha: number;
  bubbleAlpha: number;
  accent: string;
  bubbleColor: string;
  syncBubbleColor: boolean;
  scaleAll: number;
  scaleNowPlaying: number;
  scaleRating: number;
  scaleLeaderboard: number;
  scaleBubble: number;
}

export const APPEARANCE_SWATCHES = ["#B6EEE0", "#DCE8F2", "#B8DCF5", "#F2D2DC", "#EFE0C6", "#D6CCF5"] as const;

export const APPEARANCE_PRESETS: Record<Exclude<AppearancePreset, "custom">, Pick<OverlayAppearance, "cardAlpha" | "bubbleAlpha" | "accent">> = {
  glacier: { cardAlpha: 0.62, bubbleAlpha: 0.85, accent: "#B6EEE0" },
  deepspace: { cardAlpha: 0.76, bubbleAlpha: 0.88, accent: "#DCE8F2" },
  sakura: { cardAlpha: 0.64, bubbleAlpha: 0.85, accent: "#F2D2DC" },
};

export const DEFAULT_APPEARANCE: OverlayAppearance = {
  preset: "glacier",
  cardAlpha: 0.62,
  bubbleAlpha: 0.85,
  accent: "#B6EEE0",
  bubbleColor: "#B6EEE0",
  syncBubbleColor: true,
  scaleAll: 1,
  scaleNowPlaying: 1,
  scaleRating: 1,
  scaleLeaderboard: 1,
  scaleBubble: 1,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function normalizeHex(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const hex = value.trim();
  return /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : fallback;
}

function normalizeScale(value: unknown, fallback: number): number {
  const next = typeof value === "number" ? value : Number(value);
  const clamped = clamp(Number.isFinite(next) ? next : fallback, 0.7, 1.4);
  return Math.round(clamped * 20) / 20;
}

export function normalizeAppearance(value: unknown, base: OverlayAppearance = DEFAULT_APPEARANCE): OverlayAppearance {
  const patch = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const preset =
    patch.preset === "glacier" || patch.preset === "deepspace" || patch.preset === "sakura" || patch.preset === "custom"
      ? patch.preset
      : base.preset;
  const next: OverlayAppearance = {
    preset,
    cardAlpha: clamp(typeof patch.cardAlpha === "number" ? patch.cardAlpha : base.cardAlpha, 0.3, 0.9),
    bubbleAlpha: clamp(typeof patch.bubbleAlpha === "number" ? patch.bubbleAlpha : base.bubbleAlpha, 0.4, 1),
    accent: normalizeHex(patch.accent, base.accent),
    bubbleColor: normalizeHex(patch.bubbleColor, base.bubbleColor),
    syncBubbleColor: typeof patch.syncBubbleColor === "boolean" ? patch.syncBubbleColor : base.syncBubbleColor,
    scaleAll: normalizeScale(patch.scaleAll, base.scaleAll),
    scaleNowPlaying: normalizeScale(patch.scaleNowPlaying, base.scaleNowPlaying),
    scaleRating: normalizeScale(patch.scaleRating, base.scaleRating),
    scaleLeaderboard: normalizeScale(patch.scaleLeaderboard, base.scaleLeaderboard),
    scaleBubble: normalizeScale(patch.scaleBubble, base.scaleBubble),
  };
  if (next.syncBubbleColor) next.bubbleColor = next.accent;
  return next;
}

export function applyAppearancePreset(preset: Exclude<AppearancePreset, "custom">, current: OverlayAppearance): OverlayAppearance {
  const values = APPEARANCE_PRESETS[preset];
  return normalizeAppearance(
    {
      ...current,
      preset,
      cardAlpha: values.cardAlpha,
      bubbleAlpha: values.bubbleAlpha,
      accent: values.accent,
      bubbleColor: current.syncBubbleColor ? values.accent : current.bubbleColor,
    },
    current,
  );
}

export function moduleScale(appearance: OverlayAppearance, target: Exclude<ScaleTarget, "all" | "bubble">): number {
  const specific =
    target === "nowPlaying"
      ? appearance.scaleNowPlaying
      : target === "rating"
        ? appearance.scaleRating
        : appearance.scaleLeaderboard;
  return appearance.scaleAll * specific;
}
