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

  it("accepts Chinese suffixes and fullwidth digits", () => {
    expect(parseScore("９分", settings)).toMatchObject({ ok: true, score: 9 });
    expect(parseScore("评分：7", settings)).toMatchObject({ ok: true, score: 7 });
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
