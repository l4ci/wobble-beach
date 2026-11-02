/** A fixed one-minute window of message and byte counts. */
export interface BudgetLimits { messages: number; bytes: number }

const WINDOW_MS = 60_000;

interface Counter { windowStart: number; messages: number; bytes: number }

/** Counts messages and bytes per key over a fixed window; `take` is false once either budget is spent. */
export function createBudget(now: () => number, limits: BudgetLimits) {
  const counters = new Map<string, Counter>();
  return {
    take(key: string, bytes: number): boolean {
      const t = now();
      let c = counters.get(key);
      if (!c || t - c.windowStart >= WINDOW_MS) { c = { windowStart: t, messages: 0, bytes: 0 }; counters.set(key, c); }
      c.messages++;
      c.bytes += bytes;
      return c.messages <= limits.messages && c.bytes <= limits.bytes;
    },
    /** Drops the counters whose window is over, so a long-lived server does not keep every IP it ever saw. */
    prune(): void {
      const t = now();
      for (const [k, c] of counters) if (t - c.windowStart >= WINDOW_MS) counters.delete(k);
    },
    release(key: string): void { counters.delete(key); },
  };
}

/** The part of a `ws` socket that `sendBounded` touches. */
export interface BoundedSocket {
  readonly OPEN: number;
  readyState: number;
  bufferedAmount: number;
  send(data: string): void;
  terminate(): void;
}

/** Sends `data` unless the socket's queued output is already over `maxBuffered`; then it is a slow reader and is cut off. */
export function sendBounded(socket: BoundedSocket, data: string, maxBuffered: number): void {
  if (socket.readyState !== socket.OPEN) return;
  if (socket.bufferedAmount > maxBuffered) { socket.terminate(); return; }
  socket.send(data);
}
