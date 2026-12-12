import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type pg from 'pg';
import { beforeAll, afterAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { initializeDeletionJournal } from '../src/deletion-journal';
import { fileDeletionJournal } from '../src/deletion-store';
import { accountHarness } from './account-saves-contract';
import { boardEntryStoreContract } from './board-entry-store-contract';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
let pool:pg.Pool;
beforeAll(async()=>{if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');pool=createPool(process.env.DATABASE_URL);await migrate(pool);});
afterAll(async()=>{await pool.end();});
const make=async()=>{await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ratings,rating_changes CASCADE');return accountHarness(pgStore(pool),pgAuthStore(pool));};
boardEntryStoreContract('postgres',make,
 async(_f,accountId,at)=>{await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1000,1,$2)',[accountId,at]);},
 async(_f,accountId,at)=>{await pool.query('INSERT INTO rating_changes(ticket_id,account_id,created_at) VALUES($1,$2,$3)',[`held-${accountId}`,accountId,at]);});
const write={profileId:'p1',name:'Nina',country:'DE',chosen:true};
it('the publish upsert keeps hidden in the row and a hidden-only row holds no name',async()=>{
 const f=await make();const b=f.store.boardEntries;
 await b.setVisibility(f.proof,f.device, 'private');
 expect((await pool.query('SELECT profile_id,name,country,hidden FROM board_entries WHERE account_id=$1',[f.proof.accountId])).rows).toEqual([{profile_id:null,name:null,country:null,hidden:true}]);
 await b.publish(f.proof,f.device,{...write,name:'  Nina '});
 expect((await pool.query('SELECT profile_id,name,country,chosen,hidden,updated_at FROM board_entries WHERE account_id=$1',[f.proof.accountId])).rows).toEqual([{profile_id:'p1',name:'Nina',country:'DE',chosen:true,hidden:true,updated_at:'100'}]);
});
it('deleting the account (the deletion store removes the accounts row) leaves no board row: the FK cascade, not the explicit purge',async()=>{
 const f=await make();const b=f.store.boardEntries;await b.publish(f.proof,f.device,write);
 const other=await f.other();const foreignDevice=await f.store.createDevice('foreign-device');await b.publish(other,foreignDevice,{...write,name:'Other'});
 const dir=await mkdtemp(join(tmpdir(),'wobble-board-int-'));
 try{
  const path=join(dir,'journal');await initializeDeletionJournal(path);
  await f.auth.issueDeletion(hash('board-delete'),f.proof,1000000);
  // The explicit purge is skipped on purpose: only the FK cascade may remove the row.
  const purge=b.deleteAllForAccount;b.deleteAllForAccount=async()=>undefined;
  try{await f.store.deletions.delete(f.proof,hash('board-delete'),fileDeletionJournal(path));}finally{b.deleteAllForAccount=purge;}
  expect((await pool.query('SELECT 1 FROM accounts WHERE id=$1',[f.proof.accountId])).rowCount).toBe(0);
  expect((await pool.query('SELECT 1 FROM board_entries WHERE account_id=$1',[f.proof.accountId])).rowCount).toBe(0);
  expect((await pool.query('SELECT 1 FROM board_entries WHERE account_id=$1',[other.accountId])).rowCount).toBe(1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
