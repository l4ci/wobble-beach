import { describe, expect, it } from 'vitest';
import { migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { throwawaySchemas } from './throwaway-schema';
const schemas=throwawaySchemas();

describe('1702 postgres account number allocation',()=>{
 it('repairs an activated account with no row and serialises concurrent session replies',async()=>{
  const pool=await schemas.fresh();await migrate(pool);
  const a=(await pool.query("INSERT INTO accounts(email,activated) VALUES('late@example.com',true) RETURNING id")).rows[0];
  const inactive=(await pool.query("INSERT INTO accounts(email,activated) VALUES('pending@example.com',false) RETURNING id")).rows[0];
  const first=pgAuthStore(pool),second=pgAuthStore(schemas.another(pool));
  expect(await first.ensureTag(inactive.id)).toBeNull();
  expect(await first.ensureTag('00000000-0000-4000-8000-000000000000')).toBeNull();
  const tags=await Promise.all([first.ensureTag(a.id),second.ensureTag(a.id)]);
  expect(tags[0]).toEqual(expect.any(Number));expect(tags[0]).toBeGreaterThanOrEqual(1000);expect(tags[0]).toBeLessThanOrEqual(9999);expect(tags[1]).toBe(tags[0]);
  expect((await pool.query('SELECT * FROM account_numbers')).rows).toEqual([{number:tags[0],account_id:a.id}]);
 });
 it('counts retired numbers towards half full and serialises the four-to-five digit transition at 4500',async()=>{
  const pool=await schemas.fresh();await migrate(pool);
  await pool.query('INSERT INTO account_numbers(number) SELECT generate_series(1000,5498)');
  const a=(await pool.query("INSERT INTO accounts(email) VALUES('last4@example.com') RETURNING id")).rows[0];
  const b=(await pool.query("INSERT INTO accounts(email) VALUES('first5@example.com') RETURNING id")).rows[0];
  const bounds:number[][]=[];const auth=pgAuthStore(pool,{drawTag:(lo,hi)=>{bounds.push([lo,hi]);return lo===1000?5499:10000;}});
  const tags=await Promise.all([auth.ensureTag(a.id),auth.ensureTag(b.id)]);
  expect(tags.sort((x,y)=>x!-y!)).toEqual([5499,10000]);
  expect(bounds).toEqual([[1000,9999],[10000,99999]]);
 });
 it('bounds collision retries in a width before growing and never redraws an issued number',async()=>{
  const pool=await schemas.fresh();await migrate(pool);
  await pool.query('INSERT INTO account_numbers(number) VALUES(1000)');
  const a=(await pool.query("INSERT INTO accounts(email) VALUES('collision@example.com') RETURNING id")).rows[0];
  let attempts=0;const auth=pgAuthStore(pool,{drawTag:lo=>{attempts++;return lo;}});
  expect(await auth.ensureTag(a.id)).toBe(10000);expect(attempts).toBe(33);
  expect(await auth.ensureTag(a.id)).toBe(10000);expect(attempts).toBe(33);
  expect((await pool.query('SELECT account_id FROM account_numbers WHERE number=1000')).rows).toEqual([{account_id:null}]);
 });
});
