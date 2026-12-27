import { RELAY_BUDGET_BYTES, RELAY_BYTES_PER_SECOND } from './config';
import { relayMonthOf, type RelayMonthStore } from './relay-month-store';

/** How often the sum is written; a crash loses what came after the last write. */
const WRITE_EVERY_MS = 60_000;

/**
 * Estimate of this month's relay traffic (#3004), high on purpose: the time of every seat with relay access counts, also when its match
 * runs directly. Until the stored sum was read once, nothing is known, so no access is given. Writes run beside the matches: a failed one
 * keeps its bytes for the next. Formula and reasons: docs/deploy.md, "Free traffic".
 */
export function createRelayBudget(now: () => number, store: RelayMonthStore) {
  let month = relayMonthOf(now()), known: number | undefined;
  let open = 0, writing = 0, wroteAt = -Infinity, countedAt = now(), stopped = false, failed = false;
  let write: Promise<void> | undefined;

  const sum = () => (known ?? 0) + writing + open;
  function update(): void {
    const next = sum() >= RELAY_BUDGET_BYTES;
    if (next !== stopped) console[next ? 'error' : 'info'](JSON.stringify({ event: 'relay-budget', state: next ? 'used-up' : 'ok', estimateGb: Math.round(sum() / 1e9) }));
    stopped = next;
  }
  function flush(): Promise<void> {
    if (write) return write;
    const at = now(), into = relayMonthOf(at);
    wroteAt = at;
    writing = Math.ceil(open);
    open = 0;
    write = store.add(at, writing, RELAY_BUDGET_BYTES).then(stored => {
      if (into === month) known = stored;
      if (failed) console.info(JSON.stringify({ event: 'relay-budget', state: 'stored' }));
      failed = false;
    }, () => {
      // It may have been stored all the same: counting it twice is the safe side.
      open += writing;
      if (!failed) console.error(JSON.stringify({ event: 'relay-budget', state: 'not-stored' }));
      failed = true;
    }).finally(() => { writing = 0; write = undefined; update(); });
    return write;
  }
  void flush();
  return {
    /** Undefined: the stored sum is not known yet. */
    stopped: () => known === undefined ? undefined : stopped,
    /** From the room sweep: `seats` had relay access since the last call. */
    count(seats: number): void {
      const time = now();
      // A month that turns while bytes wait puts them into the new one. A new month starts at zero without a read.
      if (relayMonthOf(time) !== month) { month = relayMonthOf(time); if (known !== undefined) known = 0; }
      open += seats * Math.max(0, time - countedAt) / 1000 * RELAY_BYTES_PER_SECOND;
      countedAt = time;
      update();
      if (time - wroteAt >= WRITE_EVERY_MS) void flush();
    },
    /** The last write, when the server stops. */
    async close(): Promise<void> { await write; if (open > 0) await flush(); },
  };
}
