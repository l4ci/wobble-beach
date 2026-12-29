const HOUR_MS = 60 * 60 * 1000;

/** A total of messages an hour over all addresses, in memory. A network that already sent stops at `repeats`, so it cannot use up what the others need. */
export function createHourlyTotal(now: () => number, limits: { total: number; repeats: number }) {
  let start = now(), taken = 0;
  const seen = new Set<string>();
  return (network: string): boolean => {
    if (now() - start >= HOUR_MS) { start = now(); taken = 0; seen.clear(); }
    if (taken >= (seen.has(network) ? limits.repeats : limits.total)) return false;
    taken++; seen.add(network);
    return true;
  };
}
