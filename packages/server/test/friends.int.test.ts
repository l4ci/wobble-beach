import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { pgPublicProfileStore } from '../src/pg-public-profile';
import { accountHarness } from './account-saves-contract';
import { friendsContract } from './friends-contract';

// The friends store contract (#2326) on PostgreSQL: migration 052's tables and board entry columns.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,board_entries,friendships,friend_requests CASCADE');

friendsContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, {
  async xp(f, accountId, profileId, xp) {
    await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,$3,0,0,1,$4)', [accountId, profileId, xp, f.proof.now()]);
  },
  async publicIdOf(_f, accountId) {
    return (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]?.public_id ?? null;
  },
});

// Rows only PostgreSQL can hold: written by an older server or caught inside a running deletion.
describe('2326 postgres rows outside the store', () => {
  async function pair() {
    await clean();
    const f = await accountHarness(pgStore(pool), pgAuthStore(pool));
    const other = await f.other(), device = await f.store.createDevice('device-other');
    await f.store.boardEntries.publish(f.proof, f.device, { profileId: 'prof-one', name: 'One', country: 'DE', chosen: false });
    await f.store.boardEntries.publish(other, device, { profileId: 'prof-two', name: 'Two', country: 'DE', chosen: false });
    const idOf = async (accountId: string) => (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]!.public_id;
    return { f, other, device, one: await idOf(f.proof.accountId), two: await idOf(other.accountId) };
  }

  it('reads a public row an older server hid (hidden only) as private: the profile is not found and the entry says private', async () => {
    const { f, one } = await pair();
    expect(await pgPublicProfileStore(pool).read(one)).not.toBeNull();
    await pool.query('UPDATE board_entries SET hidden = true WHERE account_id = $1', [f.proof.accountId]);
    expect(await pgPublicProfileStore(pool).read(one)).toBeNull();
    expect(await f.store.boardEntries.read(f.proof, f.device)).toMatchObject({ visibility: 'private', hidden: true });
  });

  it('keeps a Friends row an older server hid as friends', async () => {
    const { f, one } = await pair();
    await f.store.boardEntries.setVisibility(f.proof, f.device, 'friends');
    await pool.query('UPDATE board_entries SET hidden = true WHERE account_id = $1', [f.proof.accountId]);
    expect(await pgPublicProfileStore(pool).read(one)).toMatchObject({ visibility: 'friends' });
  });

  it('refuses a sender inside a running deletion as without an entry, like the memory store', async () => {
    const { f, two } = await pair();
    await pool.query('INSERT INTO pending_account_deletions(account_id, device_hashes) VALUES($1, $2)', [f.proof.accountId, []]);
    expect(await f.store.friends.send(f.proof.accountId, two, f.proof.now())).toBe('no-entry');
    expect((await pool.query('SELECT count(*)::int AS n FROM friend_requests')).rows[0].n).toBe(0);
  });
});
