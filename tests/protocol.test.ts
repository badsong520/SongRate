import { describe, expect, it } from "vitest";
import { decodePackets, encodePacket, OP_AUTH, OP_MESSAGE } from "../src/server/chat/bilibiliProtocol.js";
import { mixinKey, signWbiQuery } from "../src/server/chat/bilibiliWbi.js";
import {
  mapTikTokChat,
  normalizeChatPayload,
  parseBilibiliDanmaku,
  parseDouyinChat,
  parseTwitchPrivmsg,
} from "../src/server/chat/normalize.js";
import { deflateSync } from "node:zlib";

describe("chat protocol helpers", () => {
  it("round-trips a Bilibili auth packet", () => {
    const packet = encodePacket(OP_AUTH, JSON.stringify({ roomid: 1 }), 1);
    const decoded = decodePackets(packet);
    expect(decoded[0]?.opcode).toBe(OP_AUTH);
    expect(decoded[0]?.payload.toString()).toContain("roomid");
  });

  it("inflates zlib nested Bilibili packets", () => {
    const inner = encodePacket(OP_MESSAGE, JSON.stringify({ cmd: "DANMU_MSG", info: [[], "9", [42, "观众"]] }), 0);
    const outer = encodePacket(OP_MESSAGE, deflateSync(inner), 2);
    const decoded = decodePackets(outer);
    expect(decoded[0]?.payload.toString()).toContain("DANMU_MSG");
    const chat = parseBilibiliDanmaku(JSON.parse(decoded[0]!.payload.toString()));
    expect(chat).toMatchObject({ platform: "bilibili", userId: "42", message: "9" });
  });

  it("parses Twitch PRIVMSG with tags", () => {
    const line =
      "@display-name=Kite;user-id=99 :kite!kite@kite.tmi.twitch.tv PRIVMSG #channel :8";
    expect(parseTwitchPrivmsg(line)).toMatchObject({
      platform: "twitch",
      userId: "99",
      username: "Kite",
      message: "8",
    });
  });

  it("normalizes Douyin bridge payloads", () => {
    expect(
      parseDouyinChat({
        method: "WebcastChatMessage",
        content: "10",
        user: { id: "7123456789012345678", nickname: "阿茶" },
      }),
    ).toMatchObject({ userId: "7123456789012345678", username: "阿茶", message: "10" });
    expect(parseDouyinChat("pong")).toBeNull();
    expect(parseDouyinChat({ type: "system", event: "live_status", live: true })).toBeNull();
    expect(parseDouyinChat({ method: "WebcastGiftMessage", content: "10", user: { id: "7" } })).toBeNull();
  });

  it("maps TikTok v3 and legacy chat payloads", () => {
    expect(
      mapTikTokChat({
        content: "9",
        user: { id: "1001", displayId: "kite", nickname: "Kite" },
      }),
    ).toMatchObject({ userId: "1001", username: "Kite", message: "9" });
    expect(
      mapTikTokChat({
        comment: "8",
        uniqueId: "legacy_user",
        user: { uniqueId: "legacy_user" },
      }),
    ).toMatchObject({ userId: "legacy_user", username: "legacy_user", message: "8" });
  });

  it("deduplicates anonymous Bilibili viewers by uid hash", () => {
    const chat = parseBilibiliDanmaku({
      cmd: "DANMU_MSG",
      info: [[0, 1, 25, 16777215, 0, 0, 0, "abc123hash"], "7", [0, "隐***"]],
    });
    expect(chat).toMatchObject({ userId: "bili-anon:abc123hash", username: "隐***", message: "7" });
  });

  it("never collapses anonymous Bilibili viewers onto uid 0", () => {
    const first = parseBilibiliDanmaku({
      cmd: "DANMU_MSG",
      info: [[0, 1, 25, 16777215, 0, 11, 0, ""], "8", [0, "甲***"]],
    });
    const second = parseBilibiliDanmaku({
      cmd: "DANMU_MSG",
      info: [[0, 1, 25, 16777215, 0, 12, 0, ""], "9", [0, "乙***"]],
    });
    expect(first?.userId).toBe("bili-anon:甲***");
    expect(second?.userId).toBe("bili-anon:乙***");
    expect(first?.userId).not.toBe("0");
    expect(second?.userId).not.toBe(first?.userId);
  });

  it("matches the public WBI mixin example", () => {
    expect(mixinKey("7cd084941338484aae1ad9425b84077c", "4932caff0ff746eab6f01bf08b70ac45")).toBe(
      "ea1db124af3c7062474693fa704f4ff8",
    );
    const signed = signWbiQuery(
      { foo: "114", bar: "514", zab: "1919810" },
      "ea1db124af3c7062474693fa704f4ff8",
      1702204169,
    );
    expect(signed).toContain("w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4");
  });
});
