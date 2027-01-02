import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";
import { mergeSettings, SettingsStore } from "../src/server/settingsStore.js";
import { LeaderboardStore } from "../src/server/leaderboardStore.js";
import { buildDistribution, parseScore } from "../src/server/rating/parseScore.js";
import { createSongRateApp } from "../src/server/index.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("mergeSettings score range and dedupeMode validation", () => {
  it("rejects minScore \"x\" and keeps scoring plus distribution working", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { rating: { minScore: "x" } });
    expect(merged.rating.minScore).toBe(1);
    expect(merged.rating.maxScore).toBe(10);
    expect(parseScore("8", merged.rating).ok).toBe(true);
    expect(parseScore("0", merged.rating).ok).toBe(false);
    const buckets = buildDistribution([8], merged.rating);
    expect(buckets.length).toBe(10);
    expect(buckets.find((b) => b.score === 8)?.count).toBe(1);
  });

  it("caps maxScore 100000 so distribution stays bounded", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { rating: { maxScore: 100000 } });
    expect(merged.rating.maxScore).toBe(100);
    expect(merged.rating.minScore).toBe(1);
    expect(buildDistribution([], merged.rating).length).toBeLessThanOrEqual(100);
  });

  it("reverts an inverted range minScore 10 / maxScore 5 to the previous valid range", () => {
    const current = mergeSettings(DEFAULT_SETTINGS, { rating: { minScore: 2, maxScore: 8 } });
    const merged = mergeSettings(current, { rating: { minScore: 10, maxScore: 5 } });
    expect(merged.rating.minScore).toBe(2);
    expect(merged.rating.maxScore).toBe(8);
  });

  it("rejects non-finite and non-number score bounds", () => {
    for (const bad of [NaN, Infinity, -Infinity, null, true, false, "5", {}, []]) {
      const merged = mergeSettings(DEFAULT_SETTINGS, { rating: { minScore: bad, maxScore: bad } });
      expect(merged.rating.minScore).toBe(1);
      expect(merged.rating.maxScore).toBe(10);
    }
  });

  it("rounds and clamps score bounds into 0..99 and 1..100", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { rating: { minScore: -4.2, maxScore: 10.6 } });
    expect(merged.rating.minScore).toBe(0);
    expect(merged.rating.maxScore).toBe(11);
    const high = mergeSettings(DEFAULT_SETTINGS, { rating: { minScore: 250, maxScore: 400 } });
    expect(high.rating.minScore).toBe(99);
    expect(high.rating.maxScore).toBe(100);
  });

  it("rejects dedupeMode \"invalid\" and accepts latest/first", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { rating: { dedupeMode: "invalid" } }).rating.dedupeMode).toBe("latest");
    const first = mergeSettings(DEFAULT_SETTINGS, { rating: { dedupeMode: "first" } });
    expect(first.rating.dedupeMode).toBe("first");
    expect(mergeSettings(first, { rating: { dedupeMode: 1 } }).rating.dedupeMode).toBe("first");
    expect(mergeSettings(first, { rating: { dedupeMode: "latest" } }).rating.dedupeMode).toBe("latest");
  });

  it("sanitizes invalid score fields already stored on disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-range-"));
    const file = join(dir, "settings.json");
    writeFileSync(file, JSON.stringify({ rating: { minScore: "x", maxScore: 100000, dedupeMode: "invalid" } }));
    const loaded = new SettingsStore(file, 0).get();
    expect(loaded.rating.minScore).toBe(1);
    expect(loaded.rating.maxScore).toBe(100);
    expect(loaded.rating.dedupeMode).toBe("latest");
  });
});

describe("settings validation through HTTP APIs", () => {
  it("validates /api/settings, PUT /api/config and /api/settings/import", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-range-api-"));
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
      leaderboardPath: join(dir, "leaderboard.json"),
    });
    try {
      const base = "http://127.0.0.1:" + app.port;
      const put = async (path: string, body: unknown) => {
        const res = await fetch(base + path, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        expect(res.ok).toBe(true);
        return (await res.json()) as typeof DEFAULT_SETTINGS;
      };
      const viaSettings = await put("/api/settings", { rating: { minScore: "x", maxScore: 100000 } });
      expect(viaSettings.rating.minScore).toBe(1);
      expect(viaSettings.rating.maxScore).toBe(100);

      const viaConfig = await put("/api/config", { rating: { minScore: 10, maxScore: 5, dedupeMode: "invalid" } });
      expect(viaConfig.rating.minScore).toBe(1);
      expect(viaConfig.rating.maxScore).toBe(100);
      expect(viaConfig.rating.dedupeMode).toBe("latest");

      const imported = await fetch(base + "/api/settings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { rating: { minScore: "x", maxScore: 100000, dedupeMode: "nope" } } }),
      });
      expect(imported.ok).toBe(true);
      const body = (await imported.json()) as { settings: typeof DEFAULT_SETTINGS };
      expect(body.settings.rating.minScore).toBe(1);
      expect(body.settings.rating.maxScore).toBe(100);
      expect(body.settings.rating.dedupeMode).toBe("latest");
      expect(buildDistribution([], body.settings.rating).length).toBeLessThanOrEqual(100);
    } finally {
      await app.close();
    }
  });
});

describe("corrupt persistence files are backed up before defaults replace them", () => {
  it("backs up corrupt settings.json, warns, and does not log SESSDATA", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-corrupt-settings-"));
    const file = join(dir, "settings.json");
    const secret = "SESSDATA_FAKE_SECRET_VALUE";
    const corrupt = "SESSDATA_FAKE_SECRET_VALUE {\"connections\":{\"bilibiliSessdata\":\"" + secret + "\",\"bilibiliRoomId\":\"12345\"}";
    writeFileSync(file, corrupt);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const store = new SettingsStore(file, 0);
    expect(store.get().connections.bilibiliSessdata).toBe("");
    expect(readFileSync(file, "utf8")).toBe(corrupt);
    expect(existsSync(file + ".bak")).toBe(true);
    expect(readFileSync(file + ".bak", "utf8")).toBe(corrupt);

    const warned = warn.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    expect(warned).toContain(file);
    expect(warned).toContain(file + ".bak");
    expect(warned).not.toContain(secret);

    const runtime = readFileSync(join(dir, "logs", "songrate-runtime.log"), "utf8");
    expect(runtime).toContain("persist.corrupt");
    expect(runtime).toContain(file + ".bak");
    expect(runtime).not.toContain(secret);

    store.update({ language: "en" });
    store.flush();
    expect(readFileSync(file + ".bak", "utf8")).toBe(corrupt);
    expect(JSON.parse(readFileSync(file, "utf8")).language).toBe("en");
  });

  it("keeps an existing .bak and writes a timestamped corrupt backup instead", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-corrupt-again-"));
    const file = join(dir, "settings.json");
    writeFileSync(file + ".bak", "previous backup");
    writeFileSync(file, "{not json SESSDATA_FAKE_SECRET_VALUE");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    new SettingsStore(file, 0);
    expect(readFileSync(file + ".bak", "utf8")).toBe("previous backup");
    const stamped = readdirSync(dir).filter((name) => name.startsWith("settings.json.corrupt-") && name.endsWith(".bak"));
    expect(stamped.length).toBe(1);
    expect(readFileSync(join(dir, stamped[0]), "utf8")).toContain("SESSDATA_FAKE_SECRET_VALUE");
  });

  it("does not create a backup when settings.json is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-missing-settings-"));
    const file = join(dir, "settings.json");
    const store = new SettingsStore(file, 0);
    expect(store.get().rating.minScore).toBe(1);
    expect(existsSync(file + ".bak")).toBe(false);
  });

  it("backs up a corrupt leaderboard.json before a later save can overwrite it", () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-corrupt-board-"));
    const file = join(dir, "leaderboard.json");
    const corrupt = "{\"entries\":[{\"track\":{\"title\":\"History Song\"";
    writeFileSync(file, corrupt);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = new LeaderboardStore(file);
    expect(store.load()).toEqual([]);
    expect(readFileSync(file + ".bak", "utf8")).toBe(corrupt);
    const warned = warn.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    expect(warned).toContain(file);
    expect(warned).toContain(".bak");
    store.save([]);
    expect(readFileSync(file + ".bak", "utf8")).toBe(corrupt);
    expect(readFileSync(join(dir, "logs", "songrate-runtime.log"), "utf8")).toContain("persist.corrupt");
  });
});
