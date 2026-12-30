import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createSongRateApp } from "../src/server/index.js";
import { DashboardHelp } from "../src/web/dashboard/DashboardHelp.js";

describe("Minimal dashboard help", () => {
  it("renders a help entry in both languages without showing dialogs on initial render", () => {
    const props = { ready: true, obsUrl: "http://127.0.0.1:8787/overlay", origin: "http://127.0.0.1:8787" };
    const zh = renderToStaticMarkup(createElement(DashboardHelp, { ...props, lang: "zh" }));
    const en = renderToStaticMarkup(createElement(DashboardHelp, { ...props, lang: "en" }));
    expect(zh).toContain("使用说明");
    expect(zh).toContain('aria-haspopup="dialog"');
    expect(zh).not.toContain('role="dialog"');
    expect(en).toContain("User Guide");
  });

  it("keeps dashboard help separate from the overlay", () => {
    const overlay = readFileSync(new URL("../src/web/overlay/OverlayApp.tsx", import.meta.url), "utf8");
    const entry = readFileSync(new URL("../src/web/overlay/main.tsx", import.meta.url), "utf8");
    expect(overlay + entry).not.toMatch(/DashboardHelp|help\.css|songrate_minimal_onboarding/);
  });

  it("exports runtime logs only to the local dashboard", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-help-"));
    const srv = await createSongRateApp({ port: 0, host: "127.0.0.1", settingsPath: join(dir, "settings.json"), demoMode: false });
    const base = `http://127.0.0.1:${srv.port}`;
    try {
      const response = await fetch(`${base}/api/logs/export`, {
        headers: { Origin: base, "Sec-Fetch-Site": "same-origin" },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toContain("songrate-runtime.log");
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(await response.text()).toContain("server.start");

      const cross = await fetch(`${base}/api/logs/export`, {
        headers: { Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" },
      });
      expect(cross.status).toBe(403);

      const overlay = await fetch(`${base}/overlay`);
      expect(overlay.status).toBe(200);
      expect(await overlay.text()).not.toContain("DashboardHelp");
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
