import { expect, it } from 'vitest';
import { runSoak } from './soak/driver';

/** The short, deterministic variant of the soak (`pnpm -F @wobble/server soak` is the long one): a few seconds, fake clock for expiry. */
it('releases every room, socket and timer after a burst of joins, leaves, reconnects, expiries and dead peers', async () => {
  const r = await runSoak({ slots: 24, rounds: 3, pingMs: 50, idleMs: 30_000 });
  expect(r.failures).toEqual([]);
  expect(r.unhandled).toEqual([]);
  expect(r.rooms).toBeGreaterThan(50);
  expect({ rooms: r.leakedRooms, sockets: r.leakedSockets, timers: r.leakedTimers }).toEqual({ rooms: 0, sockets: 0, timers: 0 });
}, 30_000);
