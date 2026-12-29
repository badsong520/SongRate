import WebSocket from "ws";
import type { AdapterStatus } from "../../shared/types.js";
import { parseBilibiliDanmaku } from "./normalize.js";
import {
  decodeJsonPayloads,
  encodePacket,
  OP_AUTH,
  OP_HEARTBEAT,
} from "./bilibiliProtocol.js";
import { BILIBILI_UA, getBilibiliLoginUid, getDanmuInfo, resolveRoomId } from "./bilibiliWbi.js";
import { backoffMs, type ChatAdapter, type ChatHandler } from "./types.js";

export class BilibiliChatAdapter implements ChatAdapter {
  readonly id = "bilibili";
  private roomInput: string;
  private sessdata: string;
  private handler: ChatHandler;
  private socket: InstanceType<typeof WebSocket> | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = true;
  private attempt = 0;
  private status: AdapterStatus = {
    id: "bilibili",
    label: "Bilibili",
    status: "disconnected",
    detail: "Idle",
  };

  constructor(roomId: string, handler: ChatHandler, sessdata = "") {
    this.roomInput = roomId.trim();
    this.sessdata = sessdata.trim();
    this.handler = handler;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.heartbeat = null;
    this.reconnectTimer = null;
    this.socket?.close();
    this.socket = null;
    this.status = { ...this.status, status: "disconnected", detail: "Stopped" };
  }

  getStatus(): AdapterStatus {
    return this.status;
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    if (!this.roomInput) {
      this.status = { ...this.status, status: "error", detail: "Room ID required" };
      return;
    }
    this.status = { ...this.status, status: "connecting", detail: `Room ${this.roomInput}` };
    try {
      const roomId = await resolveRoomId(this.roomInput, this.sessdata);
      const info = await getDanmuInfo(roomId, this.sessdata);
      const loginUid = await getBilibiliLoginUid(this.sessdata);
      const url = `wss://${info.host}:${info.port}/sub`;
      const socket = new WebSocket(url, {
        headers: {
          "User-Agent": BILIBILI_UA,
          Origin: "https://live.bilibili.com",
          Cookie: info.cookie,
        },
      });
      this.socket = socket;

      socket.on("open", () => {
        const auth = {
          uid: loginUid,
          roomid: roomId,
          protover: 3,
          platform: "web",
          type: 2,
          key: info.token,
        };
        socket.send(encodePacket(OP_AUTH, JSON.stringify(auth), 1));
        this.heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(encodePacket(OP_HEARTBEAT, "[object Object]", 1));
          }
        }, 30_000);
        this.attempt = 0;
        this.status = {
          ...this.status,
          status: "connected",
          detail: `Room ${roomId} @ ${info.host}`,
        };
      });

      socket.on("message", (data) => {
        const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        for (const payload of decodeJsonPayloads(buffer)) {
          const chat = parseBilibiliDanmaku(payload);
          if (chat) this.handler(chat);
        }
      });

      socket.on("close", () => this.handleDrop("Socket closed"));
      socket.on("error", () => {
        this.status = { ...this.status, status: "error", detail: "Bilibili socket error" };
      });
    } catch (error) {
      this.status = {
        ...this.status,
        status: "error",
        detail: error instanceof Error ? error.message : String(error),
      };
      this.scheduleReconnect();
    }
  }

  private handleDrop(detail: string): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.socket = null;
    if (this.stopped) return;
    this.status = { ...this.status, status: "connecting", detail };
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    const wait = backoffMs(this.attempt++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, wait);
  }
}
