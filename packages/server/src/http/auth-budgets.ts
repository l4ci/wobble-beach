type BudgetKey = [string, number, number?];

/** A bounded expiring registry of rate-limit buckets. Keys never contain raw addresses or IPs. */
export class AuthBudgets {
  private readonly buckets = new Map<string, { until: number; count: number }>();
  /** `skip-new` preserves live counters but omits new keys at capacity; used by mail addresses and registration networks. */
  constructor(private readonly capacity: number, private readonly overflow: 'refuse' | 'skip-new' = 'refuse') {}
  /** Buckets in creation order, one FIFO per window length: within a FIFO the head always expires first. */
  private readonly queues = new Map<number, { keys: string[]; head: number }>();
  /** Each key is `[key, max, windowMs]`; the window defaults to one minute. A key must always use the same window. */
  take(keys: BudgetKey[], now: number): boolean {
    return AuthBudgets.takeAll([[this, keys]], now);
  }
  /** Atomically charge distinct registries: a refusal leaves every registry's counts unchanged. Supply each registry once. */
  static takeAll(groups: [AuthBudgets, BudgetKey[]][], now: number): boolean {
    if (!groups.every(([registry, keys]) => registry.allows(keys, now))) return false;
    for (const [registry, keys] of groups) registry.charge(keys, now);
    return true;
  }
  private allows(keys: BudgetKey[], now: number): boolean {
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
    return this.overflow === 'skip-new' || this.buckets.size + missing <= this.capacity;
  }
  private charge(keys: BudgetKey[], now: number): void {
    for (const [key,,windowMs = 60000] of keys) {
      const b = this.buckets.get(key);
      if (b) { b.count++; continue; }
      if (this.buckets.size >= this.capacity) continue;
      this.buckets.set(key,{ until: now+windowMs, count: 1 });
      let q = this.queues.get(windowMs); if (!q) this.queues.set(windowMs, q = { keys: [], head: 0 });
      q.keys.push(key);
    }
  }
  get size(): number { return this.buckets.size; }
}
