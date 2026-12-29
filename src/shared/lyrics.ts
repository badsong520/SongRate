import type { LyricSnapshot } from "./types.js";

export interface LyricLine {
  timeMs: number;
  text: string;
}

const TIME_TAG = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const META_TAG = /^\[[a-zA-Z]+:/;

export function emptyLyric(): LyricSnapshot {
  return { currentLine: null, nextLine: null, hasLyric: false };
}

export function parseLrc(lrc: string | null | undefined): LyricLine[] {
  if (!lrc) return [];
  const lines: LyricLine[] = [];
  for (const raw of lrc.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line || META_TAG.test(line)) continue;
    const stamps: number[] = [];
    let match: RegExpExecArray | null;
    TIME_TAG.lastIndex = 0;
    while ((match = TIME_TAG.exec(line))) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = match[3] ?? "0";
      const millis = fraction.length === 1 ? Number(fraction) * 100 : fraction.length === 2 ? Number(fraction) * 10 : Number(fraction);
      stamps.push(minutes * 60_000 + seconds * 1000 + millis);
    }
    const text = line.replace(TIME_TAG, "").trim();
    if (!text) continue;
    for (const timeMs of stamps) lines.push({ timeMs, text });
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

export function lyricAt(lines: LyricLine[], positionMs: number): LyricSnapshot {
  if (lines.length === 0) return emptyLyric();
  let index = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i]!.timeMs <= positionMs) index = i;
    else break;
  }
  const current = lines[index]!;
  const next = lines[index + 1] ?? null;
  return {
    currentLine: current.text,
    nextLine: next?.text ?? null,
    hasLyric: true,
  };
}

export function lyricFromLrc(lrc: string | null | undefined, positionMs: number): LyricSnapshot {
  return lyricAt(parseLrc(lrc), positionMs);
}
