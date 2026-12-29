import WebSocket from "ws";
import type { AdapterDiagnostics, AdapterStatus, ChatAuthMode } from "../../shared/types.js";
import { parseBilibiliDanmaku } from "./normalize.js";
import {
  buildAuthPayload,
  decodeFrames,
  encodePacket,
  OP_AUTH,
  OP_AUTH_REPLY,
  OP_HEARTBEAT,
} from "./bilibiliProtocol.js";
import {
  BILIBILI_UA,
  type DanmuHost,
  getBilibiliBuvid,
  getBilibiliLoginUid,
  getDanmuInfo,
  resolveRoomId,
} from "./bilibiliWbi.js";
import { backoffMs, type ChatAdapter, type ChatHandler } from "./types.js";

export const BILIBILI_AUTH_TIMEOUT_MS = 10_000;

export type BilibiliLogFn = (event: string, detail?: Record<string, unknown>) => void;

export class BilibiliChatAdapter implements ChatAdapter {
  readonly id = "bilibili";
  private roomInput: string;
  private sessdata: string;
  private handler: ChatHandler;
  private socket: InstanceType<typeof WebSocket> | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private authTimer: NodeJS.Timeout | null = null;
  private stopped = true;
  private attempt = 0;
  private hostIndex = 0;
  private currentHosts: DanmuHost[] = [];
  private log: BilibiliLogFn;
  private diagnostics: AdapterDiagnostics;
  private status: AdapterStatus = {
    id: "bilibili",
    label: "Bilibili",
    status: "disconnected",
    detail: "Idle",
  };

  constructor(roomId: string, handler: ChatHandler, sessdata = "", log?: BilibiliLogFn) {
    this.roomInput = roomId.trim();
    this.sessdata = sessdata.trim();
    this.handler = handler;
    this.log = log ?? (() => {});
    this.diagnostics = {
      packetsReceived: 0,
      danmuCount: 0,
      lastMessageAt: null,
      lastError: null,
      authMode: this.sessdata ? "authenticated" : "anonymous",
    };
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.hostIndex = 0;
    this.currentHosts = [];
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
    this.status = { ...this.status, status: "disconnected", detail: "Stopped" };
    this.log("bilibili.disconnect", { room: this.roomInput });
  }

  getStatus(): AdapterStatus {
    return { ...this.status, diagnostics: { ...this.diagnostics } };
  }

  private clearTimers(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.authTimer) clearTimeout(this.authTimer);
    this.heartbeat = null;
    this.reconnectTimer = null;
    this.authTimer = null;
  }

  private setError(detail: string): void {
    this.diagnostics.lastError = detail;
    this.status = { ...this.status, status: "error", detail };
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    if (!this.roomInput) {
      this.setError("Room ID required");
      return;
    }
    this.status = { ...this.status, status: "connecting", detail: "Room " + this.roomInput };
    try {
      const roomId = await resolveRoomId(this.roomInput, this.sessdata);
      const info = await getDanmuInfo(roomId, this.sessdata);
      const loginUid = await getBilibiliLoginUid(this.sessdata);
      const buvid = await getBilibiliBuvid(this.sessdata);
      const authMode: ChatAuthMode = this.sessdata && loginUid > 0 ? "authenticated" : "anonymous";
      this.diagnostics.authMode = authMode;
      if (this.stopped) return;
      const hosts = info.hosts?.length ? info.hosts : [{ host: info.host, port: info.port }];
      this.currentHosts = hosts;
      this.hostIndex %= hosts.length;
      const hostIndex = this.hostIndex;
      const selected = hosts[hostIndex]!;
      const url = "wss://" + selected.host + ":" + selected.port + "/sub";
      this.log("bilibili.connecting", {
        room: roomId,
        hostIndex,
        host: selected.host,
        port: selected.port,
        hostCount: hosts.length,
      });
      let socket: InstanceType<typeof WebSocket>;
      try {
        socket = new WebSocket(url, {
          headers: {
            "User-Agent": BILIBILI_UA,
            Origin: "https://live.bilibili.com",
            Cookie: info.cookie,
          },
        });
      } catch (error) {
        this.rotateHost("WebSocket creation failed");
        throw error;
      }
      this.socket = socket;
      let authed = false;

      socket.on("open", () => {
        if (this.socket !== socket) return;
        const auth = buildAuthPayload({ uid: loginUid, roomid: roomId, key: info.token, buvid });
        socket.send(encodePacket(OP_AUTH, auth, 1));
        this.log("bilibili.auth_sent", { room: roomId, hostIndex, host: selected.host, authMode, buvid: Boolean(buvid) });
        this.heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(encodePacket(OP_HEARTBEAT, "[object Object]", 1));
          }
        }, 30_000);
        // Stay "connecting" until the auth reply confirms the join.
        this.status = {
          ...this.status,
          status: "connecting",
          detail: "Room " + roomId + " @ " + selected.host + " · waiting for auth",
        };
        if (this.authTimer) clearTimeout(this.authTimer);
        this.authTimer = setTimeout(() => {
          this.authTimer = null;
          if (authed || this.socket !== socket || this.stopped) return;
          const detail = "Bilibili auth timeout (no reply in " + BILIBILI_AUTH_TIMEOUT_MS / 1000 + "s)";
          this.setError(detail);
          this.log("bilibili.auth_timeout", { room: roomId, hostIndex, host: selected.host });
          try {
            socket.close();
          } catch {
            // ignore
          }
          this.handleDrop(detail);
        }, BILIBILI_AUTH_TIMEOUT_MS);
      });

      socket.on("message", (data) => {
        if (this.socket !== socket) return;
        this.diagnostics.packetsReceived += 1;
        const buffer = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(data as ArrayBuffer);
        let decoded;
        try {
          decoded = decodeFrames(buffer);
        } catch (error) {
          const detail = "Bilibili decode error: " + (error instanceof Error ? error.message : String(error));
          this.diagnostics.lastError = detail;
          this.log("bilibili.decode_error", { error: detail });
          return;
        }
        for (const error of decoded.errors) {
          this.diagnostics.lastError = error;
          this.log("bilibili.decode_error", { error });
        }
        for (const frame of decoded.frames) {
          if (frame.opcode === OP_AUTH_REPLY) {
            const code = Number((frame.json as { code?: unknown } | undefined)?.code ?? -1);
            if (this.authTimer) clearTimeout(this.authTimer);
            this.authTimer = null;
            if (code === 0) {
              authed = true;
              this.attempt = 0;
              this.status = {
                ...this.status,
                status: "connected",
                detail: "Room " + roomId + " @ " + selected.host,
              };
              this.log("bilibili.auth_ok", { room: roomId, hostIndex, host: selected.host, authMode });
            } else {
              const detail = "Bilibili auth rejected (code " + code + ")";
              this.setError(detail);
              this.log("bilibili.auth_failed", { room: roomId, code, hostIndex, host: selected.host });
              this.handleDrop(detail);
              try {
                socket.close();
              } catch {
                // ignore
              }
              return;
            }
            continue;
          }
          if (frame.json === undefined) continue;
          try {
            const chat = parseBilibiliDanmaku(frame.json);
            if (chat) {
              this.diagnostics.danmuCount += 1;
              this.diagnostics.lastMessageAt = Date.now();
              this.log("bilibili.danmu", { user: chat.username, message: chat.message });
              this.handler(chat);
            }
          } catch (error) {
            const detail = "Bilibili danmaku parse error: " + (error instanceof Error ? error.message : String(error));
            this.diagnostics.lastError = detail;
            this.log("bilibili.decode_error", { error: detail });
          }
        }
      });

      socket.on("close", () => {
        if (this.socket !== socket) return;
        this.handleDrop("Socket closed");
      });
      socket.on("error", (error) => {
        if (this.socket !== socket) return;
        const detail = "Bilibili socket error" + (error instanceof Error && error.message ? ": " + error.message : "");
        this.setError(detail);
        this.log("bilibili.socket_error", { error: detail, hostIndex, host: selected.host });
        this.handleDrop(detail);
        try {
          socket.terminate();
        } catch {
          // ignore
        }
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.setError(detail);
      this.log("bilibili.connect_error", { room: this.roomInput, error: detail });
      this.scheduleReconnect();
    }
  }

  private rotateHost(reason: string): void {
    if (this.stopped || this.currentHosts.length === 0) return;
    const previous = this.currentHosts[this.hostIndex % this.currentHosts.length];
    this.hostIndex = (this.hostIndex + 1) % this.currentHosts.length;
    const next = this.currentHosts[this.hostIndex];
    this.log("bilibili.host_rotate", {
      reason,
      previousHost: previous?.host,
      hostIndex: this.hostIndex,
      host: next?.host,
      hostCount: this.currentHosts.length,
    });
  }

  private handleDrop(detail: string): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.authTimer) clearTimeout(this.authTimer);
    this.heartbeat = null;
    this.authTimer = null;
    this.socket = null;
    if (this.stopped) return;
    this.rotateHost(detail);
    if (this.status.status !== "error") {
      this.status = { ...this.status, status: "connecting", detail };
    }
    this.log("bilibili.socket_closed", { detail });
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
