import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { START_MARK_MARGIN_MS } from '../src/match-store';
import { setStartMarkSince } from './start-mark-since';
import { localMatch, localSidesContract, tournamentContract } from './tournament-contract';
import { withDocs } from './achievement-claims-contract';

// Local tickets with a profile on side 1 and the tournament podium (#1346 slice 3) on PostgreSQL: the ticket's seat 1 is a second
// profile of its own account (migration 031), the podium is one transaction under the account row, the tickets share-locked.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await setStartMarkSince(pool, Date.now()); await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances CASCADE');
const harness = async (startMarkSince = -START_MARK_MARGIN_MS) => { await clean(); await setStartMarkSince(pool, startMarkSince); return accountHarness(pgStore(pool), pgAuthStore(pool)); };

localSidesContract('postgres', harness);
tournamentContract('postgres', harness, async () => (await pool.query<{ id: string; paid_profile_id: string | null; final_ticket_id: string | null }>('SELECT id, paid_profile_id, final_ticket_id FROM tournament_brackets ORDER BY id')).rows);

it('1497 postgres: the bracket rows go with the account, a ticket with its bracket, and a ticket row names a bracket of tournament mode only', async () => {
  const f = await harness(), me = f.proof.accountId;
  await withDocs(f);
  const t = f.store.tournaments;
  await t.openBracket(f.proof, f.device, { id: 'zb', format: 'single', players: 4, at: 1_000 });
  await localMatch(f, 'z1', 'tournament', [null, 'p1'], 1, { bracketId: 'zb', issuedAt: 100 });
  await localMatch(f, 'z2', 'tournament', ['p1', null], 0, { bracketId: 'zb', issuedAt: 110 });
  expect(await t.register(f.proof, f.device, { profileId: 'p1', bracketId: 'zb', matches: [{ ticketId: 'z1', winnerSide: 1 }, { ticketId: 'z2', winnerSide: 0 }], at: 5000 })).toEqual({ kind: 'booked' });
  expect((await pool.query('SELECT paid_at::int, paid_profile_id, final_ticket_id FROM tournament_brackets WHERE id=$1', ['zb'])).rows).toEqual([{ paid_at: 5000, paid_profile_id: 'p1', final_ticket_id: 'z2' }]);
  expect((await pool.query("SELECT count(*)::int AS n FROM match_tickets WHERE bracket_id='zb'")).rows[0].n).toBe(2);
  await pool.query('DELETE FROM accounts WHERE id=$1', [me]);
  expect((await pool.query('SELECT count(*)::int AS n FROM tournament_brackets')).rows[0].n).toBe(0);
  expect((await pool.query('SELECT count(*)::int AS n FROM match_tickets')).rows[0].n).toBe(0);
  expect((await pool.query("SELECT count(*)::int AS n FROM ledger_entries WHERE account_id=$1 AND source='tournament'", [me])).rows[0].n).toBe(0);
});
