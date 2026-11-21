import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, type MatchDeclared } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { accountHarness } from './account-saves-contract';
import { questLedgerContract } from './quest-ledger-contract';
import { ZONE, profileBody, questClient, statsBody } from './quest-fixtures';

// Server quests (#1345) on PostgreSQL: credits in the ticket's transaction after its ledger booking, once per quest receipt.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,quest_state CASCADE');
const harness = async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); };

questLedgerContract('postgres', harness);

const V = CANONICAL_VERSION;
const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } };
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 };

it('rolls back only the quest credit on a fault: the ticket settles and its match award is booked', async () => {
  const f = await harness(), m = f.store.matches, me = f.proof.accountId, pid = questClient.creditingProfile();
  const deviceRevision = (await f.store.accounts.read(f.proof, f.device)).device.revision;
  await f.store.accounts.select(f.proof, f.device, { local: [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }], accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
  // A stored state the reducers cannot read makes the credit throw.
  await pool.query('INSERT INTO quest_state(account_id,profile_id,state,updated_at) VALUES($1,$2,$3::jsonb,1)', [me, pid, JSON.stringify({ zone: ZONE, archived: 5 })]);
  await m.issue(f.proof, f.device, { id: 'qf', profileId: pid, declared, mode: 'bot', rules: { mode: 'bot', custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: V, issuedAt: 100, expiresAt: 100 + MATCH_TICKET_TTL_MS }, 20);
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

// Migration 026 recreates the ledger source check after 025 (#1344) did: it must keep 'purchase' and add 'quest'.
it('keeps every ledger source after 026 and accepts a quest row and, once 025 is applied, a purchase row', async ({ skip }) => {
  const def = (await pool.query<{ d: string }>("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname='ledger_entries_source_check'")).rows[0]!.d;
  for (const source of ['match', 'afk', 'departure', 'streak', 'level', 'purchase', 'quest']) expect(def).toContain(`'${source}'`);
  const f = await harness(), me = f.proof.accountId;
  await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1','quest:p1:daily:2026-11-16:A','quest',5,0,1,1)", [me]);
  const has025 = (await pool.query("SELECT 1 FROM schema_migrations WHERE name LIKE '025_%'")).rowCount;
  if (!has025) { skip('025 (#1344) is not on this branch yet; the purchase insert runs once it is'); return; }
  await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,'p1',NULL,'r1','hat:cap','purchase',-50,0,1,1)", [me]);
  expect((await pool.query("SELECT source FROM ledger_entries WHERE account_id=$1 ORDER BY id", [me])).rows.map(r => r.source)).toEqual(['quest', 'purchase']);
});
