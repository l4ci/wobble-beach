import { describe, expect, it } from 'vitest';
import { memoryAccountNumbers } from '../src/account-numbers';
import { memoryAuthStore } from '../src/auth-store';

describe('1702 account number allocation',()=>{
 it('keeps four digits below half full, then draws five digits including retired numbers in the count',()=>{
  const bounds:[number,number][]=[];let next=1000;
  const numbers=memoryAccountNumbers((lo,hi)=>{bounds.push([lo,hi]);return lo===1000?next++:10000;});
  for(let i=0;i<4500;i++){expect(numbers.ensure(`a${i}`)).toBe(1000+i);numbers.retire(`a${i}`);}
  expect(bounds.at(-1)).toEqual([1000,9999]);
  expect(numbers.ensure('five')).toBe(10000);expect(bounds.at(-1)).toEqual([10000,99999]);
 });
 it('bounds collision retries before moving to the next width',()=>{
  const ranges:number[]=[];const numbers=memoryAccountNumbers((lo)=>{ranges.push(lo);return lo;});
  expect(numbers.ensure('first')).toBe(1000);
  expect(numbers.ensure('collision')).toBe(10000);
  expect(ranges).toHaveLength(34);expect(ranges.at(-1)).toBe(10000);
 });
 it('does not allocate for grant requests or unknown accounts',async()=>{
  let draws=0;const auth=memoryAuthStore(undefined,()=>{draws++;return 4821;});
  await auth.issue({hash:'pending',email:'pending@example.com',accountId:null,expiresAt:200,requestHash:'r'},100);
  expect(await auth.accountByEmail('pending@example.com')).toBeNull();
  expect(await auth.ensureTag('missing')).toBeNull();expect(draws).toBe(0);
  const a=(await auth.redeem('pending',{hash:'s',now:100,csrfHash:'c',idleMs:100,absoluteMs:200,requestHash:'r'}))!;
  expect(draws).toBe(0);expect(await auth.ensureTag(a.accountId)).toBe(4821);expect(draws).toBe(1);
 });
});
