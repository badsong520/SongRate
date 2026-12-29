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
