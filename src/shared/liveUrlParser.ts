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

export type ShortLiveLinkPlatform = "douyin" | "tiktok";

/**
 * Detects mobile share short links (v.douyin.com, vm.tiktok.com, vt.tiktok.com) and share
 * passphrases that contain them. These cannot be resolved locally without following redirects.
 */
export function detectShortLiveLink(rawInput: string): ShortLiveLinkPlatform | null {
  const raw = String(rawInput ?? "");
  if (/(?:^|[\s\/.:@])v\.douyin\.com\//i.test(raw) || /(?:^|\s)v\.douyin\.com(?:\s|$)/i.test(raw)) return "douyin";
  if (/(?:^|[\s\/.:@])(?:vm|vt)\.tiktok\.com\//i.test(raw)) return "tiktok";
  return null;
}

export function shortLiveLinkHint(platform: ShortLiveLinkPlatform, lang: "zh" | "en" = "zh"): string {
  const name = platform === "douyin" ? "抖音" : "TikTok";
  if (lang === "en") {
    const enName = platform === "douyin" ? "Douyin" : "TikTok";
    return `This is a ${enName} mobile share short link, which SongRate cannot resolve directly. Open it in your browser, copy the full live room URL from the address bar and paste it here, or open the live room in your browser and use the SongRate Companion browser extension to forward chat.`;
  }
  return `这是${name}手机分享短链，SongRate 无法直接解析。请在浏览器中打开该链接，复制地址栏里的完整直播间链接再粘贴；或在浏览器打开直播间后，使用 SongRate Companion 轻量浏览器扩展转发弹幕。`;
}

export function detectLivePlatform(rawInput: string): LivePlatform | null {
  return parseLiveUrl(rawInput)?.platform ?? null;
}
