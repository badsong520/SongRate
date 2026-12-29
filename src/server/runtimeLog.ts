import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

export interface RuntimeLogOptions {
  maxBytes?: number;
  /** Number of rotated files kept beside the active log (songrate-runtime.log.1 .. .N). */
  rotatedFiles?: number;
}

/**
 * Lightweight rotating runtime log written to <dataDir>/logs/songrate-runtime.log.
 * Logging never throws: a failed write is swallowed so the live app keeps running.
 */
export class RuntimeLog {
  readonly filePath: string;
  private readonly dir: string;
  private readonly maxBytes: number;
  private readonly rotatedFiles: number;

  constructor(dataDir: string, options: RuntimeLogOptions = {}) {
    this.dir = join(dataDir, "logs");
    this.filePath = join(this.dir, "songrate-runtime.log");
    this.maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
    this.rotatedFiles = options.rotatedFiles ?? 2;
  }

  log(event: string, detail?: Record<string, unknown> | string): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      const payload =
        detail === undefined ? "" : typeof detail === "string" ? " " + detail : " " + safeJson(detail);
      const line = new Date().toISOString() + " [" + event + "]" + payload + "\n";
      this.rotateIfNeeded(Buffer.byteLength(line));
      appendFileSync(this.filePath, line, "utf8");
    } catch {
      // Never let logging break the app.
    }
  }

  private rotateIfNeeded(incomingBytes: number): void {
    let size = 0;
    try {
      size = statSync(this.filePath).size;
    } catch {
      return;
    }
    if (size + incomingBytes <= this.maxBytes) return;
    const oldest = this.filePath + "." + this.rotatedFiles;
    if (existsSync(oldest)) rmSync(oldest, { force: true });
    for (let index = this.rotatedFiles - 1; index >= 1; index -= 1) {
      const from = this.filePath + "." + index;
      if (existsSync(from)) renameSync(from, this.filePath + "." + (index + 1));
    }
    if (this.rotatedFiles >= 1) renameSync(this.filePath, this.filePath + ".1");
    else rmSync(this.filePath, { force: true });
  }
}

function safeJson(value: Record<string, unknown>): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
