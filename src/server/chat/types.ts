import type { AdapterStatus, ChatEvent } from "../../shared/types.js";

export type ChatHandler = (event: ChatEvent) => void;

export interface ChatAdapter {
  readonly id: string;
  start(): Promise<void> | void;
  stop(): Promise<void> | void;
  getStatus(): AdapterStatus;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function backoffMs(attempt: number, cap = 30_000): number {
  return Math.min(cap, 1000 * 2 ** Math.min(attempt, 5));
}
