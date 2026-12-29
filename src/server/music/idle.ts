import { emptyLyric } from "../../shared/lyrics.js";
import type { AdapterStatus, PlaybackSnapshot } from "../../shared/types.js";
import type { MusicSource } from "./types.js";

/** Production placeholder when auto-detect finds no real player: stays idle, never plays demo tracks. */
export class IdleMusicSource implements MusicSource {
  readonly id = "idle";

  start(): void {}
  stop(): void {}

  getSnapshot(): PlaybackSnapshot {
    return { track: null, state: "none", positionMs: 0, updatedAt: Date.now(), lyric: emptyLyric() };
  }

  getStatus(): AdapterStatus {
    return { id: "auto", label: "Auto", status: "disconnected", detail: "Waiting for music player" };
  }
}
