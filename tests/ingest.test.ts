import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSongRateApp, type SongRateApp } from "../src/server/index.js";

describe("chat ingestion API", () => {
  let app: SongRateApp;
  let base = "";

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-"));
    app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    base = `http://127.0.0.1:${app.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it("starts and reports health", async () => {
    const response = await fetch(`${base}/api/health`);
    expect(response.ok).toBe(true);
    const json = (await response.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
  });

  it("accepts normalized ingest payloads", async () => {
    await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating: { minPlayDurationSec: 0, ratingDurationSec: 30 } }),
    });
    await fetch(`${base}/api/state`);
    await fetch(`${base}/api/rating/trigger`, { method: "POST" });
    const ingest = await fetch(`${base}/api/chat/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        platform: "douyin",
        userId: "u-1",
        username: "观众甲",
        message: "9",
      }),
    });
    expect(ingest.ok).toBe(true);
    const body = (await ingest.json()) as { ok: boolean; log: { accepted: boolean; score: number } };
    expect(body.ok).toBe(true);
    expect(body.log.accepted).toBe(true);
    expect(body.log.score).toBe(9);
  });

  it("rejects unrecognized payloads", async () => {
    const response = await fetch(`${base}/api/chat/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    });
    expect(response.status).toBe(400);
  });
});
