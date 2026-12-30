import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const RELEASES_API = "https://api.github.com/repos/badsong520/SongRate/releases?per_page=30";
export const RELEASES_PAGE = "https://github.com/badsong520/SongRate/releases";
export const VERSION_CHECK_TIMEOUT_MS = 3500;

export interface VersionCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  checkedAt: string;
  offline: boolean;
}

interface ParsedVersion {
  nums: [number, number, number];
  pre: string | null;
}

/** Parse "v0.3.0-demo" / "0.3.0" into comparable parts; null when not a version. */
export function parseVersion(value: unknown): ParsedVersion | null {
  if (typeof value !== "string") return null;
  const match = value.trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    nums: [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)],
    pre: match[4] ?? null,
  };
}

/** Semver-ish compare: numeric core first; a final release outranks its own pre-release. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i]! > pb.nums[i]! ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === null) return 1;
  if (pb.pre === null) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

export function normalizeVersion(value: string): string {
  return value.trim().replace(/^v/i, "");
}

/**
 * Pick the highest non-draft release (pre-releases included, since SongRate ships demo pre-releases).
 * Minimal Edition prefers releases tagged "-minimal-"; only when none exist does it fall back to the latest release.
 */
export function pickLatestRelease(
  releases: unknown,
  options?: { preferMinimal?: boolean },
): { version: string; url: string } | null {
  if (!Array.isArray(releases)) return null;
  if (options?.preferMinimal !== false) {
    const minimal = releases.filter(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof (item as { tag_name?: unknown }).tag_name === "string" &&
        /-minimal-/i.test((item as { tag_name: string }).tag_name),
    );
    if (minimal.length > 0) return pickLatestRelease(minimal, { preferMinimal: false });
  }
  let best: { version: string; url: string } | null = null;
  for (const item of releases) {
    if (!item || typeof item !== "object") continue;
    const release = item as { tag_name?: unknown; draft?: unknown; html_url?: unknown };
    if (release.draft === true || typeof release.tag_name !== "string") continue;
    if (!parseVersion(release.tag_name)) continue;
    const version = normalizeVersion(release.tag_name);
    if (!best || compareVersions(version, best.version) > 0) {
      const url =
        typeof release.html_url === "string" && release.html_url.startsWith("https://github.com/")
          ? release.html_url
          : `${RELEASES_PAGE}/tag/${encodeURIComponent(release.tag_name)}`;
      best = { version, url };
    }
  }
  return best;
}

export function readLocalVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "../../package.json"),
    join(here, "../package.json"),
    join(process.cwd(), "package.json"),
    join(dirname(process.execPath), "package.json"),
  ];
  for (const file of candidates) {
    try {
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: unknown; version?: unknown };
      if (pkg.name === "songrate" && typeof pkg.version === "string" && parseVersion(pkg.version)) return pkg.version;
    } catch {
      // Try the next candidate.
    }
  }
  return "0.2.0-minimal-demo";
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

/** Query GitHub releases; never throws — offline / rate-limit returns a graceful offline result. */
export async function checkForUpdate(options?: {
  currentVersion?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  now?: () => number;
}): Promise<VersionCheckResult> {
  const currentVersion = options?.currentVersion ?? readLocalVersion();
  const fetchImpl = options?.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const checkedAt = new Date(options?.now?.() ?? Date.now()).toISOString();
  const offlineResult: VersionCheckResult = {
    currentVersion,
    latestVersion: null,
    hasUpdate: false,
    releaseUrl: RELEASES_PAGE,
    checkedAt,
    offline: true,
  };
  try {
    const response = await fetchImpl(RELEASES_API, {
      headers: { "User-Agent": "SongRate", Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(options?.timeoutMs ?? VERSION_CHECK_TIMEOUT_MS),
    });
    if (!response.ok) return offlineResult;
    const latest = pickLatestRelease(await response.json(), { preferMinimal: true });
    if (!latest) return { ...offlineResult, offline: false };
    return {
      currentVersion,
      latestVersion: latest.version,
      hasUpdate: compareVersions(latest.version, currentVersion) > 0,
      releaseUrl: latest.url,
      checkedAt,
      offline: false,
    };
  } catch {
    return offlineResult;
  }
}
