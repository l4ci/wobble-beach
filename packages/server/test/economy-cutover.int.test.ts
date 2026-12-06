import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { economyAtBoot } from '../src/economy-cutover';
import { economyReply } from '../src/routes/economy';
import { accountHarness } from './account-saves-contract';
import { input, limits, ok, ticket } from './ledger-contract';
import { economyCutoverContract, FIXTURE, OPEN_AT, store, type ShadowRow } from './economy-cutover-contract';

// The economy cutover contract (#1518) on PostgreSQL, in a throwaway schema: the opening reads every stored save, so no other
// suite's accounts may share its tables.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required for the integration suite (pnpm test:int)');
const SCHEMA = `cutover_${randomBytes(6).toString('hex')}`;
let admin: pg.Pool, pool: pg.Pool;
beforeAll(async () => {
  admin = createPool(url);
  await admin.query(`CREATE SCHEMA ${SCHEMA}`);
  const u = new URL(url);
  u.searchParams.set('options', `-c search_path=${SCHEMA}`);
  pool = createPool(u.toString());
  await migrate(pool);
});
afterAll(async () => {
  await pool.end();
  await admin.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
  await admin.end();
});

let n = 0;
async function rig() {
  await pool.query('ALTER TABLE economy_openings DROP CONSTRAINT IF EXISTS cutover_broken');
  await pool.query('ALTER TABLE economy_epochs DROP CONSTRAINT IF EXISTS closing_broken');
  await pool.query(`TRUNCATE accounts, devices, account_login_grants, pending_account_deletions, revoked_device_tokens, ledger_entries, ledger_balances,
    economy_openings, economy_epochs, achievement_progress RESTART IDENTITY CASCADE`);
  const f = await accountHarness(pgStore(pool), pgAuthStore(pool));
  return {
    f,
    async book(accountId: string, profileId: string, rows: ShadowRow[]) {
      for (const r of rows) {
        await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,1,$7)", [accountId, profileId, r.ticketId ?? `shadow-${++n}`, r.source, r.gold, r.xp, r.bookedAt ?? 1]);
        if (r.source !== 'held') await pool.query(
          `INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,$3,$4,0,0,1,1)
           ON CONFLICT (account_id,profile_id) DO UPDATE SET gold=ledger_balances.gold+EXCLUDED.gold, xp=ledger_balances.xp+EXCLUDED.xp`, [accountId, profileId, r.gold, r.xp]);
      }
    },
    // Breaks the opening of pa (gold 1234) inside its transaction, after the epoch row was written.
    async breakOpening() { await pool.query('ALTER TABLE economy_openings ADD CONSTRAINT cutover_broken CHECK (gold < 1000)'); },
    // Breaks the close inside its transaction, after the saves were written back.
    async breakClosing() { await pool.query('ALTER TABLE economy_epochs ADD CONSTRAINT closing_broken CHECK (closed_at IS NULL)'); },
  };
}

economyCutoverContract('postgres', rig);

describe('1518 postgres economy cutover', () => {
  it('1995 reads the opening after waiting for its balance-table lock', async () => {
    const { f } = await rig(), me = f.proof.accountId;
    await store(f, FIXTURE);
    expect(await f.store.matches.issue(f.proof, f.device, { ...ticket('opening-wait', 'bot', 'pa'), issuedAt: OPEN_AT - 1, expiresAt: OPEN_AT + 1000 }, limits)).toMatchObject({ kind: 'ok' });
    const opening = await pool.connect();
    let pending: Promise<unknown> | undefined;
    try {
      await opening.query('BEGIN');
      await opening.query('LOCK TABLE ledger_balances IN EXCLUSIVE MODE');
      // The uncommitted epoch of an opening in flight is invisible until the settlement's balance-table lock can be taken.
      await opening.query('INSERT INTO economy_epochs(epoch,opened_at,boundary_id) VALUES(1,$1,0)', [OPEN_AT]);
      pending = f.store.matches.commit(f.proof, f.device, 'opening-wait', input(1, ok('opening-wait'), { now: OPEN_AT + 100 }));
      await expect.poll(async () => (await pool.query("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND relation='ledger_balances'::regclass")).rows[0].n, { timeout: 5000 }).toBe(1);
      await opening.query('COMMIT');
      expect(await pending).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
    } finally {
      await opening.query('ROLLBACK');
      opening.release();
      await pending;
    }
    expect((await f.store.ledger.entries(me)).filter(e => e.ticketId === 'opening-wait').map(e => e.source)).toEqual(['preopen']);
    expect(await f.store.ledger.balance(me, 'pa')).toBeNull();
    expect((await f.store.achievements.progress(me, 'pa')).progress).toBeNull();
  });

  it('an epoch that was closed is never followed by a second one (Q7): open opens nothing and the boot logs that it stays closed', async () => {
    const r = await rig(), log: string[] = [];
    await store(r.f, FIXTURE);
    await r.f.store.cutover.open(OPEN_AT);
    await pool.query('UPDATE economy_epochs SET closed_at=$1', [OPEN_AT + 10]);
    expect(await r.f.store.cutover.open(OPEN_AT + 20)).toEqual({ epoch: 1, opened: 0 });
    expect(await r.f.store.cutover.epoch()).toBeNull();
    await economyAtBoot(r.f.store.cutover, true, OPEN_AT + 30, line => log.push(line));
    expect(log).toEqual(['economy stays closed (live: false): epoch 1 is closed, and a second cutover needs a per-epoch achievement baseline (#1347 Q7)']);
    expect((await pool.query('SELECT count(*)::int AS n FROM economy_epochs')).rows[0].n).toBe(1);
  });

  it('the openings go with the account row (ON DELETE CASCADE)', async () => {
    const r = await rig(), me = r.f.proof.accountId;
    await store(r.f, FIXTURE);
    await r.f.store.cutover.open(OPEN_AT);
    expect((await pool.query('SELECT count(*)::int AS n FROM economy_openings WHERE account_id=$1', [me])).rows[0].n).toBe(2);
    await pool.query('DELETE FROM accounts WHERE id=$1', [me]);
    expect((await pool.query('SELECT count(*)::int AS n FROM economy_openings WHERE account_id=$1', [me])).rows[0].n).toBe(0);
  });

  it('waits for a booking in flight: its row falls before the boundary, so the read and the balance both start at the snapshot', async () => {
    const r = await rig(), me = r.f.proof.accountId;
    await store(r.f, FIXTURE);
    await r.book(me, 'pa', [{ source: 'match', gold: 30, xp: 12 }]);
    // A settlement in flight: it holds pa's balance row and has booked a row, not yet committed.
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query('SELECT 1 FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, 'pa']);
      await other.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'pa','inflight','match',70,7,1,1)", [me]);
      await other.query("UPDATE ledger_balances SET gold=gold+70, xp=xp+7 WHERE account_id=$1 AND profile_id='pa'", [me]);
      const opening = r.f.store.cutover.open(OPEN_AT);
      await new Promise(res => setTimeout(res, 300));
      const waiting = (await pool.query("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype='relation'")).rows[0].n;
      expect(waiting, 'expected the opening to wait for the booking in flight').toBe(1);
      await other.query('COMMIT');
      expect(await opening).toEqual({ epoch: 1, opened: 2 });
    } finally { other.release(); }
    expect((await r.f.store.cutover.epoch())!.boundaryId).toBe(2);
    expect(await economyReply({ store: r.f.store, matches: { enabled: true, economyLive: true } }, me, 'pa')).toMatchObject({ live: true, gold: 1234, xp: 5678, revision: 0 });
    expect(await r.f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: 1234, xp: 5678 });
  });
});
