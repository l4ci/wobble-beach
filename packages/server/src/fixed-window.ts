/** Message and byte limits for one key's window. */
export interface WindowLimits { messages: number; bytes: number }

interface Counter { windowStart: number; messages: number; bytes: number }

/**
 * Counts messages and bytes per key over a fixed window (in memory; a restart clears it). `take` is false once a call would pass a limit.
 * With `chargeRefused` a refused call still counts, so a flooding key stays refused for the window.
 */
export function createFixedWindow(now: () => number, windowMs: number, limits: WindowLimits, chargeRefused: boolean) {
  const counters = new Map<string, Counter>();
  return {
    take(key: string, bytes: number): boolean {
      const t = now();
      let c = counters.get(key);
      if (!c || t - c.windowStart >= windowMs) { c = { windowStart: t, messages: 0, bytes: 0 }; counters.set(key, c); }
      const fits = c.messages + 1 <= limits.messages && c.bytes + bytes <= limits.bytes;
      if (fits || chargeRefused) { c.messages++; c.bytes += bytes; }
      return fits;
    },
    /** Drops the counters whose window is over, so a long-lived server does not keep every address it ever saw. */
    prune(): void {
      const t = now();
      for (const [k, c] of counters) if (t - c.windowStart >= windowMs) counters.delete(k);
    },
    release(key: string): void { counters.delete(key); },
  };
}
