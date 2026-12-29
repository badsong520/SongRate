import type { Language } from "./types.js";

export function parseLanguage(value: unknown): Language | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === "en" || normalized === "en-us" || normalized === "en-gb") return "en";
  if (normalized === "zh" || normalized === "zh-cn" || normalized === "zh-hans" || normalized === "cn") return "zh";
  return null;
}

export function resolveLanguage(query: unknown, fallback: Language = "zh"): Language {
  return parseLanguage(query) ?? fallback;
}

export function htmlLang(language: Language): string {
  return language === "en" ? "en" : "zh-CN";
}
