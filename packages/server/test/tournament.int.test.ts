import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { localMatch, localSidesContract, tournamentContract } from './tournament-contract';
import { withDocs } from './achievement-claims-contract';

// Local tickets with a profile on side 1 and the tournament podium (#1346 slice 3) on PostgreSQL: the ticket's seat 1 is a second
// profile of its own account (migration 031), the podium is one transaction under the account row, the tickets share-locked.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances CASCADE');
const harness = async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); };

localSidesContract('postgres', harness);
tournamentContract('postgres', harness, async () => (await pool.query<{ ticket_id: string; receipt: string }>('SELECT ticket_id, receipt FROM tournament_matches ORDER BY ticket_id')).rows);

it('1346 postgres: the podium rows and entry go with the account row, and with a ticket the row of it', async () => {
  const f = await harness(), me = f.proof.accountId;
  await withDocs(f);
  await localMatch(f, 'z1', 'tournament', [null, 'p1'], 1);
  await localMatch(f, 'z2', 'tournament', ['p1', null], 0);
  expect(await f.store.tournaments.register(f.proof, f.device, { profileId: 'p1', matches: [{ ticketId: 'z1', winnerSide: 1 }, { ticketId: 'z2', winnerSide: 0 }], at: 5000 })).toEqual({ kind: 'booked' });
  expect((await pool.query('SELECT count(*)::int AS n FROM tournament_matches WHERE account_id=$1', [me])).rows[0].n).toBe(2);
  await pool.query("DELETE FROM match_tickets WHERE id='z1'");
  expect((await pool.query('SELECT ticket_id FROM tournament_matches WHERE account_id=$1', [me])).rows).toEqual([{ ticket_id: 'z2' }]);
  await pool.query('DELETE FROM accounts WHERE id=$1', [me]);
  expect((await pool.query('SELECT count(*)::int AS n FROM tournament_matches')).rows[0].n).toBe(0);
  expect((await pool.query("SELECT count(*)::int AS n FROM ledger_entries WHERE account_id=$1 AND source='tournament'", [me])).rows[0].n).toBe(0);
});
