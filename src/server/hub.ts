import type { WebSocket } from "ws";
import type { LiveState } from "../shared/types.js";

export class LiveHub {
  private clients = new Set<WebSocket>();

  add(socket: WebSocket): void {
    this.clients.add(socket);
    socket.on("error", () => this.clients.delete(socket));
    socket.on("close", () => this.clients.delete(socket));
  }

  broadcast(state: LiveState): void {
    const payload = JSON.stringify({ type: "state", state });
    for (const client of this.clients) {
      if (client.readyState === client.OPEN) client.send(payload);
    }
  }

  size(): number {
    return this.clients.size;
  }
}
