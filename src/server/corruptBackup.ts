import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * JSON.parse error messages can quote a snippet of the input (for example
 * `Unexpected token 'S', "SECRET" is not valid JSON`). Persisted settings may
 * contain the Bilibili SESSDATA, so drop every quoted fragment before logging.
 */
export function summarizeParseError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/"(?:[^"\\]|\\.)*"/g, '"…"')
    .replace(/'(?:[^'\\]|\\.)*'/g, "'…'")
    .slice(0, 200);
}

function timestampSlug(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

/**
 * Copy a corrupt persistence file aside before the app falls back to defaults,
 * so the next save cannot silently destroy SESSDATA, room ids or leaderboard history.
 * Uses <path>.bak, or <path>.corrupt-<timestamp>.bak when a .bak already exists.
 */
export function backupCorruptFile(filePath: string, error: unknown): string | null {
  const primary = filePath + ".bak";
  let backupPath = primary;
  if (existsSync(primary)) {
    const stamp = timestampSlug();
    backupPath = filePath + ".corrupt-" + stamp + ".bak";
    let counter = 1;
    while (existsSync(backupPath)) {
      backupPath = filePath + ".corrupt-" + stamp + "-" + counter + ".bak";
      counter += 1;
    }
  }
  let saved: string | null = null;
  let failure = "";
  try {
    copyFileSync(filePath, backupPath);
    saved = backupPath;
  } catch (copyError) {
    failure = copyError instanceof Error ? copyError.message : String(copyError);
  }
  const summary = summarizeParseError(error);
  const message = saved
    ? "[SongRate] " + filePath + " is corrupt and could not be parsed; backed it up to " + saved + " before falling back to defaults. Parse error: " + summary
    : "[SongRate] " + filePath + " is corrupt and could not be parsed; backup failed (" + failure + "). Parse error: " + summary;
  console.warn(message);
  try {
    const logDir = join(dirname(filePath), "logs");
    mkdirSync(logDir, { recursive: true });
    appendFileSync(
      join(logDir, "songrate-runtime.log"),
      new Date().toISOString() + " [persist.corrupt] " + message + "\n",
      "utf8",
    );
  } catch {
    // Logging must never break startup.
  }
  return saved;
}

export type JsonFileRead =
  | { status: "missing" }
  | { status: "ok"; value: unknown }
  | { status: "corrupt" };

/**
 * Read and parse a JSON persistence file. A missing file is normal on first run.
 * A file that exists but cannot be read or parsed is backed up and reported.
 */
export function readJsonFileWithBackup(filePath: string): JsonFileRead {
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOENT") return { status: "missing" };
    // Exists but unreadable (for example a directory or permission error): do not copy, just warn.
    console.warn("[SongRate] Failed to read " + filePath + ": " + (error instanceof Error ? error.message : String(error)));
    return { status: "corrupt" };
  }
  try {
    return { status: "ok", value: JSON.parse(text) as unknown };
  } catch (error) {
    backupCorruptFile(filePath, error);
    return { status: "corrupt" };
  }
}
