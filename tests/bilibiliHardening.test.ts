import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockWs = vi.hoisted(() => ({
  sockets: [] as any[],
  attempts: [] as string[],
  failNextConstructor: false,
}));

vi.mock("ws", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  class FakeWebSocket extends Emitter {
    static OPEN = 1;
    url: string;
    readyState = 1;
    sent: Buffer[] = [];
    constructor(url: string) {
      super();
      this.url = url;
      mockWs.attempts.push(url);
      if (mockWs.failNextConstructor) {
        mockWs.failNextConstructor = false;
        throw new Error("invalid websocket");
      }
      mockWs.sockets.push(this);
    }
    send(data: Buffer) {
      this.sent.push(data);
    }
    close() {
      this.readyState = 3;
      queueMicrotask(() => this.emit("close"));
    }
    terminate() {
      this.readyState = 3;
      queueMicrotask(() => this.emit("close"));
    }
  }
  return { default: FakeWebSocket };
});

import { parseBilibiliDanmaku } from "../src/server/chat/normalize.js";
import { getDanmuInfo } from "../src/server/chat/bilibiliWbi.js";
import { BilibiliChatAdapter, BILIBILI_AUTH_TIMEOUT_MS } from "../src/server/chat/bilibili.js";
import { decodePackets, encodePacket, OP_AUTH, OP_AUTH_REPLY, OP_MESSAGE } from "../src/server/chat/bilibiliProtocol.js";
import { DemoMusicSource } from "../src/server/music/demo.js";
import { RecentChatFeed, type RecentChatInput } from "../src/server/chat/recentFeed.js";
import type { ChatEvent } from "../src/shared/types.js";

const FALLBACK = { host: "broadcastlv.chat.bilibili.com", port: 443 };
const defaultHosts = [
  { host: "one.chat.bilibili.com", wss_port: 443 },
  { host: "two.chat.bilibili.com", wss_port: 2245 },
];

let hostList: unknown = defaultHosts;
let tokenCounter = 0;
let adapters: BilibiliChatAdapter[] = [];
let demos: DemoMusicSource[] = [];

function jsonResponse(data: unknown, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data), { status: 200, headers });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-29T14:00:00Z"));
  hostList = defaultHosts;
  tokenCounter = 0;
  mockWs.sockets = [];
  mockWs.attempts = [];
  mockWs.failNextConstructor = false;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url === "https://www.bilibili.com/") {
      return jsonResponse({}, { "set-cookie": "buvid3=TESTBUVID; Path=/" });
    }
    if (url.includes("/x/web-interface/nav")) {
      return jsonResponse({
        data: {
          wbi_img: {
            img_url: "https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png",
            sub_url: "https://i0.hdslb.com/bfs/wbi/fedcba9876543210fedcba9876543210.png",
          },
        },
      });
    }
    if (url.includes("/room_init")) return jsonResponse({ code: 0, data: { room_id: 12345 } });
    if (url.includes("/getDanmuInfo")) {
      tokenCounter += 1;
      return jsonResponse({ code: 0, data: { token: "token-" + tokenCounter, host_list: hostList } });
    }
    throw new Error("Unexpected fetch: " + url);
  }));
});

afterEach(() => {
  for (const adapter of adapters) adapter.stop();
  for (const demo of demos) demo.stop();
  adapters = [];
  demos = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function danmu(cmd: unknown, message = "9") {
  return { cmd, info: [[], message, [42, "观众"]] };
}

describe("parseBilibiliDanmaku command variants", () => {
  it.each(["DANMU_MSG", "DANMU_MSG:4:0:2:2:2:0", "DANMU_MSG:"])("accepts %s", (cmd) => {
    expect(parseBilibiliDanmaku(danmu(cmd))).toEqual({
      platform: "bilibili",
      userId: "42",
      username: "观众",
      message: "9",
      timestamp: Date.now(),
    });
  });

  it.each(["SEND_GIFT", "DANMU_MSG_FAKE", "XDANMU_MSG", "danmu_msg", "", null, 1, undefined])(
    "rejects %s",
    (cmd) => {
      expect(parseBilibiliDanmaku(danmu(cmd))).toBeNull();
    },
  );

  it("still rejects malformed danmaku payloads", () => {
    expect(parseBilibiliDanmaku(null)).toBeNull();
    expect(parseBilibiliDanmaku({ cmd: "DANMU_MSG:4:0", info: "bad" })).toBeNull();
    expect(parseBilibiliDanmaku(danmu("DANMU_MSG", ""))).toBeNull();
  });
});

describe("getDanmuInfo host list", () => {
  it("returns all valid hosts, deduplicated, followed by the fallback", async () => {
    hostList = [
      { host: "one.chat.bilibili.com", wss_port: 443 },
      { host: "two.chat.bilibili.com", wss_port: 2245 },
      { host: "one.chat.bilibili.com", wss_port: 443 },
      { host: "ONE.chat.bilibili.com", wss_port: 443 },
      { host: "one.chat.bilibili.com", wss_port: 8443 },
      { host: "broadcastlv.chat.bilibili.com", wss_port: 443 },
      { host: "three.chat.bilibili.com" },
      null,
      "bad",
      {},
      { host: "   ", wss_port: 443 },
      { host: 123, wss_port: 443 },
      { host: "bad.example/path", wss_port: 443 },
      { host: "badport.example", wss_port: 70000 },
      { host: "negative.example", wss_port: -1 },
    ];
    const info = await getDanmuInfo(12345);
    expect(info.hosts).toEqual([
      { host: "one.chat.bilibili.com", port: 443 },
      { host: "two.chat.bilibili.com", port: 2245 },
      { host: "one.chat.bilibili.com", port: 8443 },
      { host: "three.chat.bilibili.com", port: 443 },
      FALLBACK,
    ]);
    expect({ host: info.host, port: info.port }).toEqual(info.hosts[0]);
    expect(info.token).toBe("token-1");
  });

  it.each([undefined, null, [], [null], "invalid", [{ host: FALLBACK.host, wss_port: 443 }]])(
    "uses the fallback when no other valid host is available (%j)",
    async (list) => {
      hostList = list;
      const info = await getDanmuInfo(12345);
      expect(info.hosts).toEqual([FALLBACK]);
      expect(info.host).toBe(FALLBACK.host);
      expect(info.port).toBe(FALLBACK.port);
    },
  );

  it("skips an invalid first entry when choosing the primary host", async () => {
    hostList = [null, { host: "two.chat.bilibili.com", wss_port: 2245 }];
    const info = await getDanmuInfo(12345);
    expect(info.host).toBe("two.chat.bilibili.com");
    expect(info.port).toBe(2245);
    expect(info.hosts).toEqual([{ host: "two.chat.bilibili.com", port: 2245 }, FALLBACK]);
  });
});

async function connectAdapter() {
  const chats: ChatEvent[] = [];
  const logs: Array<{ event: string; detail?: Record<string, unknown> }> = [];
  const adapter = new BilibiliChatAdapter(
    "12345",
    (chat) => chats.push(chat),
    "",
    (event, detail) => logs.push({ event, detail }),
  );
  adapters.push(adapter);
  await adapter.start();
  return { adapter, chats, logs };
}

function latest(): EventEmitter & { url: string; sent: Buffer[] } {
  const socket = mockWs.sockets[mockWs.sockets.length - 1];
  if (!socket) throw new Error("No socket");
  return socket;
}

async function reconnect() {
  await vi.advanceTimersByTimeAsync(30_000);
}

function reply(socket: EventEmitter, code: number) {
  socket.emit("message", encodePacket(OP_AUTH_REPLY, JSON.stringify({ code })));
}

const URLS = [
  "wss://one.chat.bilibili.com:443/sub",
  "wss://two.chat.bilibili.com:2245/sub",
  "wss://broadcastlv.chat.bilibili.com:443/sub",
];

describe("BilibiliChatAdapter host rotation", () => {
  it("rotates after auth failure, timeout, socket error and close, then wraps around", async () => {
    const { adapter, logs } = await connectAdapter();
    expect(mockWs.attempts).toEqual([URLS[0]]);

    let socket = latest();
    socket.emit("open");
    reply(socket, -101);
    await reconnect();
    expect(latest().url).toBe(URLS[1]);

    socket = latest();
    socket.emit("open");
    await vi.advanceTimersByTimeAsync(BILIBILI_AUTH_TIMEOUT_MS);
    expect(adapter.getStatus().detail).toContain("auth timeout");
    await reconnect();
    expect(latest().url).toBe(URLS[2]);

    socket = latest();
    socket.emit("error", new Error("connection refused"));
    socket.emit("close");
    await reconnect();
    expect(latest().url).toBe(URLS[0]);

    socket = latest();
    socket.emit("close");
    await reconnect();
    expect(latest().url).toBe(URLS[1]);

    expect(mockWs.attempts).toEqual([URLS[0], URLS[1], URLS[2], URLS[0], URLS[1]]);
    const connections = logs.filter((entry) => entry.event === "bilibili.connecting");
    expect(connections.map((entry) => [entry.detail?.hostIndex, entry.detail?.host])).toEqual([
      [0, "one.chat.bilibili.com"],
      [1, "two.chat.bilibili.com"],
      [2, FALLBACK.host],
      [0, "one.chat.bilibili.com"],
      [1, "two.chat.bilibili.com"],
    ]);
    expect(logs.filter((entry) => entry.event === "bilibili.host_rotate")).toHaveLength(4);
  });

  it("keeps a working host, fetches a fresh token on reconnect, and ignores stale sockets", async () => {
    const { adapter, chats, logs } = await connectAdapter();
    const first = latest();
    first.emit("error", new Error("failed"));
    await reconnect();

    const second = latest();
    second.emit("open");
    const auth = decodePackets(second.sent[0]!).find((packet) => packet.opcode === OP_AUTH);
    expect(JSON.parse(auth!.payload.toString()).key).toBe("token-2");

    reply(second, 0);
    expect(adapter.getStatus()).toMatchObject({
      status: "connected",
      detail: "Room 12345 @ two.chat.bilibili.com",
    });
    second.emit("message", encodePacket(OP_MESSAGE, JSON.stringify(danmu("DANMU_MSG:4:0:2:2:2:0", "8"))));
    expect(chats.map((chat) => chat.message)).toEqual(["8"]);

    first.emit("error", new Error("late error"));
    first.emit("close");
    await reconnect();
    expect(mockWs.attempts).toHaveLength(2);
    expect(adapter.getStatus().status).toBe("connected");

    second.emit("close");
    hostList = [{ host: "new.chat.bilibili.com", wss_port: 443 }];
    await reconnect();
    // Index 2 wraps onto the refreshed two-entry list.
    expect(latest().url).toBe("wss://new.chat.bilibili.com:443/sub");
    expect(logs.filter((entry) => entry.event === "bilibili.host_rotate")).toHaveLength(2);
  });

  it("rotates when creating the WebSocket throws", async () => {
    mockWs.failNextConstructor = true;
    await connectAdapter();
    expect(mockWs.sockets).toHaveLength(0);
    await reconnect();
    expect(latest().url).toBe(URLS[1]);
  });

  it("does not reconnect after an explicit stop and starts from the first host again", async () => {
    const { adapter, logs } = await connectAdapter();
    latest().emit("close");
    await reconnect();
    expect(latest().url).toBe(URLS[1]);

    adapter.stop();
    await reconnect();
    expect(mockWs.attempts).toHaveLength(2);
    expect(adapter.getStatus().status).toBe("disconnected");
    expect(logs.filter((entry) => entry.event === "bilibili.host_rotate")).toHaveLength(1);

    await adapter.start();
    expect(latest().url).toBe(URLS[0]);
  });
});

describe("DemoMusicSource position bounds", () => {
  function makeDemo(autoAdvance = 0) {
    const demo = new DemoMusicSource();
    demos.push(demo);
    demo.setAutoAdvance(autoAdvance);
    demo.start();
    return demo;
  }

  it("advances normally and clamps at the track duration without auto-advance", () => {
    const demo = makeDemo();
    const initial = demo.getSnapshot();
    vi.advanceTimersByTime(5000);
    expect(demo.getSnapshot().positionMs).toBe(5000);

    vi.setSystemTime(Date.now() + 520_000);
    const ended = demo.getSnapshot();
    expect(ended.track?.id).toBe(initial.track?.id);
    expect(ended.positionMs).toBe(initial.track!.durationMs);
  });

  it("keeps the clamped position across pause and resume", () => {
    const demo = makeDemo();
    vi.setSystemTime(Date.now() + 1_000_000);
    const duration = demo.getSnapshot().track!.durationMs;
    demo.togglePause();
    expect(demo.getSnapshot()).toMatchObject({ state: "paused", positionMs: duration });
    vi.advanceTimersByTime(10_000);
    expect(demo.getSnapshot().positionMs).toBe(duration);
    demo.togglePause();
    vi.advanceTimersByTime(10_000);
    expect(demo.getSnapshot()).toMatchObject({ state: "playing", positionMs: duration });
  });

  it("clamps every track and resets when changing tracks", () => {
    const demo = makeDemo();
    for (let i = 0; i < 6; i++) {
      const snap = demo.getSnapshot();
      vi.setSystemTime(Date.now() + snap.track!.durationMs + 1);
      expect(demo.getSnapshot().positionMs).toBe(snap.track!.durationMs);
      demo.next();
      expect(demo.getSnapshot().positionMs).toBe(0);
    }
  });

  it("clamps a later snapshot after disabling auto-advance", () => {
    const demo = makeDemo(600);
    const duration = demo.getSnapshot().track!.durationMs;
    vi.setSystemTime(Date.now() + duration + 30_000);
    demo.setAutoAdvance(0);
    expect(demo.getSnapshot().positionMs).toBe(duration);
  });

  it("preserves normal automatic track changes", () => {
    const demo = makeDemo(10);
    const first = demo.getSnapshot().track!.id;
    vi.advanceTimersByTime(10_000);
    expect(demo.getSnapshot().track!.id).not.toBe(first);
    expect(demo.getSnapshot().positionMs).toBe(0);
  });
});

describe("RecentChatFeed", () => {
  function input(i: number, overrides: Partial<RecentChatInput> = {}): RecentChatInput {
    return {
      platform: ["bilibili", "twitch", "tiktok"][i % 3]!,
      username: "user" + i,
      message: String(i),
      parsedScore: i <= 10 ? i : null,
      accepted: i <= 10,
      reason: i <= 10 ? "accepted" : "not a score",
      ...overrides,
    };
  }

  it("starts empty", () => {
    const feed = new RecentChatFeed();
    expect(feed.list()).toEqual([]);
    expect(feed.lastReceivedAt()).toBeNull();
    expect(feed.isRecent()).toBe(false);
  });

  it("keeps messages from different platforms in arrival order and preserves raw text", () => {
    const feed = new RecentChatFeed();
    const first = feed.push(input(0, { message: "  0  ", timestamp: 123 }));
    vi.advanceTimersByTime(100);
    const second = feed.push(input(1, { message: "hello", parsedScore: null, accepted: false, reason: "not a score" }));
    expect(feed.list()).toEqual([
      {
        id: first.id,
        timestamp: 123,
        platform: "bilibili",
        username: "user0",
        message: "  0  ",
        parsedScore: 0,
        accepted: true,
        reason: "accepted",
      },
      {
        id: second.id,
        timestamp: Date.now(),
        platform: "twitch",
        username: "user1",
        message: "hello",
        parsedScore: null,
        accepted: false,
        reason: "not a score",
      },
    ]);
    expect(first.id).not.toBe(second.id);
  });

  it("retains only the latest 10 messages across repeated wraps", () => {
    const feed = new RecentChatFeed();
    const ids = new Set<string>();
    for (let i = 0; i < 35; i++) {
      ids.add(feed.push(input(i)).id);
      const expectedStart = Math.max(0, i - 9);
      expect(feed.list().map((entry) => entry.username)).toEqual(
        Array.from({ length: i - expectedStart + 1 }, (_, j) => "user" + (expectedStart + j)),
      );
    }
    expect(ids.size).toBe(35);
  });

  it("tracks local receipt time for the 3-second heartbeat, including rejected messages", () => {
    const feed = new RecentChatFeed();
    const start = Date.now();
    feed.push(input(12, { timestamp: start - 60_000 }));
    expect(feed.lastReceivedAt()).toBe(start);
    expect(feed.isRecent()).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(feed.isRecent()).toBe(true);
    expect(feed.lastReceivedAt()).toBe(start);

    vi.advanceTimersByTime(1);
    expect(feed.isRecent()).toBe(false);

    feed.push(input(2));
    expect(feed.lastReceivedAt()).toBe(Date.now());
    expect(feed.isRecent()).toBe(true);
  });

  it("clears entries and receipt time without reusing ids", () => {
    const feed = new RecentChatFeed();
    for (let i = 0; i < 12; i++) feed.push(input(i));
    const oldIds = feed.list().map((entry) => entry.id);
    feed.clear();
    expect(feed.list()).toEqual([]);
    expect(feed.lastReceivedAt()).toBeNull();
    expect(feed.isRecent()).toBe(false);

    const next = feed.push(input(3));
    expect(oldIds).not.toContain(next.id);
    expect(feed.list()).toEqual([next]);
  });

  it("returns copies that cannot mutate the stored buffer", () => {
    const feed = new RecentChatFeed();
    const pushed = feed.push(input(1));
    pushed.message = "changed";
    const listed = feed.list();
    listed[0]!.message = "also changed";
    listed.length = 0;
    expect(feed.list()[0]!.message).toBe("1");
  });
});
