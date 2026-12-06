import type pg from 'pg';
import { describe, expect, it } from 'vitest';
import type { SessionInput } from '../src/auth-store';
import { errorReply } from '../src/http/errors';
import { pgAuthStore } from '../src/pg-auth-store';

/** The database drops mid-transaction: the first statement after BEGIN times out, and ROLLBACK fails on the dead connection. */
function droppingPool() {
 const seen:string[]=[];let released=0;
 const timeout=Object.assign(new Error('canceling statement due to statement timeout'),{code:'57014'});
 const client={
  async query(sql:string){
   seen.push(sql);
   if(sql.startsWith('BEGIN'))return {rows:[],rowCount:0};
   if(sql==='ROLLBACK')throw new Error('Connection terminated unexpectedly');
   throw timeout;
  },
  release(){released++;},
 };
 // `ensureTag` reads the account through the pool first: no number yet, so it opens its transaction.
 const pool={connect:async()=>client,query:async()=>({rows:[{number:null}],rowCount:1})} as unknown as pg.Pool;
 return {pool,seen,released:()=>released};
}

const session={hash:'s',csrfHash:'c',now:100,idleMs:10,absoluteMs:20,requestHash:'r'} as SessionInput;
const proof={accountId:'a',sessionHash:'s',now:()=>100};
const calls:[string,(store:ReturnType<typeof pgAuthStore>)=>Promise<unknown>][]=[
 ['issue',s=>s.issue({hash:'g',email:'x@example.com',accountId:null,expiresAt:200,requestHash:'r'},100)],
 ['redeem',s=>s.redeem('g',session)],
 ['session',s=>s.session('s',100,10)],
 ['setRole',s=>s.setRole('a',true)],
 ['issueDeletion',s=>s.issueDeletion('d',proof,200)],
 ['ensureTag',s=>s.ensureTag('a')],
];

describe('2008 a failing ROLLBACK keeps the original error', () => {
 it.each(calls)('%s answers 503 cloud-unavailable, not 500', async (_name, call) => {
  const {pool,seen,released}=droppingPool();
  const error=await call(pgAuthStore(pool)).then(()=>null,(e:unknown)=>e);
  expect(seen).toContain('ROLLBACK');
  expect(errorReply(error)).toEqual({status:503,body:{error:'cloud-unavailable'}});
  expect(released()).toBe(1);
 });
});
