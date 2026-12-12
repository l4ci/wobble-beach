import { LockOrderError } from './pg-locks';

/**
 * What a thrown store error is (#2106), apart from any one store module: the match sweep (`sweepFault` in match-store.ts) and
 * the PostgreSQL bookings read these. The codes are the PostgreSQL driver's (SQLSTATE, Node socket codes); an error without
 * one of them is neither.
 */

/**
 * Lock conflicts (deadlock, serialization failure, lock not available, statement timeout while waiting for a row): transient, the
 * whole settlement is retried. A `LockOrderError` (outside production, pg-locks) counts too: it fails the whole transaction like
 * the deadlock it risks, instead of being swallowed by a booking's savepoint.
 */
const LOCK_CONFLICT = new Set(['40P01', '40001', '55P03', '57014']);
export const isLockConflict = (e: unknown): boolean =>
  e instanceof LockOrderError || (typeof e === 'object' && e !== null && LOCK_CONFLICT.has((e as { code?: unknown }).code as string));

/**
 * Faults of the database connection or the server, not of one ticket (#1339): SQLSTATE class 08 (connection exception) and 53
 * (insufficient resources: disk, memory, too many connections), 57P01 to 57P04 (shutdown, crash, cannot connect now, database
 * dropped), a Node
 * socket error (`ECONNRESET`, `ECONNREFUSED`, …), and the driver's own errors that carry no SQLSTATE ("Connection terminated
 * unexpectedly", "timeout exceeded when trying to connect", "Cannot use a pool after calling end on the pool" while the server
 * shuts down). The sweep fails its run on these; every other error stays the ticket's.
 */
const CONNECTION_STATE = /^(?:08|53)[0-9A-Z]{3}$|^57P0[1-4]$/;
export const isConnectionFault = (e: unknown): boolean => {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  if (typeof code === 'string') return CONNECTION_STATE.test(code) || /^E[A-Z]+$/.test(code);
  return e instanceof Error && /connection terminated|connection error|trying to connect|not queryable|pool after calling end/i.test(e.message);
};
