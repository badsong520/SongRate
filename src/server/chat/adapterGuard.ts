/**
 * Tracks which chat adapter "generation" is allowed to deliver messages.
 * Every connect / disconnect bumps the generation, so callbacks from an adapter that was
 * stopped, replaced, or belonged to a previous platform/room are silently dropped.
 */
export class AdapterSessionGuard {
  private counter = 0;
  private active = new Map<string, number>();
  private dropped = 0;

  /** Register a new adapter for a platform and return its generation token. */
  begin(platform: string): number {
    const generation = ++this.counter;
    this.active.set(platform, generation);
    return generation;
  }

  /** Invalidate a platform's current adapter (disconnect / replaced). */
  end(platform: string): void {
    this.active.delete(platform);
  }

  /** Invalidate every adapter (platform switch). */
  endAll(): void {
    this.active.clear();
  }

  isCurrent(platform: string, generation: number): boolean {
    return this.active.get(platform) === generation;
  }

  activePlatforms(): string[] {
    return [...this.active.keys()];
  }

  get droppedCount(): number {
    return this.dropped;
  }

  /** Wrap a chat handler so stale generations never reach the rating engine. */
  wrap<T>(platform: string, generation: number, handler: (event: T) => void): (event: T) => void {
    return (event: T) => {
      if (!this.isCurrent(platform, generation)) {
        this.dropped += 1;
        return;
      }
      handler(event);
    };
  }
}
