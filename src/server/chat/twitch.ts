import type { AdapterStatus } from "../../shared/types.js";
import { parseTwitchPrivmsg } from "./normalize.js";
import { backoffMs, type ChatAdapter, type ChatHandler } from "./types.js";

export class TwitchChatAdapter implements ChatAdapter {
  readonly id = "twitch";
  private channel: string;
  private handler: ChatHandler;
  private socket: WebSocket | null = null;
  private stopped = true;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private status: AdapterStatus = {
    id: "twitch",
    label: "Twitch",
    status: "disconnected",
    detail: "Idle",
  };

  constructor(channel: string, handler: ChatHandler) {
    this.channel = channel.replace(/^#/, "").trim().toLowerCase();
    this.handler = handler;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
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
    if (!this.channel) {
      this.status = { ...this.status, status: "error", detail: "Channel name required" };
      return;
    }
    this.status = { ...this.status, status: "connecting", detail: `#${this.channel}` };
    const socket = new WebSocket("wss://irc-ws.chat.twitch.tv:443");
    this.socket = socket;

    socket.addEventListener("open", () => {
      const nick = `justinfan${Math.floor(10000 + Math.random() * 80000)}`;
      socket.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      socket.send("PASS SCHMOOPIIE");
      socket.send(`NICK ${nick}`);
      socket.send(`JOIN #${this.channel}`);
      this.attempt = 0;
      this.status = { ...this.status, status: "connected", detail: `Reading #${this.channel}` };
    });

    socket.addEventListener("message", (event) => {
      const text = String(event.data);
      for (const line of text.split("\r\n")) {
        if (!line) continue;
        if (line.startsWith("PING")) {
          socket.send("PONG :tmi.twitch.tv");
          continue;
        }
        if (line.includes(" RECONNECT")) {
          socket.close();
          continue;
        }
        const chat = parseTwitchPrivmsg(line);
        if (chat) this.handler(chat);
      }
    });

    socket.addEventListener("close", () => {
      this.socket = null;
      if (this.stopped) return;
      this.status = { ...this.status, status: "connecting", detail: "Reconnecting" };
      this.scheduleReconnect();
    });

    socket.addEventListener("error", () => {
      this.status = { ...this.status, status: "error", detail: "Twitch socket error" };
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
