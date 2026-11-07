import type pg from 'pg';
import { beforeAll, afterAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { replayStoreContract } from './replay-store-contract';
let pool:pg.Pool;
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
afterAll(async()=>{await pool.end();});
const make=async()=>{await pool.query('TRUNCATE accounts,devices,account_login_grants,shared_replays CASCADE');return accountHarness(pgStore(pool),pgAuthStore(pool));};
replayStoreContract('postgres',make);
it('persists opaque account bodies and leaves no expired share row after a read',async()=>{
 const f=await make();const body={names:['A','B'],other:'opaque document'};await f.store.replays.putAccount(f.proof,f.device,'id',body);
 expect((await pool.query('SELECT body FROM account_replays WHERE account_id=$1',[f.proof.accountId])).rows[0].body).toEqual(body);
 const id=await f.store.replays.share(body,100);await f.store.replays.readShare(id,100+30*86400000);expect((await pool.query('SELECT id FROM shared_replays WHERE id=$1',[id])).rowCount).toBe(0);
});
