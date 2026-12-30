import type { RatingSettings } from "../../shared/types.js";

export interface ParsedScore {
  ok: boolean;
  score: number | null;
  reason: string;
}

const FULLWIDTH_DIGITS = "０１２３４５６７８９";

export function normalizeScoreText(raw: string): string {
  let text = raw.trim();
  text = text.replace(/[０-９]/g, (ch) => String(FULLWIDTH_DIGITS.indexOf(ch)));
  text = text.replace(/．/g, ".");
  text = text.replace(/。/g, ".");
  return text;
}

function isAllowedStep(score: number, step: number): boolean {
  const scaled = Math.round(score / step);
  return Math.abs(scaled * step - score) < 1e-6;
}

function inRange(score: number, settings: RatingSettings): boolean {
  return score >= settings.minScore - 1e-9 && score <= settings.maxScore + 1e-9;
}

function validate(score: number, settings: RatingSettings): ParsedScore {
  if (!Number.isFinite(score)) {
    return { ok: false, score: null, reason: "not-a-number" };
  }
  if (!inRange(score, settings)) {
    return { ok: false, score: null, reason: "out-of-range" };
  }
  if (!isAllowedStep(score, settings.scoreStep)) {
    return { ok: false, score: null, reason: "invalid-step" };
  }
  const rounded = Math.round(score / settings.scoreStep) * settings.scoreStep;
  return { ok: true, score: Number(rounded.toFixed(2)), reason: "ok" };
}

const STRICT_RE =
  /^\s*(?:打分|评分|score)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:分|\/\s*10|points?)?\s*$/i;

const LOOSE_RE =
  /(?:^|[^\d.])(\d+(?:\.\d+)?)(?:\s*(?:分|\/\s*10))?(?:$|[^\d.])/;

/**
 * Prefix mode: only explicit scores count, so casual chat numbers ("1", "666" -> out of range, "8") are ignored.
 * Accepted: "#8", "＃8.5", "8分", "评分8", "打分8.5", "评分：8", "score 8", "8/10".
 */
const PREFIX_RE =
  /^\s*(?:(?:#|＃)\s*(\d+(?:\.\d+)?)|(?:打分|评分|score)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:分|\/\s*10|points?)?|(\d+(?:\.\d+)?)\s*(?:分|\/\s*10))\s*$/i;

export function parsePrefixScore(text: string, settings: RatingSettings): ParsedScore {
  const m = text.match(PREFIX_RE);
  const raw = m?.[1] ?? m?.[2] ?? m?.[3];
  if (!raw) return { ok: false, score: null, reason: "not-a-score" };
  return validate(Number(raw), settings);
}

export function parseScore(message: string, settings: RatingSettings): ParsedScore {
  const text = normalizeScoreText(message);
  if (!text) {
    return { ok: false, score: null, reason: "empty" };
  }

  if (settings.scoreTriggerMode === "prefix") {
    return parsePrefixScore(text, settings);
  }

  const strict = text.match(STRICT_RE);
  if (strict?.[1]) {
    return validate(Number(strict[1]), settings);
  }

  if (!settings.allowLooseParse) {
    return { ok: false, score: null, reason: "not-a-score" };
  }

  // Loose mode still requires the message to be short so normal chat is ignored.
  if (text.length > 16) {
    return { ok: false, score: null, reason: "not-a-score" };
  }

  const loose = ` ${text} `.match(LOOSE_RE);
  if (loose?.[1]) {
    return validate(Number(loose[1]), settings);
  }

  return { ok: false, score: null, reason: "not-a-score" };
}

export function buildDistribution(
  scores: number[],
  settings: RatingSettings,
): { score: number; count: number }[] {
  const buckets: { score: number; count: number }[] = [];
  for (
    let value = settings.minScore;
    value <= settings.maxScore + 1e-9;
    value = Number((value + settings.scoreStep).toFixed(2))
  ) {
    buckets.push({ score: value, count: 0 });
  }
  for (const score of scores) {
    const bucket = buckets.find((item) => Math.abs(item.score - score) < 1e-6);
    if (bucket) bucket.count += 1;
  }
  return buckets;
}

export function averageScore(scores: number[]): number | null {
  if (scores.length === 0) return null;
  const sum = scores.reduce((acc, value) => acc + value, 0);
  return Math.round((sum / scores.length) * 10) / 10;
}
