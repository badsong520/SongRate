export type DistributionMode = "off" | "curve";

export const DEFAULT_DISTRIBUTION_MODE: DistributionMode = "curve";

export function isDistributionMode(value: unknown): value is DistributionMode {
  return value === "off" || value === "curve";
}

export function distributionModeFromLegacy(showDistribution: unknown): DistributionMode | null {
  if (showDistribution === true || showDistribution === "true" || showDistribution === "1") return "curve";
  if (showDistribution === false || showDistribution === "false" || showDistribution === "0") return "off";
  return null;
}

export function resolveDistributionMode(
  mode: unknown,
  showDistribution?: unknown,
  fallback: DistributionMode = DEFAULT_DISTRIBUTION_MODE,
): DistributionMode {
  if (mode === "bars") return "curve";
  if (isDistributionMode(mode)) return mode;
  return distributionModeFromLegacy(showDistribution) ?? fallback;
}
