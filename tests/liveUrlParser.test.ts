import { describe, expect, it } from "vitest";
import { detectLivePlatform, parseLiveUrl } from "../src/shared/liveUrlParser.js";

describe("liveUrlParser", () => {
  it("detects Bilibili live URLs and numeric room IDs", () => {
    expect(parseLiveUrl("https://live.bilibili.com/1925375298")).toMatchObject({
      platform: "bilibili",
      roomId: "1925375298",
      confidence: "url",
    });
    expect(parseLiveUrl("live.bilibili.com/blanc/21452505?liteVersion=true")).toMatchObject({
      platform: "bilibili",
      roomId: "21452505",
      confidence: "url",
    });
    expect(parseLiveUrl("https://live.bilibili.com/h5/7777")).toMatchObject({
      platform: "bilibili",
      roomId: "7777",
      confidence: "url",
    });
    expect(parseLiveUrl("1925375298")).toMatchObject({
      platform: "bilibili",
      roomId: "1925375298",
      confidence: "numeric",
    });
  });

  it("detects Twitch URLs and @handles", () => {
    expect(parseLiveUrl("https://www.twitch.tv/badsong520")).toMatchObject({
      platform: "twitch",
      roomId: "badsong520",
      confidence: "url",
    });
    expect(parseLiveUrl("twitch.tv/badsong520")).toMatchObject({
      platform: "twitch",
      roomId: "badsong520",
      confidence: "url",
    });
    expect(parseLiveUrl("@badsong520")).toMatchObject({
      platform: "twitch",
      roomId: "badsong520",
      confidence: "handle",
    });
    expect(parseLiveUrl("https://www.twitch.tv/directory")).toBeNull();
  });

  it("detects Douyin live URLs", () => {
    expect(parseLiveUrl("https://live.douyin.com/123456789")).toMatchObject({
      platform: "douyin",
      roomId: "123456789",
      confidence: "url",
    });
    expect(detectLivePlatform("live.douyin.com/80017709309")).toBe("douyin");
  });

  it("detects TikTok live URLs", () => {
    expect(parseLiveUrl("https://www.tiktok.com/@creator.name/live")).toMatchObject({
      platform: "tiktok",
      roomId: "creator.name",
      confidence: "url",
    });
    expect(parseLiveUrl("tiktok.com/@streamer_1")).toMatchObject({
      platform: "tiktok",
      roomId: "streamer_1",
      confidence: "url",
    });
  });

  it("rejects empty or unrecognized URLs", () => {
    expect(parseLiveUrl("")).toBeNull();
    expect(parseLiveUrl("   ")).toBeNull();
    expect(parseLiveUrl("https://example.com/live/123")).toBeNull();
  });
});
