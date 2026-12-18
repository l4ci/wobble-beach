import { expect, it } from 'vitest';
import { runSoak } from './soak/driver';

/**
 * The short, deterministic variant of the soak (`pnpm -F @wobble/server soak` is the long one): a few seconds, fake clock for expiry.
 *
 * Real time enters in two places. The server pings every `pingMs` and terminates a socket that has not answered
 * since the previous ping, so a live client that the busy process cannot serve within about one interval is dropped
 * like a dead peer (clients and server share this event loop). And the dead-peer scenario waits two intervals.
 * A longer interval widens that window ten times.
 * Measured alone (2026-12-18, 24 slots, 3 rounds): 0.75 s at 50 ms, 3.2 s at 500 ms. The 30 s limit is about nine
 * times that; the time is the dead peer's two ping intervals per round, the rest is the same at either interval.
 */
const PING_MS = 500;
it('releases every room, socket and timer after a burst of joins, leaves, reconnects, expiries and dead peers', async () => {
  const r = await runSoak({ slots: 24, rounds: 3, pingMs: PING_MS, idleMs: 30_000 });
  expect(r.failures).toEqual([]);
  expect(r.unhandled).toEqual([]);
  expect(r.rooms).toBeGreaterThan(50);
  expect({ rooms: r.leakedRooms, sockets: r.leakedSockets, timers: r.leakedTimers }).toEqual({ rooms: 0, sockets: 0, timers: 0 });
}, 30_000);
