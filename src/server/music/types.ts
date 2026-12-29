import type { AdapterStatus, PlaybackSnapshot } from "../../shared/types.js";

export interface MusicSource {
  readonly id: string;
  start(): Promise<void> | void;
  stop(): Promise<void> | void;
  getSnapshot(): PlaybackSnapshot;
  getStatus(): AdapterStatus;
}

export type PlaybackListener = (snapshot: PlaybackSnapshot) => void;
