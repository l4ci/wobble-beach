import type pg from 'pg';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { SWEEP_MAX_FAILURES } from '../src/match-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { accountHarness } from './account-saves-contract';
import { input, limits, ok, ticket } from './quest-ledger-contract';
import { profileBody } from './quest-fixtures';

let pool: pg.Pool;
beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  pool = createPool(process.env.DATABASE_URL);
  await migrate(pool);
});
afterAll(async () => { await pool.end(); });
afterEach(async () => {
  vi.restoreAllMocks();
  await pool.query('DROP TRIGGER IF EXISTS settlement_fault ON ledger_balances');
  await pool.query('DROP FUNCTION IF EXISTS settlement_fault()');
  await pool.query('DROP SEQUENCE IF EXISTS settlement_attempts');
});

/** A finished, attested online result that is due for one-receipt settlement, including after ticket expiry. */
async function dueTicket() {
  await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens CASCADE');
  const f = await accountHarness(pgStore(pool), pgAuthStore(pool)), m = f.store.matches;
  await f.store.accounts.select(f.proof, f.device, {
    local: [{ key: 'profile:p1', body: profileBody('p1'), updatedAt: 100 }],
    accountRevision: 0, deviceRevision: 0, choice: 'local',
  }, { maxDocs: 100, maxBytes: 1_000_000 });
  const t = ticket('retry-ticket', 'online', 'p1'), other = await f.other(), device = await f.store.createDevice('retry-other');
  expect(await m.issue(f.proof, f.device, t, limits)).toMatchObject({ kind: 'ok' });
  expect(await m.join(other, device, t.id, { now: 150, clock: () => 150, version: t.version, serverVersion: t.version, profileId: null, declared: t.declared })).toMatchObject({ kind: 'ok' });
  const digest = Buffer.alloc(16); digest.writeUInt32LE(1090);
  expect(await m.checkpoint(other, device, t.id, { tick: 90, digest: digest.toString('hex'), now: 180, serverVersion: t.version }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
  expect(await m.commit(f.proof, f.device, t.id, input(1, ok(t.id, 'online')))).toMatchObject({ kind: 'verdict', verdict: { status: 'pending' } });
  const stored = (await m.read(f.proof, f.device, t.id))!;
  expect(stored.dueAt).not.toBeNull();
  return { ...f, t, due: stored.dueAt!, expired: t.expiresAt + 1 };
}
type Rig = Awaited<ReturnType<typeof dueTicket>>;
const status = (f: Rig, at = f.expired) => pgStore(pool).matches.status(f.proof, f.device, f.t.id, at, f.t.version, DEFAULT_ENDINGS);
const sweep = (f: Rig, at = f.expired) => pgStore(pool).matches.settleDue(at, 1, f.t.version);
const fault = async (code = 'P0001') => {
  // A sequence survives ROLLBACK and counts actual visits to the failing balance-lock statement.
  await pool.query('CREATE SEQUENCE settlement_attempts');
  await pool.query(`CREATE FUNCTION settlement_fault() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM nextval('settlement_attempts'); RAISE EXCEPTION 'test settlement fault' USING ERRCODE = '${code}'; END $$`);
  await pool.query('CREATE TRIGGER settlement_fault BEFORE INSERT ON ledger_balances FOR EACH ROW EXECUTE FUNCTION settlement_fault()');
};
const attempts = async () => Number((await pool.query<{ n: string }>('SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS n FROM settlement_attempts')).rows[0]!.n);
const metadata = async () => (await pool.query<{ state: Record<string, unknown> }>('SELECT to_jsonb(t) AS state FROM match_tickets t WHERE id=$1', ['retry-ticket'])).rows[0]!.state;
const reports = (lines: string[]) => lines.map(l => JSON.parse(l) as Record<string, unknown>).filter(l => l.event === 'sweep-gave-up');
const logs = () => {
  const lines: string[] = [];
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => { lines.push(String(line)); });
  return lines;
};

it('parks one persistent fault across restarted stores, sweep and request paths, even after expiry; reports it once', async () => {
  const f = await dueTicket(), lines = logs();
  await fault();
  for (let i = 0; i < SWEEP_MAX_FAILURES; i++) {
    if (i % 2 === 0) expect(await sweep(f, f.due + i)).toBe(0);
    else await expect(status(f)).rejects.toThrow();
  }
  // Each operation uses a new store (restart). Parking fences every write path, even a version void, without discarding evidence.
  for (let i = 0; i < 3; i++) { await sweep(f); await status(f).catch(() => undefined); }
  const m = pgStore(pool).matches;
  await m.commit(f.proof, f.device, f.t.id, input(1, null, f.expired)).catch(() => undefined);
  await m.checkpoint(f.proof, f.device, f.t.id, { tick: 90, digest: '0'.repeat(32), now: f.expired, serverVersion: f.t.version }, DEFAULT_ENDINGS).catch(() => undefined);
  await m.status(f.proof, f.device, f.t.id, f.expired, 'a-new-version', DEFAULT_ENDINGS).catch(() => undefined);
  console.log(JSON.stringify({ measurement: 'persistent-settlement', attempts: await attempts(), reports: reports(lines).length }));
  expect(await attempts()).toBe(SWEEP_MAX_FAILURES);
  expect(reports(lines)).toEqual([{ event: 'sweep-gave-up', ticket: f.t.id, failures: SWEEP_MAX_FAILURES, code: 'P0001' }]);
  expect(await metadata()).toMatchObject({ status: 'open', settlement_failures: SWEEP_MAX_FAILURES, settlement_fault_code: 'P0001', settlement_parked_at: expect.any(Number) });
  expect(await m.read(f.proof, f.device, f.t.id)).toMatchObject({ status: 'open', pending: { winner: 0 } });
  expect(await f.store.ledger.entries(f.proof.accountId)).toEqual([]);
  // A parked ticket takes none of a subsequent sweep's limited slots.
  await m.issue(f.proof, f.device, { ...ticket('later', 'online', null), expiresAt: f.expired - 1 }, limits);
  await pool.query('UPDATE match_tickets SET due_at=$1 WHERE id=$2', [f.expired, 'later']);
  expect(await pgStore(pool).matches.settleDue(f.expired, 1, 'a-new-version')).toBe(1);
});

it('bounds request-only failures too, and keeps parking after the underlying fault is repaired', async () => {
  const f = await dueTicket(), lines = logs();
  await fault();
  for (let i = 0; i < SWEEP_MAX_FAILURES + 3; i++) await status(f).catch(() => undefined);
  console.log(JSON.stringify({ measurement: 'request-settlement', attempts: await attempts(), reports: reports(lines).length }));
  expect(await attempts()).toBe(SWEEP_MAX_FAILURES);
  await pool.query('DROP TRIGGER settlement_fault ON ledger_balances');
  await expect(status(f)).rejects.toThrow('cloud-unavailable');
  expect(await sweep(f)).toBe(0);
  expect(reports(lines)).toHaveLength(1);
  expect(await f.store.ledger.entries(f.proof.accountId)).toEqual([]);
});

it('settles once with its gold when the fault clears before the durable limit', async () => {
  const f = await dueTicket(), lines = logs();
  await fault();
  for (let i = 0; i < SWEEP_MAX_FAILURES - 1; i++) expect(await sweep(f)).toBe(0);
  await pool.query('DROP TRIGGER settlement_fault ON ledger_balances');
  await Promise.all([status(f), status(f), sweep(f)]);
  const entries = await f.store.ledger.entries(f.proof.accountId), paid = entries.filter(e => e.ticketId === f.t.id && e.source === 'match');
  const results = Number((await pool.query<{ n: string }>('SELECT count(*) AS n FROM match_results WHERE ticket_id=$1', [f.t.id])).rows[0]!.n);
  const gold = (await f.store.ledger.balance(f.proof.accountId, 'p1'))!.gold;
  console.log(JSON.stringify({ measurement: 'recovered-settlement', results, matchBookings: paid.length, gold }));
  expect(results).toBe(1);
  expect(paid).toHaveLength(1);
  expect(gold).toBe(170); // Match 30, level gold 40 and the first-win receipt 100, as on the base.
  expect(gold).toBe(entries.reduce((sum, e) => sum + e.gold, 0));
  expect(reports(lines)).toEqual([]);
  expect(await f.store.matches.read(f.proof, f.device, f.t.id)).toMatchObject({ status: 'settled' });
});

it.each(['40P01', '57014', '53300', '08006'])('does not consume the ticket budget for transient/shared fault %s', async code => {
  const f = await dueTicket(), lines = logs();
  await fault(code);
  for (let i = 0; i < SWEEP_MAX_FAILURES + 1; i++) await sweep(f).catch(() => undefined);
  expect(await attempts()).toBe(SWEEP_MAX_FAILURES + 1);
  expect(reports(lines)).toEqual([]);
  await pool.query('DROP TRIGGER settlement_fault ON ledger_balances');
  expect(await sweep(f)).toBe(1);
});
