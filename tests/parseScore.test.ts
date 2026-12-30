import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";
import { parseScore } from "../src/server/rating/parseScore.js";

const settings = DEFAULT_SETTINGS.rating;

describe("parseScore", () => {
  it("accepts integers 1-10", () => {
    expect(parseScore("8", settings)).toMatchObject({ ok: true, score: 8 });
    expect(parseScore("10", settings)).toMatchObject({ ok: true, score: 10 });
    expect(parseScore("1", settings)).toMatchObject({ ok: true, score: 1 });
  });

  it("accepts fullwidth standalone digits by default", () => {
    expect(parseScore("９", settings)).toMatchObject({ ok: true, score: 9 });
    expect(parseScore("　１０ ", settings)).toMatchObject({ ok: true, score: 10 });
  });

  it("default mode only accepts a standalone number, never digits inside chat", () => {
    for (const m of ["两票7.5了呀", "两票8了呀", "已经8点了", "我觉得9分吧", "9分", "评分：7", "#8", "8/10", "扣1"]) {
      expect(parseScore(m, settings), m).toMatchObject({ ok: false, reason: "not-a-score" });
      expect(parseScore(m, { ...settings, scoreStep: 0.5 as const }), m).toMatchObject({ ok: false, reason: "not-a-score" });
    }
  });

  it("prefix mode still accepts explicit marked scores", () => {
    const prefix = { ...settings, scoreTriggerMode: "prefix" as const, scoreStep: 0.5 as const };
    for (const m of ["#8", "#8.5", "8分", "8.5分", "评分8", "打分8.5", "8/10", "score 8"]) {
      expect(parseScore(m, prefix).ok, m).toBe(true);
    }
    expect(parseScore("8", prefix).ok).toBe(false);
    expect(parseScore("两票8了呀", prefix).ok).toBe(false);
  });

  it("rejects out-of-range and chatter", () => {
    expect(parseScore("0", settings).ok).toBe(false);
    expect(parseScore("11", settings).ok).toBe(false);
    expect(parseScore("这首歌真好听啊今晚循环", settings).ok).toBe(false);
  });

  it("rejects decimals when step is 1", () => {
    expect(parseScore("8.5", settings).ok).toBe(false);
  });

  it("accepts 0.5 steps when enabled", () => {
    const half = { ...settings, scoreStep: 0.5 as const };
    expect(parseScore("8.5", half)).toMatchObject({ ok: true, score: 8.5 });
    expect(parseScore("8.3", half).ok).toBe(false);
  });
});
