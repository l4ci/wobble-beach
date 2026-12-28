import { RELAY_BUDGET_BYTES, RELAY_BYTES_PER_SECOND } from './config';
import { relayMonthOf, type RelayMonthStore } from './relay-month-store';

/** How often the sum is written, and how soon after new access was handed out. */
const WRITE_EVERY_MS = 60_000;
const WRITE_SOON_MS = 10_000;

/**
 * This month's relay traffic (#3004), high on purpose. The sum holds what every seat with relay access used at the assumed rate, whichever path
 * its match takes, and a reserve: what the access of each seat may still use until it runs out. The reserve is stored too, so matches that
 * outlast this process stay counted. Until the stored sum was read once there is no access. Writes run
 * beside the matches: a failed one keeps its bytes for the next. Formula and reasons: docs/deploy.md, "Free traffic".
 */
export function createRelayBudget(now: () => number, store: RelayMonthStore) {
  let month = relayMonthOf(now()), known: number | undefined;
  let reserved = 0, soon = false;
  let open = 0, writing = 0, wroteAt = -Infinity, countedAt = now(), stopped = false, failed = false;
  let write: Promise<void> | undefined;

  const sum = () => (known ?? 0) + writing + open;
  /** `held`: a stop holds until the month ends, also over a restart, so the sum does not go below the limit again. */
  function update(held = stopped): void {
    if (held) open += Math.max(0, RELAY_BUDGET_BYTES - sum());
    const next = held || sum() >= RELAY_BUDGET_BYTES;
    if (next !== stopped) console[next ? 'error' : 'info'](JSON.stringify({ event: 'relay-budget', state: next ? 'used-up' : 'ok', estimateGb: Math.round(sum() / 1e9) }));
    stopped = next;
  }
  function flush(): Promise<void> {
    if (write) return write;
    const at = now(), into = relayMonthOf(at);
    wroteAt = at;
    soon = false;
    writing = Math.ceil(open);
    open = 0;
    write = store.add(at, writing, RELAY_BUDGET_BYTES).then(stored => {
      if (into === month) known = stored;
      if (failed) console.info(JSON.stringify({ event: 'relay-budget', state: 'stored' }));
      failed = false;
    }, () => {
      // It may have been stored all the same: counting it twice is the safe side, giving it back twice is not.
      open += Math.max(0, writing);
      if (!failed) console.error(JSON.stringify({ event: 'relay-budget', state: 'not-stored' }));
      failed = true;
    }).finally(() => { writing = 0; write = undefined; update(); });
    return write;
  }
  void flush();
  return {
    /** Undefined: the stored sum is not known yet. */
    stopped: () => known === undefined ? undefined : stopped,
    /** From the room sweep: `seats` had relay access since the last call, and `reserve` bytes may still follow. */
    count(seats: number, reserve: number): void {
      const time = now();
      // A month that turns while bytes wait puts them into the new one. A new month starts at zero without a read.
      const turned = relayMonthOf(time) !== month;
      if (turned) { month = relayMonthOf(time); open = stopped ? 0 : Math.max(0, open); if (known !== undefined) known = 0; reserved = 0; }
      if (reserve > reserved) soon = true;
      open += seats * Math.max(0, time - countedAt) / 1000 * RELAY_BYTES_PER_SECOND + reserve - reserved;
      reserved = reserve;
      countedAt = time;
      update(stopped && !turned);
      if (time - wroteAt >= (soon ? WRITE_SOON_MS : WRITE_EVERY_MS)) void flush();
    },
    /** The last write, when the server stops. */
    async close(): Promise<void> { await write; if (open !== 0) await flush(); },
  };
}
