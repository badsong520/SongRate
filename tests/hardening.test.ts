import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE } from "../src/shared/appearance.js";
import { DEFAULT_SETTINGS } from "../src/shared/types.js";
import { mergeSettings, SettingsStore } from "../src/server/settingsStore.js";
import { createSongRateApp } from "../src/server/index.js";

describe("production hardening", () => {
  it("clamps appearance customization and persists it through the config API", async () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, {
      overlay: {
        appearance: {
          preset: "sakura",
          cardAlpha: 0.2,
          bubbleAlpha: 1.4,
          accent: "#f2d2dc",
          scaleAll: 1.8,
          syncBubbleColor: false,
          bubbleColor: "#d6ccf5",
        },
      },
    });
    expect(merged.overlay.appearance.cardAlpha).toBe(0.3);
    expect(merged.overlay.appearance.bubbleAlpha).toBe(1);
    expect(merged.overlay.appearance.accent).toBe("#F2D2DC");
    expect(merged.overlay.appearance.scaleAll).toBe(1.4);
    expect(merged.overlay.appearance.bubbleColor).toBe("#D6CCF5");

    const dir = mkdtempSync(join(tmpdir(), "songrate-look-"));
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    try {
      const base = `http://127.0.0.1:${app.port}`;
      const saved = await fetch(`${base}/api/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overlay: {
            appearance: {
              ...DEFAULT_APPEARANCE,
              preset: "deepspace",
              cardAlpha: 0.76,
              bubbleAlpha: 0.88,
              accent: "#DCE8F2",
            },
          },
        }),
      });
      expect(saved.ok).toBe(true);
      const settings = (await (await fetch(`${base}/api/config`)).json()) as typeof DEFAULT_SETTINGS;
      expect(settings.overlay.appearance.preset).toBe("deepspace");
      expect(settings.overlay.appearance.cardAlpha).toBe(0.76);
      expect(settings.overlay.appearance.accent).toBe("#DCE8F2");
      const state = (await (await fetch(`${base}/api/state`)).json()) as {
        settings: typeof DEFAULT_SETTINGS;
        overlayUrl: string;
      };
      expect(state.settings.overlay.appearance.preset).toBe("deepspace");
      expect(state.overlayUrl).not.toContain("preview=1");
    } finally {
      await app.close();
    }
  });

  it("redacts secrets from live state and keeps them out of the overlay URL", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-secret-"));
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
    });
    try {
      const base = `http://127.0.0.1:${app.port}`;
      await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connections: { bilibiliSessdata: "secret-sess", tiktokApiKey: "secret-key" },
        }),
      });
      const settings = (await (await fetch(`${base}/api/settings`)).json()) as typeof DEFAULT_SETTINGS;
      expect(settings.connections.bilibiliSessdata).toBe("secret-sess");
      const state = (await (await fetch(`${base}/api/state`)).json()) as {
        settings: typeof DEFAULT_SETTINGS;
        overlayUrl: string;
      };
      expect(state.settings.connections.bilibiliSessdata).toBe("********");
      expect(state.settings.connections.tiktokApiKey).toBe("********");
      expect(state.overlayUrl).not.toContain("secret-sess");
      expect(state.overlayUrl).not.toContain("secret-key");
      const masked = await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connections: { bilibiliSessdata: "********", tiktokApiKey: "********" },
        }),
      });
      const kept = (await masked.json()) as typeof DEFAULT_SETTINGS;
      expect(kept.connections.bilibiliSessdata).toBe("secret-sess");
      expect(kept.connections.tiktokApiKey).toBe("secret-key");
    } finally {
      await app.close();
    }
  });

  it("debounces and atomically writes settings to disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-atomic-"));
    const filePath = join(dir, "settings.json");
    const store = new SettingsStore(filePath, 300);
    store.update({ overlay: { appearance: { ...DEFAULT_APPEARANCE, preset: "sakura", accent: "#F2D2DC" } } });
    expect(existsSync(filePath)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(existsSync(filePath)).toBe(true);
    expect(existsSync(`${filePath}.tmp`)).toBe(false);
    const written = JSON.parse(readFileSync(filePath, "utf8")) as typeof DEFAULT_SETTINGS;
    expect(written.overlay.appearance.preset).toBe("sakura");
    expect(written.overlay.appearance.accent).toBe("#F2D2DC");
    store.update({ language: "en" });
    store.flush();
    const flushed = JSON.parse(readFileSync(filePath, "utf8")) as typeof DEFAULT_SETTINGS;
    expect(flushed.language).toBe("en");
    expect(existsSync(`${filePath}.tmp`)).toBe(false);
  });
});
