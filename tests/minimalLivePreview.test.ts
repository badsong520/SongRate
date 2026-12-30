import { describe, expect, it } from "vitest";
import {
  buildBlackPreviewUrl,
  fitOverlayModule,
  getLivePreviewSource,
  parseOverlayBackground,
  resolveConnectedPreview,
} from "../src/shared/livePreview.js";
import { DEFAULT_SETTINGS, type AdapterStatus } from "../src/shared/types.js";

describe("live preview embeds", () => {
  it("builds a muted Twitch player URL with local parent domains", () => {
    expect(getLivePreviewSource("twitch", "SomeChannel", "127.0.0.1")).toEqual({
      kind: "embed",
      platform: "twitch",
      roomId: "somechannel",
      url: "https://player.twitch.tv/?channel=somechannel&parent=127.0.0.1&parent=127.0.0.1&parent=localhost&muted=true&autoplay=true",
    });
    const source = getLivePreviewSource("twitch", "@abc&x=1", "localhost");
    expect(source.kind).toBe("embed");
    if (source.kind === "embed") {
      const url = new URL(source.url);
      expect(url.searchParams.get("channel")).toBe("abc&x=1");
      expect(url.searchParams.get("parent")).toBe("localhost");
    }
  });

  it("builds an encoded Bilibili live player URL", () => {
    expect(getLivePreviewSource("bilibili", "7734200")).toEqual({
      kind: "embed",
      platform: "bilibili",
      roomId: "7734200",
      url: "https://www.bilibili.com/blackboard/live/live-activity-player.html?cid=7734200&quality=0",
    });
    const source = getLivePreviewSource("bilibili", "12&34");
    expect(source.kind === "embed" && source.url).toContain("cid=12%2634&quality=0");
  });

  it.each(["douyin", "tiktok"])("falls back without embedding %s", (platform) => {
    expect(getLivePreviewSource(platform, "12345")).toEqual({
      kind: "unsupported",
      platform,
      roomId: "12345",
    });
  });

  it("ignores missing rooms and unknown platforms", () => {
    expect(getLivePreviewSource("twitch", "")).toEqual({ kind: "none" });
    expect(getLivePreviewSource("bilibili", "  ")).toEqual({ kind: "none" });
    expect(getLivePreviewSource("unknown", "123")).toEqual({ kind: "none" });
  });

  it("uses only connected rooms and prefers the most recently selected platform", () => {
    const connections = { ...DEFAULT_SETTINGS.connections, twitchChannel: "streamer", bilibiliRoomId: "123" };
    const adapter = (id: string, status: AdapterStatus["status"]): AdapterStatus => ({ id, status, label: id, detail: "" });
    expect(resolveConnectedPreview([adapter("twitch", "disconnected")], connections, "localhost")).toEqual({ kind: "none" });
    expect(resolveConnectedPreview([adapter("twitch", "connecting")], connections, "localhost")).toEqual({ kind: "none" });
    const adapters = [adapter("twitch", "connected"), adapter("bilibili", "connected")];
    expect(resolveConnectedPreview(adapters, connections, "localhost", "bilibili")).toMatchObject({ platform: "bilibili", roomId: "123" });
    expect(resolveConnectedPreview(adapters, connections, "localhost")).toMatchObject({ platform: "twitch" });
  });
});

describe("overlay background and fitting", () => {
  it("keeps OBS transparent by default and parses black backgrounds", () => {
    expect(parseOverlayBackground("")).toBe("transparent");
    expect(parseOverlayBackground("?preview=minimal")).toBe("transparent");
    expect(parseOverlayBackground("?bg=black")).toBe("black");
    expect(parseOverlayBackground("?preview=minimal&bg=black&lang=zh")).toBe("black");
    expect(parseOverlayBackground("?bg=unknown")).toBe("transparent");
    expect(parseOverlayBackground("?background=black")).toBe("transparent");
    expect(buildBlackPreviewUrl("http://127.0.0.1:8795/")).toBe("http://127.0.0.1:8795/overlay?bg=black");
  });

  it("retains existing explicit background modes", () => {
    expect(parseOverlayBackground("?bg=preview")).toBe("preview");
    expect(parseOverlayBackground("?bg=dark")).toBe("dark");
    expect(parseOverlayBackground("?bg=grid")).toBe("grid");
  });

  it.each([[1920, 1080], [1040, 585], [520, 180], [320, 90]])(
    "keeps the widget inside a %i × %i viewport",
    (viewportWidth, viewportHeight) => {
      for (const position of ["bottom-left", "bottom-right", "top-left", "top-right", "center"]) {
        for (const isDefault of [true, false]) {
          const fit = fitOverlayModule({
            x: 1800, y: -300, width: 392, height: 100, scale: 2.5,
            viewportWidth, viewportHeight, position, isDefault,
          });
          expect(fit.x).toBeGreaterThanOrEqual(0);
          expect(fit.y).toBeGreaterThanOrEqual(0);
          expect(fit.x + 392 * fit.scale).toBeLessThanOrEqual(viewportWidth + 0.001);
          expect(fit.y + 100 * fit.scale).toBeLessThanOrEqual(viewportHeight + 0.001);
        }
      }
    },
  );
});
