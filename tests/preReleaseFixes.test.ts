import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createSongRateApp } from "../src/server/index.js";
import { DemoMusicSource } from "../src/server/music/demo.js";
import { SettingsStore } from "../src/server/settingsStore.js";
import { compareVersions, pickLatestRelease } from "../src/server/versionCheck.js";

describe("cross-edition update check filtering", () => {
  const releases = [
    {
      tag_name: "v1.0.0",
      draft: false,
      html_url: "https://github.com/badsong520/SongRate/releases/tag/v1.0.0",
      assets: [{ name: "SongRate-win-x64.zip" }],
    },
    {
      tag_name: "v1.0.0-minimal",
      draft: false,
      html_url: "https://github.com/badsong520/SongRate/releases/tag/v1.0.0-minimal",
      assets: [{ name: "SongRate-Minimal-win-x64.zip" }],
    },
    {
      tag_name: "v1.1.0-minimal-release",
      draft: false,
      html_url: "https://github.com/badsong520/SongRate/releases/tag/v1.1.0-minimal-release",
      assets: [{ name: "SongRate-Minimal-win-x64.zip" }],
    },
  ];

  it("picks only the matching edition release", () => {
    const picked = pickLatestRelease(releases);
    expect(picked?.version).toBe("1.1.0-minimal-release");
  });

  it("recognizes v1.0.0-minimal without trailing hyphen", () => {
    const picked = pickLatestRelease([
      {
        tag_name: "v1.0.0",
        draft: false,
        html_url: "https://github.com/badsong520/SongRate/releases/tag/v1.0.0",
        assets: [{ name: "SongRate-win-x64.zip" }],
      },
      {
        tag_name: "v1.0.0-minimal",
        draft: false,
        html_url: "https://github.com/badsong520/SongRate/releases/tag/v1.0.0-minimal",
        assets: [{ name: "SongRate-Minimal-win-x64.zip" }],
      },
    ]);
    expect(picked?.version).toBe("1.0.0-minimal");
  });
});

describe("pre-release P0/P1 hardening", () => {
  it("DemoMusicSource emits coverUrl: null instead of 412 KB Base64", () => {
    const demo = new DemoMusicSource();
    const snap = demo.getSnapshot();
    expect(snap.track).not.toBeNull();
    expect(snap.track?.coverUrl).toBeNull();
  });

  it("SettingsStore.save() catches filesystem errors without crashing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // Point settingsPath inside a file (impossible directory) to trigger ENOTDIR
      const dir = mkdtempSync(join(tmpdir(), "songrate-settings-err-"));
      const blocker = join(dir, "file-not-dir");
      const store = new SettingsStore(join(dir, "ok.json"), 10);
      store.flush();
      const badStore = new SettingsStore(join(dir, "ok.json", "nested", "settings.json"), 10);
      expect(() => badStore.flush()).not.toThrow();
      expect(warn).toHaveBeenCalled();
      rmSync(dir, { recursive: true, force: true });
      void blocker;
    } finally {
      warn.mockRestore();
    }
  });

  it("serves HTML routes with Cache-Control: no-store", async () => {
    const dir = mkdtempSync(join(tmpdir(), "songrate-cache-"));
    const app = await createSongRateApp({
      port: 0,
      host: "127.0.0.1",
      settingsPath: join(dir, "settings.json"),
      demoMode: false,
    });
    try {
      const base = `http://127.0.0.1:${app.port}`;
      for (const route of ["/", "/dashboard", "/overlay"]) {
        const res = await fetch(base + route);
        expect(res.headers.get("cache-control")).toBe("no-store");
      }
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("build-win.mjs writes package.json, defines build version, and sets chcp 65001", () => {
    const src = readFileSync(join(process.cwd(), "scripts/build-win.mjs"), "utf8");
    expect(src).toContain("__SONGRATE_BUILD_VERSION__");
    expect(src).toContain('join(outDir, "package.json")');
    expect(src).toContain("chcp 65001 >nul");
  });

  it("release.yml computes prerelease dynamically from tag", () => {
    const yml = readFileSync(join(process.cwd(), ".github/workflows/release.yml"), "utf8");
    expect(yml).not.toContain("prerelease: true");
    expect(yml).toContain("steps.meta.outputs.prerelease == 'true'");
  });

  it("Minimal server recognizes SongRate-Minimal.exe for direct run and auto-open", () => {
    const src = readFileSync(join(process.cwd(), "src/server/index.ts"), "utf8");
    expect(src).toContain("/^songrate(?:-minimal)?(\\.exe)?$/i");
    expect(src).toContain("/songrate(?:-minimal)?(\\.exe)?$/i");
  });
});

describe("v1.0.0-minimal-release version comparison", () => {
  it("ranks 1.0.0-minimal-release above 0.2.0-minimal-demo and equal to itself", () => {
    expect(compareVersions("1.0.0-minimal-release", "0.2.0-minimal-demo")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0-minimal-release", "1.0.0-minimal-release")).toBe(0);
  });
});
