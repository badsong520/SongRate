import { describe, expect, it } from "vitest";
import { extractRoomId } from "../src/shared/roomId.js";

describe("live room id extraction", () => {
  it("extracts Bilibili, Douyin, Twitch, and TikTok ids from pasted URLs", () => {
    expect(extractRoomId("bilibili", "https://live.bilibili.com/23456789")).toBe("23456789");
    expect(extractRoomId("bilibili", "23456789")).toBe("23456789");
    expect(extractRoomId("douyin", "https://live.douyin.com/123456")).toBe("123456");
    expect(extractRoomId("twitch", "https://www.twitch.tv/songrate_live")).toBe("songrate_live");
    expect(extractRoomId("twitch", "songrate_live")).toBe("songrate_live");
    expect(extractRoomId("tiktok", "@songrate")).toBe("songrate");
    expect(extractRoomId("tiktok", "https://www.tiktok.com/@songrate")).toBe("songrate");
  });
});
