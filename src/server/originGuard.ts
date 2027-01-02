import type { IncomingMessage } from "node:http";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const EXTENSION = /^(chrome|moz)-extension:\/\//;

function hostname(value: string): string {
  try {
    return new URL(value).hostname;
  } catch {
    return "";
  }
}

/**
 * Blocks other websites from driving the local server.
 * No Origin header = local programs / same-origin GET, which stay allowed.
 */
export function isTrustedRequest(req: IncomingMessage, bindHost: string): boolean {
  const host = req.headers.host || "";
  // DNS rebinding: a loopback-bound server must only be addressed by a loopback name.
  if (LOOPBACK.has(bindHost) && !LOOPBACK.has(hostname(`http://${host}`))) return false;

  const origin = req.headers.origin;
  if (!origin) return req.headers["sec-fetch-site"] !== "cross-site" || req.headers["sec-fetch-mode"] === "navigate";
  if (EXTENSION.test(origin) || LOOPBACK.has(hostname(origin))) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
