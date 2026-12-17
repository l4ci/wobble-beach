import type pg from 'pg';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { input, limits, ok, ticket } from './quest-ledger-contract';
import { ZONE, profileBody, questClient, statsBody } from './quest-fixtures';

// A settlement whose ledger booking faults rolls back to its savepoint `ledger_booking` (#2359). Its later effects (progress,
// quests, career) must still take their rows in the global lock order of pg-locks: the balance rows (step 6) stay held, so a
// second settlement of the same profile, which takes the balance rows before the progress rows, waits instead of deadlocking.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
afterEach(async () => {
  await pool.query('DROP TRIGGER IF EXISTS booking_fault ON ledger_entries');
  await pool.query('DROP FUNCTION IF EXISTS booking_fault()');
});
const harness = async () => {
  await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,quest_state,achievement_progress,match_tickets CASCADE');
  return accountHarness(pgStore(pool), pgAuthStore(pool));
};
type Harness = Awaited<ReturnType<typeof harness>>;
type Proof = Harness['proof'];
const withDocs = async (f: Harness, proof: Proof, device: string, pid: string) => {
  const deviceRevision = (await f.store.accounts.read(proof, device)).device.revision;
  await f.store.accounts.select(proof, device, { local: [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
};
/** Makes the match booking of ticket `id` fault with a plain error (not a lock conflict): `bookSettled` swallows it. */
const faultBooking = async (id: string) => {
  await pool.query("CREATE FUNCTION booking_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'booking fault'; END $$");
  await pool.query(`CREATE TRIGGER booking_fault BEFORE INSERT ON ledger_entries FOR EACH ROW WHEN (NEW.ticket_id = '${id}') EXECUTE FUNCTION booking_fault()`);
};
const balanceRows = async (account: string, pid: string) =>
  Number((await pool.query<{ c: string }>('SELECT count(*) AS c FROM ledger_balances WHERE account_id=$1 AND profile_id=$2', [account, pid])).rows[0]!.c);

/** Polls `pg_stat_activity` until `n` other backends wait for a lock: the lock state itself, no fixed sleep. */
async function waitForLockWaiters(n: number): Promise<void> {
  for (let i = 0; i < 500; i++) {
    const r = await pool.query<{ c: string }>("SELECT count(*) AS c FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock'");
    if (Number(r.rows[0]!.c) >= n) return;
    await new Promise(res => setTimeout(res, 20));
  }
  throw new Error(`fewer than ${n} backends waited for a lock`);
}

// The issue's two settlements of profile (me, pid). T1 closes bot ticket `xf`; its booking faults and rolls back. T2 is the
// opponent's request that closes duel `xd` of the same profile: balance rows, then progress rows. An outside transaction holds
// T1's progress row until both wait. Before #2359 the rollback gave the balance row back: T2 took it, T1 took the progress row
// and its quest credit then waited for the balance row T2 holds while T2 waited for the progress row T1 holds (40P01).
it('does not deadlock a second settlement of the profile after a rolled-back booking; balances stay exactly-once', async () => {
  const monday = Date.UTC(2026, 10, 16, 10), f = await harness(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
  await withDocs(f, f.proof, f.device, pid);
  const other = await f.other(), device = await f.store.createDevice('guest-race');
  await withDocs(f, other, device, pid);
  // The rows to hold and to wait on: a booked balance row and a progress row of (me, pid).
  await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,1)', [me, pid]);
  await pool.query('INSERT INTO achievement_progress(account_id,profile_id,updated_at) VALUES($1,$2,1)', [me, pid]);
  const duel = ticket('xd', 'online', pid, monday);
  await m.issue(f.proof, f.device, duel, limits);
  await m.join(other, device, 'xd', { now: monday + 1, clock: () => monday + 1, version: duel.version, serverVersion: duel.version, profileId: pid, declared: duel.declared });
  expect(await m.commit(f.proof, f.device, 'xd', input(1, ok('xd', 'online'), monday + 2))).toMatchObject({ kind: 'verdict', verdict: { status: 'pending' } });
  await m.issue(f.proof, f.device, ticket('xf', 'bot', pid, monday + 3), limits);
  await faultBooking('xf');

  const c = await pool.connect();
  let t1: Promise<unknown>, t2: Promise<unknown>;
  try {
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM achievement_progress WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, pid]);
    t1 = m.commit(f.proof, f.device, 'xf', input(1, ok('xf'), monday + 4));
    await waitForLockWaiters(1);
    t2 = m.commit(other, device, 'xd', input(1, ok('xd', 'online'), monday + 5));
    await waitForLockWaiters(2);
  } finally { await c.query('ROLLBACK'); c.release(); }
  const [r1, r2] = await Promise.allSettled([t1, t2]);
  const deadlocked = [r1, r2].filter(r => r.status === 'rejected').map(r => (r.reason as { code?: string }).code);
  expect(deadlocked).toEqual([]);
  expect(r1).toMatchObject({ status: 'fulfilled', value: { kind: 'verdict', verdict: { status: 'accepted' } } });
  expect(r2).toMatchObject({ status: 'fulfilled', value: { kind: 'verdict', verdict: { status: 'accepted' } } });

  // Exactly-once: the faulted ticket booked nothing, the duel booked once per seat, and each balance is the sum of its paid rows.
  const mine = await f.store.ledger.entries(me), theirs = await f.store.ledger.entries(other.accountId);
  expect(mine.filter(e => e.ticketId === 'xf')).toEqual([]);
  expect(mine.filter(e => e.ticketId === 'xd' && e.source === 'match')).toHaveLength(1);
  expect(theirs.filter(e => e.ticketId === 'xd' && e.source === 'match')).toHaveLength(1);
  expect((await f.store.ledger.balance(me, pid))!.gold).toBe(mine.reduce((g, e) => g + e.gold, 0));
  expect((await f.store.ledger.balance(other.accountId, pid))!.gold).toBe(theirs.reduce((g, e) => g + e.gold, 0));
  // Both settlements credited the profile's quests, one after the other.
  expect((await f.store.quests.state(me, pid))!.settlementSequence).toBe(2);
});

// AC-3: a faulted booking of a fresh profile leaves what it left before #2359: no balance row and no entry, while the quests are
// still credited; the next booking of the profile then starts from the fresh profile, and its balance is the sum of its rows.
it('leaves no balance row after a rolled-back booking of a fresh profile; the next booking starts fresh', async () => {
  const f = await harness(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
  await withDocs(f, f.proof, f.device, pid);
  await m.issue(f.proof, f.device, ticket('xa', 'bot', pid, 100), limits);
  await m.issue(f.proof, f.device, ticket('xb', 'bot', pid, 101), limits);
  await faultBooking('xa');
  expect(await m.commit(f.proof, f.device, 'xa', input(1, ok('xa'), 200))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  expect(await m.read(f.proof, f.device, 'xa')).toMatchObject({ status: 'settled' });
  expect(await f.store.ledger.entries(me)).toEqual([]);
  expect(await balanceRows(me, pid)).toBe(0);
  expect((await f.store.quests.state(me, pid))!.settlementSequence).toBe(1);

  expect(await m.commit(f.proof, f.device, 'xb', input(1, ok('xb'), 300))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  const entries = await f.store.ledger.entries(me);
  expect(entries.filter(e => e.ticketId === 'xb' && e.source === 'match')).toHaveLength(1);
  expect(entries.filter(e => e.ticketId === 'xa')).toEqual([]);
  expect((await f.store.ledger.balance(me, pid))!.gold).toBe(entries.reduce((g, e) => g + e.gold, 0));
  expect((await f.store.quests.state(me, pid))!.settlementSequence).toBe(2);
});
