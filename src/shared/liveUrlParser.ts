import type { ConnectPlatform } from "./roomId.js";

export type LivePlatform = ConnectPlatform;

export interface ParsedLiveUrl {
  platform: LivePlatform;
  roomId: string;
  normalizedUrl: string;
  raw: string;
  confidence: "url" | "handle" | "numeric";
}

const TWITCH_RESERVED = new Set([
  "directory", "videos", "downloads", "settings", "subscriptions",
  "inventory", "wallet", "drops", "jobs", "p",
]);

function cleanHandle(raw: string): string {
  return raw.trim().replace(/^[@#]+/, "").replace(/[/?#].*$/, "");
}

/**
 * Auto-detects live streaming platform and room ID / channel from any pasted URL,
 * handle, or numeric room ID (Bilibili, Douyin, Twitch, TikTok).
 */
export function parseLiveUrl(rawInput: string): ParsedLiveUrl | null {
  const raw = String(rawInput ?? "").trim();
  if (!raw) return null;

  // 1. Bilibili URLs
  const biliUrl = raw.match(/(?:https?:\/\/)?(?:www\.)?live\.bilibili\.com\/(?:blanc\/|h5\/)?(\d+)/i);
  if (biliUrl?.[1]) {
    const roomId = biliUrl[1];
    return {
      platform: "bilibili",
      roomId,
      normalizedUrl: `https://live.bilibili.com/${roomId}`,
      raw,
      confidence: "url",
    };
  }

  // 2. Douyin URLs
  const douyinUrl = raw.match(/(?:https?:\/\/)?(?:www\.)?live\.douyin\.com\/(\d+)/i);
  if (douyinUrl?.[1]) {
    const roomId = douyinUrl[1];
    return {
      platform: "douyin",
      roomId,
      normalizedUrl: `https://live.douyin.com/${roomId}`,
      raw,
      confidence: "url",
    };
  }

  // 3. TikTok URLs
  const tiktokUrl = raw.match(/(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([A-Za-z0-9._]+)(?:\/live)?/i);
  if (tiktokUrl?.[1]) {
    const roomId = tiktokUrl[1];
    return {
      platform: "tiktok",
      roomId,
      normalizedUrl: `https://www.tiktok.com/@${roomId}/live`,
      raw,
      confidence: "url",
    };
  }

  // 4. Twitch URLs
  const twitchUrl = raw.match(/(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\/([A-Za-z0-9_]+)/i);
  if (twitchUrl?.[1] && !TWITCH_RESERVED.has(twitchUrl[1].toLowerCase())) {
    const roomId = twitchUrl[1];
    return {
      platform: "twitch",
      roomId,
      normalizedUrl: `https://www.twitch.tv/${roomId}`,
      raw,
      confidence: "url",
    };
  }

  // Reject unrecognized URLs so random links don't misparse as handles.
  if (/^https?:\/\//i.test(raw) || raw.includes("/")) {
    return null;
  }

  // 5. Pure numeric room ID -> Bilibili
  if (/^\d{2,15}$/.test(raw)) {
    return {
      platform: "bilibili",
      roomId: raw,
      normalizedUrl: `https://live.bilibili.com/${raw}`,
      raw,
      confidence: "numeric",
    };
  }

  // 6. @handle or #channel or plain alphanumeric handle -> Twitch
  const handle = cleanHandle(raw);
  if (/^[A-Za-z][A-Za-z0-9_]{1,30}$/.test(handle)) {
    return {
      platform: "twitch",
      roomId: handle,
      normalizedUrl: `https://www.twitch.tv/${handle}`,
      raw,
      confidence: "handle",
    };
  }

  return null;
}

export function detectLivePlatform(rawInput: string): LivePlatform | null {
  return parseLiveUrl(rawInput)?.platform ?? null;
}
