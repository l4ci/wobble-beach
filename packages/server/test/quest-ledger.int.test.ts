import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, type MatchDeclared, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { createPool, migrate } from '../src/db';
import { DEFAULT_POOL_CONFIG } from '../src/config';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { accountHarness } from './account-saves-contract';
import { input, limits, ok, questLedgerContract, ticket } from './quest-ledger-contract';
import { ZONE, finishedOf, profileBody, questClient, statsBody } from './quest-fixtures';

// Server quests (#1345) on PostgreSQL: credits in the ticket's transaction after its ledger booking; claims (#1408) book once per receipt.
let pool: pg.Pool, quick: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); quick = createPool(process.env.DATABASE_URL, undefined, { ...DEFAULT_POOL_CONFIG, statementTimeoutMs: 1_500 }); });
afterAll(async () => { await quick.end(); await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,quest_state CASCADE');
const harness = async (p: pg.Pool = pool) => { await clean(); return accountHarness(pgStore(p), pgAuthStore(p)); };
type Harness = Awaited<ReturnType<typeof harness>>;
const withDocs = async (f: Harness, pid: string) => {
  const deviceRevision = (await f.store.accounts.read(f.proof, f.device)).device.revision;
  await f.store.accounts.select(f.proof, f.device, { local: [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
};

questLedgerContract('postgres', () => harness());

const V = CANONICAL_VERSION;
const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } };
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };

it('rolls back only the quest credit on a fault: the ticket settles and its match award is booked', async () => {
  const f = await harness(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
  const deviceRevision = (await f.store.accounts.read(f.proof, f.device)).device.revision;
  await f.store.accounts.select(f.proof, f.device, { local: [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
  // A stored state the reducers cannot read makes the credit throw.
  await pool.query('INSERT INTO quest_state(account_id,profile_id,state,updated_at) VALUES($1,$2,$3::jsonb,1)', [me, pid, JSON.stringify({ zone: ZONE, archived: 5 })]);
  await m.issue(f.proof, f.device, { id: 'qf', profileId: pid, declared, mode: 'bot', rules: { mode: 'bot', custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: V, issuedAt: 100, expiresAt: 100 + MATCH_TICKET_TTL_MS, ranked: false }, 20);
  const verdict = await m.commit(f.proof, f.device, 'qf', { digest: Buffer.alloc(32, 1), now: 200, serverVersion: V, length: 100, endings: DEFAULT_ENDINGS,
    outcome: { ok: true, end: null, result: { ticketId: 'qf', mode: 'bot', version: V, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], touches: [30, 12], ticks: 100, playSeconds: 2, checksum: 123 } } });
  expect(verdict).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  expect(await m.read(f.proof, f.device, 'qf')).toMatchObject({ status: 'settled' });
  const entries = await f.store.ledger.entries(me);
  expect(entries.filter(e => e.source === 'match')).toHaveLength(1);
  expect(entries.filter(e => e.source === 'quest')).toEqual([]);
  expect((await f.store.quests.state(me, pid)) as unknown).toEqual({ zone: ZONE, archived: 5 });
});

it('counts two concurrent visits of one profile on one server day once', async () => {
  const monday = Date.UTC(2026, 10, 16, 10), f = await harness(), me = f.proof.accountId, pid = questClient.visitingProfile(monday);
  const deviceRevision = (await f.store.accounts.read(f.proof, f.device)).device.revision;
  await f.store.accounts.select(f.proof, f.device, { local: [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
  expect(await Promise.all([f.store.quests.visit(f.proof, f.device, pid, monday), f.store.quests.visit(f.proof, f.device, pid, monday + 1)])).toEqual(['ok', 'ok']);
  const state = await f.store.quests.state(me, pid);
  expect(state!.daily.key).toBe('2026-11-16');
  expect(state!.weekly.quests.find(q => q.typeId === 'W01')!.distinct).toEqual(['2026-11-16']);
  expect(await f.store.quests.visit(f.proof, f.device, 'nobody', monday)).toBe('unknown-profile');
});

const won = (id: string): VerifiedResult => ({ ticketId: id, mode: 'bot', version: V, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], touches: [30, 12], ticks: 100, playSeconds: 2, checksum: 123 });
const issueAt = (f: Harness, id: string, pid: string, at: number) =>
  f.store.matches.issue(f.proof, f.device, { id, profileId: pid, declared, mode: 'bot', rules: { mode: 'bot', custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: V, issuedAt: at, expiresAt: at + MATCH_TICKET_TTL_MS, ranked: false }, 20);
const commitAt = (f: Harness, id: string, now: number) =>
  f.store.matches.commit(f.proof, f.device, id, { digest: Buffer.alloc(32, 1), now, serverVersion: V, length: 100, endings: DEFAULT_ENDINGS, outcome: { ok: true, end: null, result: won(id) } });

// A statement timeout (57014) while the quest credit waits for its quest_state row must fail the settlement, as it does for the
// ledger booking (#1364): otherwise the ticket settles and the credit is lost. The retry settles and credits exactly once.
it('does not settle a ticket whose quest credit a statement timeout cancelled; the retry credits once', async () => {
  const f = await harness(quick), me = f.proof.accountId, pid = questClient.creditingProfile();
  await withDocs(f, pid);
  // A visit leaves a quest_state row to hold; held FOR UPDATE, it parks the credit after the booking took its balance row.
  expect(await f.store.quests.visit(f.proof, f.device, pid, 100)).toBe('ok');
  await issueAt(f, 'qt', pid, 100);
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT 1 FROM quest_state WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, pid]);
  let outcome: 'settled' | 'failed' = 'settled';
  try { await commitAt(f, 'qt', 200); } catch (e) { expect(e).toMatchObject({ code: '57014' }); outcome = 'failed'; } finally { await c.query('ROLLBACK'); c.release(); }
  expect(outcome).toBe('failed');
  expect(await f.store.matches.read(f.proof, f.device, 'qt')).not.toMatchObject({ status: 'settled' });
  expect(await f.store.ledger.entries(me)).toEqual([]);
  expect(await commitAt(f, 'qt', 200)).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  await commitAt(f, 'qt', 200);
  // The credit finished its quests once; since #1408 they wait for their claim and the settlement books no quest gold.
  expect(finishedOf(await f.store.quests.state(me, pid)).length).toBeGreaterThan(0);
  expect((await f.store.ledger.entries(me)).filter(e => e.source === 'quest')).toEqual([]);
  expect((await f.store.quests.state(me, pid))!.settlementSequence).toBe(1);
});

// A visit and a settlement of one profile that are both the account's own requests (a bot ticket) lock the same account row
// first (step 1), so they always run one after the other: this test checks that neither loses the other's write, not the lock
// order of steps 4 and 5. The order is tested by the duel test below.
it('keeps both a visit and a settlement of one profile that run at the same time', async () => {
  const monday = Date.UTC(2026, 10, 16, 10), f = await harness(), me = f.proof.accountId, pid = questClient.visitingProfile(monday);
  await withDocs(f, pid);
  await issueAt(f, 'qv', pid, monday);
  for (let n = 0; n < 3; n++) {
    const [visit, verdict] = await Promise.all([f.store.quests.visit(f.proof, f.device, pid, monday + n), n === 0 ? commitAt(f, 'qv', monday + 300_000) : null]);
    expect(visit).toBe('ok');
    if (verdict) expect(verdict).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  }
  const state = await f.store.quests.state(me, pid);
  expect(state!.settlementSequence).toBe(1);
  expect(state!.weekly.quests.find(q => q.typeId === 'W01')!.distinct).toEqual(['2026-11-16']);
  const entries = await f.store.ledger.entries(me);
  expect(entries.filter(e => e.source === 'match')).toHaveLength(1);
  expect((await f.store.ledger.balance(me, pid))!.gold).toBe(entries.reduce((g, e) => g + e.gold, 0));
});

/** Polls `pg_stat_activity` until `n` other backends wait for a lock: the lock state itself, no fixed sleep. */
async function waitForLockWaiters(n: number): Promise<void> {
  for (let i = 0; i < 500; i++) {
    const r = await pool.query<{ c: string }>("SELECT count(*) AS c FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock'");
    if (Number(r.rows[0]!.c) >= n) return;
    await new Promise(res => setTimeout(res, 20));
  }
  throw new Error(`fewer than ${n} backends waited for a lock`);
}

// The race the lock order exists for: the opponent's request settles a duel and, with the issuer's account only KEY SHARE locked
// (step 2, which does not conflict with the issuer's own NO KEY UPDATE), takes the issuer's balance row (4) then quest row (5),
// while the issuer's visit holds that account and takes the same two rows. Both rows are held outside until the visit waits for
// the balance row and the settlement waits for a row of the profile; then they are released at once. Visit (balance, quest) and
// settlement (balance, quest) queue behind each other. A visit that took the quest row first would hold it while the settlement
// holds the balance row: a deadlock, and PostgreSQL aborts one of them (40P01).
it('does not deadlock a visit with the settlement of a duel that the opponent closes', async () => {
  const monday = Date.UTC(2026, 10, 16, 10), f = await harness(), me = f.proof.accountId, pid = questClient.visitingProfile(monday);
  await withDocs(f, pid);
  const other = await f.other(), device = await f.store.createDevice('guest-race'), m = f.store.matches;
  const deviceRevision = (await f.store.accounts.read(other, device)).device.revision;
  await f.store.accounts.select(other, device, { local: [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
  expect(await f.store.quests.visit(f.proof, f.device, pid, monday)).toBe('ok');
  // Rows to hold: the visit may have dropped an unpaid balance row.
  await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,1) ON CONFLICT DO NOTHING', [me, pid]);
  await m.issue(f.proof, f.device, ticket('qd', 'online', pid, monday), limits);
  await m.join(other, device, 'qd', { now: monday + 1, clock: () => monday + 1, version: V, serverVersion: V, profileId: pid, declared });
  expect(await m.commit(f.proof, f.device, 'qd', input(1, ok('qd', 'online'), monday + 2))).toMatchObject({ kind: 'verdict', verdict: { status: 'pending' } });
  const c = await pool.connect();
  let visit: Promise<string>, close: Promise<unknown>;
  try {
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, pid]);
    await c.query('SELECT 1 FROM quest_state WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [me, pid]);
    visit = f.store.quests.visit(f.proof, f.device, pid, monday + 3);
    await waitForLockWaiters(1);
    close = m.commit(other, device, 'qd', input(1, ok('qd', 'online'), monday + 4));
    await waitForLockWaiters(2);
  } finally { await c.query('ROLLBACK'); c.release(); }
  expect(await visit).toBe('ok');
  expect(await close).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  expect(await m.read(f.proof, f.device, 'qd')).toMatchObject({ status: 'settled' });
  const state = await f.store.quests.state(me, pid);
  expect(state!.settlementSequence).toBe(1);
  expect(state!.weekly.quests.find(q => q.typeId === 'W01')!.distinct).toEqual(['2026-11-16']);
});

// Migration 026 recreates the ledger source check after 025 (#1344) did: it must keep 'purchase' and add 'quest'. A quest row
// needs its receipt (a null ticket_id would escape the unique key) and no purchase columns.
it('keeps every ledger source after 025 and 026, accepts a purchase and a quest row, and refuses a quest row without receipt', async () => {
  const def = (await pool.query<{ d: string }>("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname='ledger_entries_source_check'")).rows[0]!.d;
  for (const source of ['match', 'afk', 'departure', 'streak', 'level', 'purchase', 'quest']) expect(def).toContain(`'${source}'`);
  expect((await pool.query("SELECT name FROM schema_migrations WHERE name LIKE '025_%' OR name LIKE '026_%' ORDER BY name")).rows.map(r => r.name as string)).toEqual(['025_shop_purchases.sql', '026_quest_state.sql']);
  const f = await harness(), me = f.proof.accountId;
  const insert = (ticket: string | null, request: string | null, item: string | null, source: string, gold: number) =>
    pool.query('INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,0,1,1)', [me, 'p1', ticket, request, item, source, gold]);
  await insert(null, 'r1', 'hat:cap', 'purchase', -50);
  await insert('quest:p1:daily:2026-11-16:A', null, null, 'quest', 5);
  expect((await pool.query('SELECT source FROM ledger_entries WHERE account_id=$1 ORDER BY id', [me])).rows.map(r => r.source as string)).toEqual(['purchase', 'quest']);
  await expect(insert(null, null, null, 'quest', 5)).rejects.toMatchObject({ code: '23514', constraint: 'ledger_entries_quest' });
  await expect(insert('quest:p1:daily:2026-11-16:B', 'r2', 'hat:cap', 'quest', 5)).rejects.toMatchObject({ code: '23514', constraint: 'ledger_entries_quest' });
});
