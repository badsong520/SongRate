import type { AdapterStatus, ConnectionSettings } from "./types.js";

export type PreviewMode = "black" | "live" | "capture";

export type LivePreviewSource =
  | { kind: "none" }
  | { kind: "embed"; platform: "twitch" | "bilibili"; roomId: string; url: string }
  | { kind: "unsupported"; platform: "douyin" | "tiktok"; roomId: string };

export function getLivePreviewSource(
  platform: string | null | undefined,
  roomId: string | null | undefined,
  hostname = "127.0.0.1",
): LivePreviewSource {
  const id = (roomId ?? "").trim();
  if (platform === "douyin" || platform === "tiktok") {
    return { kind: "unsupported", platform, roomId: id };
  }
  if (!id) return { kind: "none" };
  if (platform === "twitch") {
    const channel = id.replace(/^@/, "").toLowerCase();
    if (!channel) return { kind: "none" };
    return {
      kind: "embed",
      platform,
      roomId: channel,
      url: `https://player.twitch.tv/?channel=${encodeURIComponent(channel)}&parent=${hostname}&parent=127.0.0.1&parent=localhost&muted=true&autoplay=true`,
    };
  }
  if (platform === "bilibili") {
    return {
      kind: "embed",
      platform,
      roomId: id,
      url: `https://www.bilibili.com/blackboard/live/live-activity-player.html?cid=${encodeURIComponent(id)}&quality=0`,
    };
  }
  return { kind: "none" };
}

export function resolveConnectedPreview(
  adapters: readonly AdapterStatus[],
  connections: ConnectionSettings | undefined,
  hostname: string,
  preferred?: string | null,
): LivePreviewSource {
  if (!connections) return { kind: "none" };
  const connected = adapters.filter((adapter) => adapter.status === "connected");
  const ordered = preferred
    ? [...connected.filter((a) => a.id === preferred), ...connected.filter((a) => a.id !== preferred)]
    : connected;
  for (const adapter of ordered) {
    const id =
      adapter.id === "twitch" ? connections.twitchChannel :
      adapter.id === "bilibili" ? connections.bilibiliRoomId :
      adapter.id === "douyin" ? connections.douyinRoomId :
      adapter.id === "tiktok" ? connections.tiktokUsername : "";
    const source = getLivePreviewSource(adapter.id, id, hostname);
    if (source.kind !== "none") return source;
  }
  return { kind: "none" };
}

export function parseOverlayBackground(search: string): "transparent" | "black" | "preview" | "dark" | "grid" {
  const bg = new URLSearchParams(search).get("bg");
  return bg === "black" || bg === "preview" || bg === "dark" || bg === "grid" ? bg : "transparent";
}

export function buildBlackPreviewUrl(origin: string): string {
  return origin.replace(/\/+$/, "") + "/overlay?bg=black";
}

/** Default visual insets for the minimal widget on full-size canvases. */
export const MINIMAL_DEFAULT_LEFT = 56;
export const MINIMAL_DEFAULT_BOTTOM = 140;

export function fitOverlayModule(options: {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  viewportWidth: number;
  viewportHeight: number;
  position: string;
  isDefault: boolean;
  dockSide?: "left" | "right" | null;
  /** Unscaled overflow of the cover beyond the widget's left and bottom edges. */
  coverLeftOverflow?: number;
  coverBottomOverflow?: number;
}): { x: number; y: number; scale: number } {
  const vw = Math.max(1, options.viewportWidth);
  const vh = Math.max(1, options.viewportHeight);
  const width = Math.max(1, options.width);
  const height = Math.max(1, options.height);
  const compact = vw < 960 || vh < 540;
  const margin = Math.min(vw < 700 || vh < 400 ? 8 : 12, vw / 10, vh / 10);
  const requested = Number.isFinite(options.scale) && options.scale > 0 ? options.scale : 1;
  const scale = Math.max(0.01, Math.min(requested, (vw - margin * 2) / width, (vh - margin * 2) / height));
  const visualWidth = width * scale;
  const visualHeight = height * scale;
  let { x, y } = options;

  if (options.isDefault && !compact && options.position === "bottom-left") {
    const leftOverflow = Math.max(0, options.coverLeftOverflow ?? 0);
    const bottomOverflow = Math.max(0, options.coverBottomOverflow ?? 0);
    x = MINIMAL_DEFAULT_LEFT + leftOverflow * scale;
    y = vh - MINIMAL_DEFAULT_BOTTOM - (height + bottomOverflow) * scale;
  } else if (options.isDefault) {
    if (options.position === "center" && (compact || scale < requested)) {
      x = (vw - visualWidth) / 2;
      y = (vh - visualHeight) / 2;
    } else if (options.position === "bottom-right" || options.position === "top-right") {
      x = vw - visualWidth - (compact ? margin : 16);
    } else if (compact) {
      x = margin;
    }
    if (compact) {
      if (options.position.startsWith("bottom")) y = vh - visualHeight - margin;
      else if (options.position.startsWith("top")) y = margin;
    }
  } else if (options.dockSide === "right") {
    x = vw - visualWidth - margin;
  }

  return {
    x: Math.min(Math.max(margin, Number.isFinite(x) ? x : margin), Math.max(margin, vw - visualWidth - margin)),
    y: Math.min(Math.max(margin, Number.isFinite(y) ? y : margin), Math.max(margin, vh - visualHeight - margin)),
    scale,
  };
}
