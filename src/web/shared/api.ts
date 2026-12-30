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

export interface LiveLinkHandlers {
  /** Called with false when the live socket closes, true when it opens again. */
  onLink?: (connected: boolean) => void;
}

export function connectLive(onState: (state: LiveState) => void, handlers?: LiveLinkHandlers): () => void {
  let closed = false;
  let socket: WebSocket | null = null;
  let retry: number | null = null;
  let watchdog: number | null = null;
  let lastMessageAt = Date.now();
  let attempt = 0;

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
      attempt = 0;
      handlers?.onLink?.(true);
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
      handlers?.onLink?.(false);
      if (!closed) {
        // Backoff 1, 2, 4, 8, 16, 30 s (then stays at 30 s), ±10% jitter.
        const base = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5));
        const delay = Math.min(30000, Math.round(base * (0.9 + Math.random() * 0.2)));
        attempt += 1;
        retry = window.setTimeout(open, delay);
      }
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
