/** A bounded expiring registry of rate-limit buckets; the account guard shares one across all account routes. Keys never contain raw addresses or IPs. */
export class AuthBudgets {
  private readonly buckets = new Map<string, { until: number; count: number }>();
  /** Opt-in overflow admits untracked calls at capacity; exhausted tracked keys still refuse. */
  constructor(private readonly capacity: number, private readonly overflow: 'deny' | 'allow' = 'deny') {}
  /** Buckets in creation order, one FIFO per window length: within a FIFO the head always expires first. */
  private readonly queues = new Map<number, { keys: string[]; head: number }>();
  /** Each key is `[key, max, windowMs]`; the window defaults to one minute. A key must always use the same window. */
  take(keys: [string, number, number?][], now: number): boolean {
    for (const q of this.queues.values()) {
      while (q.head < q.keys.length) {
        const key = q.keys[q.head];
        if (key === undefined) break;
        const b = this.buckets.get(key);
        if (b && b.until > now) break;
        this.buckets.delete(key); q.head++;
      }
      if (q.head > 1024 && q.head * 2 > q.keys.length) { q.keys.splice(0, q.head); q.head = 0; }
    }
    // Refuse before any insert or increment when a bucket of this call is already at its limit.
    for (const [key,max] of keys) if ((this.buckets.get(key)?.count ?? 0) + 1 > max) return false;
    const missing = keys.filter(([k]) => !this.buckets.has(k)).length;
    if (this.buckets.size + missing > this.capacity) return this.overflow === 'allow';
    for (const [key,,windowMs = 60000] of keys) {
      const b = this.buckets.get(key);
      if (b) { b.count++; continue; }
      this.buckets.set(key,{ until: now+windowMs, count: 1 });
      let q = this.queues.get(windowMs); if (!q) this.queues.set(windowMs, q = { keys: [], head: 0 });
      q.keys.push(key);
    }
    return true;
  }
  get size(): number { return this.buckets.size; }
}
