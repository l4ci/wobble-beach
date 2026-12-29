import { randomInt } from 'node:crypto';
import type pg from 'pg';
import { liveAccount } from './pg-read-fence';
import { withTransaction } from './pg-transaction';

/** Inclusive bounds; injectable so collision and width transitions are deterministic in tests. */
export type TagDraw = (lo:number,hi:number)=>number;
const drawRandom:TagDraw=(lo,hi)=>randomInt(lo,hi+1);
const MAX_NUMBER=2_147_483_647; // PostgreSQL integer, including the last (partial) decimal width.
const ATTEMPTS=32;
const ALLOCATION_LOCK=710_041;
function rangeEnd(lo:number):number {
 return Math.min(lo*10-1,MAX_NUMBER);
}

/** Taken numbers outlive their accounts. This store is only for dev/tests, within one process. */
export function memoryAccountNumbers(draw:TagDraw=drawRandom) {
 const assigned=new Map<string,number>();const taken=new Set<number>();
 return {
  ensure(accountId:string):number {
   const existing=assigned.get(accountId);if(existing!==undefined)return existing;
   for(let lo=1000;lo<=MAX_NUMBER;lo*=10){
    const hi=rangeEnd(lo);let count=0;for(const n of taken)if(n>=lo&&n<=hi)count++;
    if(count>=(hi-lo+1)/2)continue;
    for(let attempt=0;attempt<ATTEMPTS;attempt++){
     const number=draw(lo,hi);if(!Number.isInteger(number)||number<lo||number>hi)throw new Error('account number draw outside range');
     if(taken.has(number))continue;
     taken.add(number);assigned.set(accountId,number);return number;
    }
   }
   throw new Error('account number space exhausted');
  },
  get(accountId:string):number|null { return assigned.get(accountId)??null; },
  retire(accountId:string):void { assigned.delete(accountId); },
 };
}

/** The advisory transaction lock serialises width counts and allocations across API replicas. */
export async function ensurePgTag(pool:pg.Pool,accountId:string,lockTimeoutMs:number,draw:TagDraw=drawRandom):Promise<number|null> {
 const find=async(c:Pick<pg.Pool,'query'>|pg.PoolClient)=>{
  const r=await c.query<{number:number|null}>(`SELECT n.number FROM accounts a LEFT JOIN account_numbers n ON n.account_id=a.id
   WHERE a.id=$1 AND a.activated AND ${liveAccount('a.id')}`,[accountId]);
  return r.rows[0];
 };
 const existing=await find(pool);if(!existing)return null;if(existing.number!==null)return existing.number;
 try {
  return await withTransaction(pool,async c=>{
   await c.query("SELECT set_config('lock_timeout',$1,true)",[String(lockTimeoutMs)]);
   await c.query('SELECT pg_advisory_xact_lock($1)',[ALLOCATION_LOCK]);
   const current=await find(c);
   if(!current||current.number!==null)return current?.number??null;
   for(let lo=1000;lo<=MAX_NUMBER;lo*=10){
    const hi=rangeEnd(lo);
    const used=await c.query<{n:number}>('SELECT count(*)::int AS n FROM account_numbers WHERE number BETWEEN $1 AND $2',[lo,hi]);
    if(used.rows[0]!.n>=(hi-lo+1)/2)continue;
    for(let attempt=0;attempt<ATTEMPTS;attempt++){
     const number=draw(lo,hi);if(!Number.isInteger(number)||number<lo||number>hi)throw new Error('account number draw outside range');
     const inserted=await c.query<{number:number}>('INSERT INTO account_numbers(number,account_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING number',[number,accountId]);
     if(inserted.rowCount)return number;
     const won=await find(c);if(!won||won.number!==null)return won?.number??null;
    }
   }
   throw new Error('account number space exhausted');
  });
 } catch(error) {
  // A purge between the activated-account read and INSERT removed the FK target.
  if(error&&typeof error==='object'&&'code' in error&&error.code==='23503')return null;
  throw error;
 }
}
