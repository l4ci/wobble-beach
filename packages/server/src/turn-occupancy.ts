/** coturn's Prometheus gauge for live allocations (one series per transport type). */
const METRIC = /^turn_total_allocations(?:\{[^}]*\})?\s+(\d+(?:\.\d+)?)\s*$/;

/** Sums every `turn_total_allocations` series; undefined when the metric is absent. */
export function parseRelayAllocations(text: string): number | undefined {
  let total: number | undefined;
  for (const line of text.split('\n')) {
    const m = METRIC.exec(line.trim());
    if (m) total = (total ?? 0) + Number(m[1]);
  }
  return total;
}

interface OccupancyOptions { url: string; now(): number; fetchText(url: string): Promise<string>; intervalMs: number; staleMs: number }

/**
 * Last known coturn allocation count. `read()` is synchronous so credential issuance stays synchronous;
 * a reading older than `staleMs` (coturn or the scrape is down) is dropped and the credential ledger decides alone.
 */
export function createRelayOccupancy({ url, now, fetchText, intervalMs, staleMs }: OccupancyOptions) {
  let reading: { value: number; at: number } | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    read(): number | undefined { return reading && now() - reading.at <= staleMs ? reading.value : undefined; },
    async poll(): Promise<void> {
      try {
        const value = parseRelayAllocations(await fetchText(url));
        if (value !== undefined) reading = { value, at: now() };
      } catch { /* keep the previous reading until it goes stale */ }
    },
    start() {
      if (timer) return;
      void this.poll();
      timer = setInterval(() => void this.poll(), intervalMs);
      timer.unref();
    },
    stop() { if (timer) clearInterval(timer); timer = undefined; },
  };
}

export function fetchMetrics(url: string): Promise<string> {
  return fetch(url, { signal: AbortSignal.timeout(2_000) }).then(r => { if (!r.ok) throw new Error(`metrics ${r.status}`); return r.text(); });
}
