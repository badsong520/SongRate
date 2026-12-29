export function isAddrInUse(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: unknown }).code === "EADDRINUSE",
  );
}

export function dashboardUrl(host: string, port: number): string {
  return `http://${host}:${port}/dashboard`;
}

export function stateUrl(host: string, port: number): string {
  return `http://${host}:${port}/api/state`;
}

export function alreadyRunningMessage(host: string, port: number): string {
  const url = dashboardUrl(host, port);
  return `SongRate 已在运行：${url} / SongRate is already running at ${url}`;
}

export function portConflictMessage(host: string, port: number): string {
  return [
    `端口 ${port} 已被占用，且 ${stateUrl(host, port)} 不是可用的 SongRate 实例。`,
    `Port ${port} is already in use, and ${stateUrl(host, port)} is not a healthy SongRate instance.`,
  ].join("\n");
}

export function looksLikeSongRateState(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const body = payload as Record<string, unknown>;
  return typeof body.overlayUrl === "string" && Boolean(body.settings) && typeof body.phase === "string";
}

export async function probeSongRate(url: string, timeoutMs = 1500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return false;
    return looksLikeSongRateState(await response.json());
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
