import type { AppSettings, LiveState } from "../../shared/types";

export async function fetchState(): Promise<LiveState> {
  const response = await fetch("/api/state");
  return response.json();
}

export async function fetchSettings(): Promise<AppSettings> {
  const response = await fetch("/api/settings");
  return response.json();
}

export async function saveSettings(patch: Partial<AppSettings> | Record<string, unknown>): Promise<AppSettings> {
  const response = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  return response.json();
}

export interface ApiResult {
  ok: boolean;
  status: number;
  error?: string;
  reason?: string;
  data: Record<string, unknown>;
}

/** POST JSON and report HTTP failures instead of silently swallowing them. */
export async function post(path: string, body?: unknown): Promise<ApiResult> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    let data: Record<string, unknown> = {};
    try {
      const parsed = (await response.json()) as unknown;
      if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
    } catch {
      // Non-JSON body.
    }
    const ok = response.ok && data.ok !== false;
    return {
      ok,
      status: response.status,
      error: typeof data.error === "string" ? data.error : ok ? undefined : `HTTP ${response.status}`,
      reason: typeof data.reason === "string" ? data.reason : undefined,
      data,
    };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error), data: {} };
  }
}

export function connectLive(onState: (state: LiveState) => void): () => void {
  let closed = false;
  let socket: WebSocket | null = null;
  let retry: number | null = null;
  let watchdog: number | null = null;
  let lastMessageAt = Date.now();

  const clearWatchdog = () => {
    if (watchdog !== null) {
      window.clearInterval(watchdog);
      watchdog = null;
    }
  };

  const open = () => {
    if (closed) return;
    clearWatchdog();
    const protocol = location.protocol === "https:" ? "wss" : "ws";
    const current = new WebSocket(`${protocol}://${location.host}/ws/live`);
    socket = current;
    lastMessageAt = Date.now();
    current.onopen = () => {
      lastMessageAt = Date.now();
    };
    current.onmessage = (event) => {
      lastMessageAt = Date.now();
      try {
        const payload = JSON.parse(String(event.data)) as { type?: string; state?: LiveState };
        if (payload.state) onState(payload.state);
      } catch {
        // ignore
      }
    };
    current.onclose = () => {
      clearWatchdog();
      if (!closed) retry = window.setTimeout(open, 1200);
    };
    watchdog = window.setInterval(() => {
      if (closed || socket !== current) return;
      if (current.readyState === WebSocket.OPEN && Date.now() - lastMessageAt > 6000) {
        current.close();
      }
    }, 2000);
  };

  open();
  return () => {
    closed = true;
    clearWatchdog();
    if (retry) window.clearTimeout(retry);
    socket?.close();
  };
}

export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value.toFixed(1);
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
