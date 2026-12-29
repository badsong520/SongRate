import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import {
  alreadyRunningMessage,
  dashboardUrl,
  isAddrInUse,
  looksLikeSongRateState,
  portConflictMessage,
  probeSongRate,
  stateUrl,
} from "../src/server/duplicateLaunch.js";

describe("duplicate launch helper", () => {
  it("recognizes EADDRINUSE and prints a bilingual already-running message", () => {
    expect(isAddrInUse({ code: "EADDRINUSE" })).toBe(true);
    expect(isAddrInUse({ code: "EACCES" })).toBe(false);
    expect(isAddrInUse(new Error("boom"))).toBe(false);
    expect(dashboardUrl("127.0.0.1", 8787)).toBe("http://127.0.0.1:8787/dashboard");
    expect(stateUrl("127.0.0.1", 8787)).toBe("http://127.0.0.1:8787/api/state");
    expect(alreadyRunningMessage("127.0.0.1", 8787)).toContain(
      "SongRate is already running at http://127.0.0.1:8787/dashboard",
    );
    expect(alreadyRunningMessage("127.0.0.1", 8787)).toContain("SongRate 已在运行");
    expect(portConflictMessage("127.0.0.1", 8787)).toContain("not a healthy SongRate instance");
  });

  it("treats a SongRate /api/state payload as healthy and rejects unrelated JSON", async () => {
    expect(
      looksLikeSongRateState({
        overlayUrl: "http://127.0.0.1:8787/overlay",
        settings: { language: "zh" },
        phase: "docked",
      }),
    ).toBe(true);
    expect(looksLikeSongRateState({ ok: true })).toBe(false);

    const server = createServer((req, res) => {
      if (req.url === "/api/state") {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            overlayUrl: "http://127.0.0.1:0/overlay",
            settings: { language: "zh" },
            phase: "docked",
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end("nope");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      expect(await probeSongRate(`http://127.0.0.1:${port}/api/state`)).toBe(true);
      expect(await probeSongRate(`http://127.0.0.1:${port}/missing`)).toBe(false);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  });
});
