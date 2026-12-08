export interface ScheduleChangeEvent {
  seq: number | null;
  source: string;
  updatedAt: string;
}

type ChannelListener = (event: ScheduleChangeEvent) => void;

export class ScheduleEventHub {
  private readonly channels = new Map<string, Set<ChannelListener>>();

  subscribe(channel: string, listener: ChannelListener): () => void {
    let listeners = this.channels.get(channel);
    if (!listeners) {
      listeners = new Set();
      this.channels.set(channel, listeners);
    }
    listeners.add(listener);
    return () => {
      const current = this.channels.get(channel);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.channels.delete(channel);
      }
    };
  }

  publish(channel: string, event: ScheduleChangeEvent): void {
    const listeners = this.channels.get(channel);
    if (!listeners || listeners.size === 0) {
      return;
    }
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // Ignore broken subscriber callback
      }
    }
  }

  listenerCount(channel?: string): number {
    if (channel !== undefined) {
      return this.channels.get(channel)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.channels.values()) {
      total += set.size;
    }
    return total;
  }

  clear(): void {
    this.channels.clear();
  }
}
