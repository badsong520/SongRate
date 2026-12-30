export type ConnectPlatform = "bilibili" | "douyin" | "twitch" | "tiktok";

function stripDecorations(value: string): string {
  return value.trim().replace(/^@+/, "");
}

function pathTail(raw: string): string | null {
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    const parts = url.pathname.split("/").filter(Boolean);
    return parts.length ? decodeURIComponent(parts[parts.length - 1]!) : null;
  } catch {
    return null;
  }
}

export function extractRoomId(platform: ConnectPlatform, raw: string): string {
  const text = raw.trim();
  if (!text) return "";

  if (platform === "bilibili") {
    const fromUrl = text.match(/live\.bilibili\.com\/(?:blanc\/|h5\/)?(\d+)/i);
    if (fromUrl?.[1]) return fromUrl[1];
    const digits = text.match(/\d{2,}/);
    return digits?.[0] ?? stripDecorations(text);
  }

  if (platform === "douyin") {
    const fromUrl = text.match(/live\.douyin\.com\/(\d+)/i);
    if (fromUrl?.[1]) return fromUrl[1];
    const digits = text.match(/\d{3,}/);
    return digits?.[0] ?? stripDecorations(text);
  }

  if (platform === "twitch") {
    const fromUrl = text.match(/(?:twitch\.tv|www\.twitch\.tv)\/([A-Za-z0-9_]+)/i);
    if (fromUrl?.[1] && !["directory", "videos", "downloads"].includes(fromUrl[1].toLowerCase())) {
      return fromUrl[1];
    }
    const tail = text.includes("/") || text.includes(".") ? pathTail(text) : null;
    return stripDecorations(tail || text).replace(/^#/, "");
  }

  const fromUrl = text.match(/tiktok\.com\/@([A-Za-z0-9._]+)/i);
  if (fromUrl?.[1]) return fromUrl[1];
  const tail = text.includes("tiktok.com") ? pathTail(text) : null;
  return stripDecorations(tail || text);
}

export interface ShortLiveLinkHint {
  platform: "douyin" | "tiktok";
  zh: string;
  en: string;
}

/**
 * Detect mobile share short links (v.douyin.com, vm.tiktok.com, vt.tiktok.com) that cannot be
 * resolved locally, and return bilingual guidance. Returns null for normal links / ids.
 */
export function shortLiveLinkHint(raw: string): ShortLiveLinkHint | null {
  const text = (raw || "").trim().toLowerCase();
  if (!text) return null;
  if (/(?:^|[\/\s@])v\.douyin\.com\//.test(text) || /(?:^|\s)v\.douyin\.com\//.test(text)) {
    return {
      platform: "douyin",
      zh: "这是抖音手机分享短链，SongRate 无法直接识别。请在浏览器中打开直播间，再粘贴完整的 live.douyin.com 链接或房间号；也可以用 SongRate Companion 轻量浏览器扩展直接推送抖音网页弹幕。",
      en: "This is a Douyin mobile share short link, which SongRate cannot resolve directly. Open the live room in your browser and paste the full live.douyin.com link or room number, or use the SongRate Companion browser extension to forward Douyin web chat.",
    };
  }
  if (/(?:^|[\/\s@])(?:vm|vt)\.tiktok\.com\//.test(text)) {
    return {
      platform: "tiktok",
      zh: "这是 TikTok 手机分享短链，SongRate 无法直接识别。请在浏览器中打开直播间，再粘贴完整的 tiktok.com/@用户名/live 链接或用户名；也可以用 SongRate Companion 轻量浏览器扩展直接推送 TikTok 网页弹幕。",
      en: "This is a TikTok mobile share short link, which SongRate cannot resolve directly. Open the live room in your browser and paste the full tiktok.com/@user/live link or username, or use the SongRate Companion browser extension to forward TikTok web chat.",
    };
  }
  return null;
}
