import type { ChatEvent } from "../../shared/types.js";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

export function keepIdAsString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

export function normalizeChatPayload(
  raw: unknown,
  fallbackPlatform = "ingest",
): ChatEvent | null {
  if (typeof raw === "string") {
    try {
      return normalizeChatPayload(JSON.parse(raw), fallbackPlatform);
    } catch {
      return null;
    }
  }

  const obj = asRecord(raw);
  if (!obj) return null;

  if (obj.type === "system" || obj.event === "live_status") return null;
  if (obj.method && obj.method !== "WebcastChatMessage" && !obj.message && !obj.content) {
    const nested = asRecord(obj.data);
    if (!nested?.content && !nested?.Content) return null;
  }

  const user = asRecord(obj.user) || asRecord(obj.User) || asRecord(asRecord(obj.data)?.user);
  const data = asRecord(obj.data) || asRecord(obj.Data);

  const message = pickString(
    obj.message,
    obj.content,
    obj.comment,
    obj.text,
    obj.msg,
    data?.content,
    data?.Content,
    data?.message,
    data?.comment,
  );
  if (!message) return null;

  const username = pickString(
    obj.username,
    obj.nickname,
    obj.name,
    obj.userName,
    user?.nickname,
    user?.Nickname,
    user?.name,
    user?.uniqueId,
    user?.username,
    "viewer",
  );
  const userId = pickString(
    obj.userId,
    obj.uid,
    obj.user_id,
    user?.id,
    user?.Id,
    user?.userId,
    user?.uniqueId,
    user?.secUid,
    username,
  );
  const platform = pickString(obj.platform, obj.Platform, fallbackPlatform) || fallbackPlatform;
  const timestampRaw = obj.timestamp ?? obj.ts ?? obj.time ?? Date.now();
  const timestamp =
    typeof timestampRaw === "number"
      ? timestampRaw
      : Date.parse(String(timestampRaw)) || Date.now();

  return { platform, userId, username, message, timestamp };
}

export function parseTwitchPrivmsg(line: string): ChatEvent | null {
  if (!line.includes(" PRIVMSG ")) return null;
  const tags: Record<string, string> = {};
  let rest = line;
  if (rest.startsWith("@")) {
    const space = rest.indexOf(" ");
    const rawTags = rest.slice(1, space);
    rest = rest.slice(space + 1);
    for (const pair of rawTags.split(";")) {
      const eq = pair.indexOf("=");
      if (eq === -1) tags[pair] = "";
      else tags[pair.slice(0, eq)] = pair.slice(eq + 1);
    }
  }
  const match = rest.match(/^:([^!]+)![^ ]+ PRIVMSG #[^ ]+ :(.*)$/);
  if (!match) return null;
  const nick = match[1] || "viewer";
  const message = (match[2] || "").replace(/\r$/, "");
  return {
    platform: "twitch",
    userId: tags["user-id"] || nick,
    username: tags["display-name"] || nick,
    message,
    timestamp: Date.now(),
  };
}

export function parseBilibiliDanmaku(payload: unknown): ChatEvent | null {
  const obj = asRecord(payload);
  if (!obj || typeof obj.cmd !== "string" || !(obj.cmd === "DANMU_MSG" || obj.cmd.startsWith("DANMU_MSG:"))) return null;
  const info = obj.info;
  if (!Array.isArray(info)) return null;
  const message = typeof info[1] === "string" ? info[1] : "";
  const user = Array.isArray(info[2]) ? info[2] : [];
  const meta = Array.isArray(info[0]) ? info[0] : [];
  if (!message) return null;
  const uid = keepIdAsString(user[0]);
  const username = pickString(user[1], "viewer");
  const senderHash = keepIdAsString(meta[7]);
  const msgSeq = keepIdAsString(meta[5], meta[4], meta[3]);
  // Anonymous rooms mask uid as 0. Never use "0" as a voter key.
  // Prefer the sender hash, then masked name, then masked name + message sequence.
  const userId =
    uid && uid !== "0"
      ? uid
      : senderHash
        ? `bili-anon:${senderHash}`
        : username && username !== "viewer"
          ? `bili-anon:${username}`
          : `bili-anon:${username}:${msgSeq || Date.now()}`;
  return {
    platform: "bilibili",
    userId,
    username,
    message,
    timestamp: Date.now(),
  };
}

const DOUYIN_NON_CHAT_TYPES = new Set([
  "system",
  "heartbeat",
  "ping",
  "pong",
  "status",
  "live_status",
  "gift",
  "like",
  "member",
  "enter",
  "social",
  "roomuserseq",
  "control",
]);

function douyinKind(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * Parse a Douyin bridge payload.
 * Accepts the douyinLive / DouyinLiveWebFetcher shape (method: "WebcastChatMessage")
 * and common bridge shapes (type/event: "chat", nested data.content / data.message + data.user).
 * System, heartbeat and other non-chat messages (gifts, likes, enters) are rejected.
 */
export function parseDouyinChat(raw: unknown): ChatEvent | null {
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text || text === "pong" || text === "ping") return null;
    try {
      return parseDouyinChat(JSON.parse(text));
    } catch {
      return null;
    }
  }
  const obj = asRecord(raw);
  if (!obj) return null;

  const method = typeof obj.method === "string" ? obj.method : "";
  const type = douyinKind(obj.type);
  const event = douyinKind(obj.event);
  if (DOUYIN_NON_CHAT_TYPES.has(type) || DOUYIN_NON_CHAT_TYPES.has(event)) return null;
  if (method && method !== "WebcastChatMessage") return null;

  const data = asRecord(obj.data) || asRecord(obj.Data);
  const isChat =
    method === "WebcastChatMessage" ||
    type === "chat" ||
    type === "danmu" ||
    type === "danmaku" ||
    type === "comment" ||
    event === "chat" ||
    event === "danmu" ||
    event === "danmaku" ||
    event === "comment";
  if (!isChat) return null;

  const dataUser = asRecord(data?.user) || asRecord(data?.User);
  const user = asRecord(obj.user) || asRecord(obj.User) || dataUser;
  const message = pickString(
    obj.content,
    obj.Content,
    obj.message,
    obj.text,
    data?.content,
    data?.Content,
    data?.message,
    data?.text,
  );
  if (!message) return null;
  const username = pickString(
    user?.nickname,
    user?.Nickname,
    user?.name,
    user?.username,
    obj.nickname,
    obj.username,
    data?.nickname,
    "viewer",
  );
  const userId =
    keepIdAsString(
      user?.id,
      user?.Id,
      user?.userId,
      user?.idStr,
      user?.secUid,
      obj.userId,
      obj.uid,
      data?.userId,
    ) || username;
  return {
    platform: "douyin",
    userId,
    username,
    message,
    timestamp: Date.now(),
  };
}

export function mapTikTokChat(data: Record<string, unknown>): ChatEvent | null {
  const user = asRecord(data.user) || {};
  const message = pickString(data.content, data.comment);
  if (!message) return null;
  const username = pickString(
    user.nickname,
    user.displayId,
    user.uniqueId,
    data.uniqueId,
    data.displayId,
    "viewer",
  );
  const userId =
    keepIdAsString(user.id, user.userId, data.userId, user.displayId, user.uniqueId, data.uniqueId) ||
    username;
  return {
    platform: "tiktok",
    userId,
    username,
    message,
    timestamp: Date.now(),
  };
}
