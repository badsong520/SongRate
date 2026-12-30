import type { AdapterStatus } from "../../shared/types.js";
import { mapTikTokChat } from "./normalize.js";
import { backoffMs, type ChatAdapter, type ChatHandler } from "./types.js";

interface TikTokConnectionLike {
  connect: () => Promise<unknown>;
  disconnect: () => void;
  on: (event: string, handler: (data: Record<string, unknown>) => void) => void;
}

export class TikTokChatAdapter implements ChatAdapter {
  readonly id = "tiktok";
  private username: string;
  private apiKey: string;
  private handler: ChatHandler;
  private connection: TikTokConnectionLike | null = null;
  private stopped = true;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private status: AdapterStatus = {
    id: "tiktok",
    label: "TikTok",
    status: "disconnected",
    detail: "Idle",
  };

  constructor(username: string, handler: ChatHandler, apiKey = "") {
    this.username = username.replace(/^@/, "").trim();
    this.apiKey = apiKey.trim();
    this.handler = handler;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    try {
      this.connection?.disconnect();
    } catch {
      // ignore
    }
    this.connection = null;
    this.status = { ...this.status, status: "disconnected", detail: "Stopped" };
  }

  getStatus(): AdapterStatus {
    return this.status;
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    if (!this.username) {
      this.status = { ...this.status, status: "error", detail: "TikTok username required" };
      return;
    }
    this.status = { ...this.status, status: "connecting", detail: `@${this.username}` };

    try {
      const mod = (await import("tiktok-live-connector")) as unknown as {
        TikTokLiveConnection: new (username: string, options?: Record<string, unknown>) => TikTokConnectionLike;
        WebcastEvent?: { CHAT?: string };
        ControlEvent?: { DISCONNECTED?: string; ERROR?: string };
      };
      const connection = new mod.TikTokLiveConnection(this.username, {
        processInitialData: false,
        enableExtendedGiftInfo: false,
        ...(this.apiKey ? { apiKey: this.apiKey, signApiKey: this.apiKey } : {}),
      });
      this.connection = connection;
      const chatEvent = mod.WebcastEvent?.CHAT || "chat";

      connection.on(chatEvent, (data) => {
        const event = mapTikTokChat(data);
        if (event) this.handler(event);
      });

      connection.on(mod.ControlEvent?.DISCONNECTED || "disconnected", () => {
        if (!this.stopped) this.scheduleReconnect("Disconnected");
      });
      connection.on(mod.ControlEvent?.ERROR || "error", (err) => {
        this.status = {
          ...this.status,
          status: "error",
          detail: String((err as { message?: string }).message || err || "TikTok error"),
        };
      });

      await connection.connect();
      this.attempt = 0;
      this.status = {
        ...this.status,
        status: "connected",
        detail: `Live chat @${this.username}`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const missing = /Cannot find package|Cannot find module|ERR_MODULE_NOT_FOUND/.test(message);
      this.status = {
        ...this.status,
        status: "error",
        detail: missing
          ? "TikTok 直连组件 tiktok-live-connector 未安装（可选依赖）。推荐改用 SongRate Companion 轻量浏览器扩展推送 TikTok 网页弹幕，或把弹幕推到 /api/chat/ingest。 / tiktok-live-connector is not installed (optional dependency). Use the SongRate Companion browser extension to forward TikTok web chat, or push chat to /api/chat/ingest."
          : message,
      };
      if (!missing) this.scheduleReconnect(message);
    }
  }

  private scheduleReconnect(detail: string): void {
    if (this.stopped || this.reconnectTimer) return;
    this.status = { ...this.status, status: "connecting", detail };
    const wait = backoffMs(this.attempt++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, wait);
  }
}
