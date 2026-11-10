const DAY_MS = 24 * 60 * 60 * 1000;

interface Counter { windowStart: number; bytes: number }

/** Bytes per key over a fixed 24 hour window (in memory; a restart clears it). `take` is false once the key's budget is spent. */
export function createByteBudget(now: () => number, maxBytes: number) {
  const counters = new Map<string, Counter>();
  return {
    take(key: string, bytes: number): boolean {
      const t = now();
      let c = counters.get(key);
      if (!c || t - c.windowStart >= DAY_MS) { c = { windowStart: t, bytes: 0 }; counters.set(key, c); }
      if (c.bytes + bytes > maxBytes) return false;
      c.bytes += bytes;
      return true;
    },
    /** Drops the counters whose window is over, so a long-lived server does not keep every address it ever saw. */
    prune(): void {
      const t = now();
      for (const [k, c] of counters) if (t - c.windowStart >= DAY_MS) counters.delete(k);
    },
  };
}
