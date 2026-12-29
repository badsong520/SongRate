import { createHash } from "node:crypto";

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29,
  28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25,
  54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let cachedMixin: { key: string; at: number } | null = null;
let cachedBuvid3 = "";

export function mixinKey(imgKey: string, subKey: string): string {
  const raw = imgKey + subKey;
  return MIXIN_KEY_ENC_TAB.map((index) => raw[index] ?? "")
    .join("")
    .slice(0, 32);
}

export function signWbiQuery(
  params: Record<string, string>,
  mixin: string,
  wts = Math.floor(Date.now() / 1000),
): string {
  const signed: Record<string, string> = { ...params, wts: String(wts) };
  const query = Object.keys(signed)
    .sort()
    .map((key) => {
      const value = signed[key]!.replace(/[!'()*]/g, "");
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join("&");
  const wRid = createHash("md5").update(query + mixin).digest("hex");
  return `${query}&w_rid=${wRid}`;
}

async function fetchText(url: string, cookie = ""): Promise<Response> {
  return fetch(url, {
    headers: {
      "User-Agent": UA,
      Referer: "https://live.bilibili.com/",
      Origin: "https://live.bilibili.com",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    signal: AbortSignal.timeout(8000),
  });
}

export function buildBilibiliCookie(buvid3: string, sessdata = ""): string {
  const parts = [`buvid3=${buvid3}`];
  const session = sessdata.trim();
  if (session) parts.push(`SESSDATA=${session}`);
  return parts.join("; ");
}

export async function ensureBilibiliCookie(sessdata = ""): Promise<string> {
  if (!cachedBuvid3) {
    const response = await fetch("https://www.bilibili.com/", {
      headers: { "User-Agent": UA },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    const cookies = response.headers.getSetCookie?.() ?? [];
    const buvid = cookies
      .map((item) => item.split(";")[0] || "")
      .find((item) => item.startsWith("buvid3="));
    cachedBuvid3 = buvid?.slice("buvid3=".length) || `${crypto.randomUUID()}infoc`;
  }
  return buildBilibiliCookie(cachedBuvid3, sessdata);
}

/** Current buvid3 (fetched from bilibili.com, or a generated fallback). */
export async function getBilibiliBuvid(sessdata = ""): Promise<string> {
  await ensureBilibiliCookie(sessdata);
  return cachedBuvid3;
}

export async function getBilibiliLoginUid(sessdata = ""): Promise<number> {
  if (!sessdata.trim()) return 0;
  try {
    const cookie = await ensureBilibiliCookie(sessdata);
    const response = await fetchText("https://api.bilibili.com/x/web-interface/nav", cookie);
    const json = (await response.json()) as { data?: { isLogin?: boolean; mid?: number } };
    if (json.data?.isLogin && json.data.mid) return json.data.mid;
  } catch {
    // stay anonymous
  }
  return 0;
}

export async function getMixinKey(sessdata = ""): Promise<string> {
  if (cachedMixin && Date.now() - cachedMixin.at < 10 * 60 * 1000) return cachedMixin.key;
  const cookie = await ensureBilibiliCookie(sessdata);
  const response = await fetchText("https://api.bilibili.com/x/web-interface/nav", cookie);
  const json = (await response.json()) as {
    data?: { wbi_img?: { img_url?: string; sub_url?: string } };
  };
  const imgUrl = json.data?.wbi_img?.img_url || "";
  const subUrl = json.data?.wbi_img?.sub_url || "";
  const imgKey = imgUrl.split("/").pop()?.split(".")[0] || "";
  const subKey = subUrl.split("/").pop()?.split(".")[0] || "";
  if (!imgKey || !subKey) throw new Error("Failed to read Bilibili WBI keys");
  const key = mixinKey(imgKey, subKey);
  cachedMixin = { key, at: Date.now() };
  return key;
}

export async function resolveRoomId(roomId: string, sessdata = ""): Promise<number> {
  const cookie = await ensureBilibiliCookie(sessdata);
  const response = await fetchText(
    `https://api.live.bilibili.com/room/v1/Room/room_init?id=${encodeURIComponent(roomId)}`,
    cookie,
  );
  const json = (await response.json()) as { code?: number; data?: { room_id?: number } };
  if (json.code === 0 && json.data?.room_id) return json.data.room_id;
  const numeric = Number(roomId);
  if (Number.isFinite(numeric) && numeric > 0) return numeric;
  throw new Error(`Unable to resolve Bilibili room ${roomId}`);
}

export interface DanmuHost {
  host: string;
  port: number;
}

export interface DanmuInfo {
  token: string;
  host: string;
  port: number;
  hosts: Array<{ host: string; port: number }>;
  cookie: string;
}

const FALLBACK_DANMU_HOST: DanmuHost = { host: "broadcastlv.chat.bilibili.com", port: 443 };

function parsePort(value: unknown): number | null {
  if (value === undefined || value === null || value === 0) return 443;
  const port = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

function collectDanmuHosts(hostList: unknown): DanmuHost[] {
  const hosts: DanmuHost[] = [];
  const seen = new Set<string>();
  const add = (entry: DanmuHost) => {
    const key = entry.host + ":" + entry.port;
    if (seen.has(key)) return;
    seen.add(key);
    hosts.push(entry);
  };
  if (Array.isArray(hostList)) {
    for (const item of hostList) {
      if (!item || typeof item !== "object") continue;
      const record = item as { host?: unknown; wss_port?: unknown };
      if (typeof record.host !== "string") continue;
      const host = record.host.trim().toLowerCase();
      if (!host || host.length > 253 || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) continue;
      const port = parsePort(record.wss_port);
      if (port === null) continue;
      // Keep the generic default server as the final fallback.
      if (host === FALLBACK_DANMU_HOST.host && port === FALLBACK_DANMU_HOST.port) continue;
      add({ host, port });
    }
  }
  add({ ...FALLBACK_DANMU_HOST });
  return hosts;
}

export async function getDanmuInfo(roomId: number, sessdata = ""): Promise<DanmuInfo> {
  const cookie = await ensureBilibiliCookie(sessdata);
  const mixin = await getMixinKey(sessdata);
  const query = signWbiQuery({ id: String(roomId), type: "0" }, mixin);
  const response = await fetchText(
    `https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo?${query}`,
    cookie,
  );
  const json = (await response.json()) as {
    code?: number;
    message?: string;
    data?: { token?: string; host_list?: unknown };
  };
  if (json.code !== 0 || !json.data?.token) {
    throw new Error(
      `getDanmuInfo failed (${json.code ?? "unknown"} ${json.message || ""}). WBI signing is required.`,
    );
  }
  const hosts = collectDanmuHosts(json.data.host_list);
  return {
    token: json.data.token,
    host: hosts[0]!.host,
    port: hosts[0]!.port,
    hosts,
    cookie,
  };
}

export const BILIBILI_UA = UA;
