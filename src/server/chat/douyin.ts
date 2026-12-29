import type { AdapterStatus } from "../../shared/types.js";
import { parseDouyinChat } from "./normalize.js";
import { backoffMs, type ChatAdapter, type ChatHandler } from "./types.js";

export function buildDouyinWsUrl(base: string, roomId: string): string {
  const trimmed = base.trim();
  if (!roomId.trim()) return trimmed;
  if (trimmed.includes("{roomId}")) return trimmed.replaceAll("{roomId}", roomId.trim());
  if (trimmed.endsWith("/")) return `${trimmed}${roomId.trim()}`;
  if (/\/ws\/?$/.test(trimmed)) return `${trimmed.replace(/\/$/, "")}/${roomId.trim()}`;
  return trimmed;
}

export class DouyinBridgeAdapter implements ChatAdapter {
  readonly id = "douyin";
  private url: string;
  private handler: ChatHandler;
  private socket: WebSocket | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = true;
  private attempt = 0;
  private status: AdapterStatus = {
    id: "douyin",
    label: "Douyin",
    status: "disconnected",
    detail: "Idle",
  };

  constructor(url: string, handler: ChatHandler) {
    this.url = url;
    this.handler = handler;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.socket?.close();
    this.socket = null;
    this.status = { ...this.status, status: "disconnected", detail: "Stopped" };
  }

  getStatus(): AdapterStatus {
    return this.status;
  }

  private connect(): void {
    if (this.stopped) return;
    if (!this.url) {
      this.status = {
        ...this.status,
        status: "error",
        detail: "Set a Douyin bridge WebSocket URL, or POST chat to /api/chat/ingest",
      };
      return;
    }
    this.status = { ...this.status, status: "connecting", detail: this.url };
    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.addEventListener("open", () => {
      this.attempt = 0;
      this.status = { ...this.status, status: "connected", detail: `Bridge ${this.url}` };
      this.pingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send("ping");
      }, 30_000);
    });

    socket.addEventListener("message", (event) => {
      const chat = parseDouyinChat(String(event.data));
      if (chat) this.handler(chat);
    });

    socket.addEventListener("close", () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      this.socket = null;
      if (this.stopped) return;
      this.status = { ...this.status, status: "connecting", detail: "Reconnecting bridge" };
      this.scheduleReconnect();
    });

    socket.addEventListener("error", () => {
      this.status = {
        ...this.status,
        status: "error",
        detail: "Douyin bridge unreachable. Start douyinLive / DouyinLiveWebFetcher and retry.",
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    const wait = backoffMs(this.attempt++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, wait);
  }
}
