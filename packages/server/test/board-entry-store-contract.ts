import { expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
const write={profileId:'p1',name:'  Nina  ',country:'DE',chosen:false};
const empty={profileId:null,name:null,country:null,chosen:false,hidden:false,visibility:'public',countryChangeAt:null,look:null};
const stored={profileId:'p1',name:'Nina',country:'DE',chosen:false,hidden:false,visibility:'public',countryChangeAt:null,look:null};
const DAY=86_400_000,LOCK=30*DAY;
type Harness=Awaited<ReturnType<typeof accountHarness>>;
/** Writes a ranked duel of the account at `at` (memory: the rating store; PostgreSQL: the row): `rate` a rated one, `hold` a held one (#1699). */
export type SeedDuel=(f:Harness,accountId:string,at:number)=>Promise<void>;
/** A new session of the harness account at the current clock: a 30-day step outlives every harness session. */
async function resume(f:Harness,tag:string):Promise<Harness['proof']> {
 const now=f.proof.now();
 await f.auth.issue({hash:`grant-${tag}`,email:'one@example.com',accountId:f.proof.accountId,expiresAt:now+1000000,requestHash:'r'},now);
 await f.auth.redeem(`grant-${tag}`,{hash:`session-${tag}`,csrfHash:'csrf',now,idleMs:100000,absoluteMs:200000,requestHash:'r'});
 return {...f.proof,sessionHash:`session-${tag}`};
}
export function boardEntryStoreContract(name:string,make:()=>Promise<Harness>,rate:SeedDuel,hold:SeedDuel):void {
 contractSuite(`1342 ${name} board entry store contract`,()=>{
  it('reads an all-null entry before any write, then publishes the stored form',async()=>{
   const f=await make();const b=f.store.boardEntries;
   expect(await b.read(f.proof,f.device)).toEqual(empty);
   expect(await b.publish(f.proof,f.device,write)).toEqual(stored);
   expect(await b.read(f.proof,f.device)).toEqual(stored);
   expect(await b.publish(f.proof,f.device,{...write,name:'Nora',chosen:true})).toEqual({...stored,name:'Nora',chosen:true});
  });
  it('2472 keeps the same look fields: the four known ones, its own parts array, and none as none',async()=>{
   const f=await make();const b=f.store.boardEntries;
   const look={skin:'skin-a',parts:['hat-a'],color:'c1',ball:'ball-a'};
   // A field the projection does not know (a later look field before its store change) is kept by neither store.
   const write2={...write,look:{...look,parts:[...look.parts],face:'face-a'} as typeof look};
   expect(await b.publish(f.proof,f.device,write2)).toEqual({...stored,look});
   write2.look.parts.push('hat-b');
   const read=await b.read(f.proof,f.device);expect(read).toEqual({...stored,look});
   // A read hands out its own copy: changing it does not change the store.
   read.look!.parts.push('hat-c');
   expect(await b.read(f.proof,f.device)).toEqual({...stored,look});
   expect(await b.publish(f.proof,f.device,write)).toEqual(stored);
  });
  it('setVisibility private then a publish from a second device of the same account stays private',async()=>{
   const f=await make();const b=f.store.boardEntries;const second=await f.store.createDevice('second');
   await b.publish(f.proof,f.device,write);expect(await b.setVisibility(f.proof,f.device, 'private')).toEqual({...stored,hidden:true,visibility:'private'});
   expect(await b.publish(f.proof,second,{...write,name:'Nora'})).toEqual({...stored,name:'Nora',hidden:true,visibility:'private'});
   expect(await b.read(f.proof,second)).toEqual({...stored,name:'Nora',hidden:true,visibility:'private'});
  });
  it('setVisibility private before any publish stays private through the first publish',async()=>{
   const f=await make();const b=f.store.boardEntries;
   expect(await b.setVisibility(f.proof,f.device, 'private')).toEqual({...empty,hidden:true,visibility:'private'});
   expect(await b.read(f.proof,f.device)).toEqual({...empty,hidden:true,visibility:'private'});
   expect(await b.publish(f.proof,f.device,write)).toEqual({...stored,hidden:true,visibility:'private'});
   expect(await b.setVisibility(f.proof,f.device, 'public')).toEqual(stored);
  });
  it('shows the same visibility to every session of one account and isolates other accounts',async()=>{
   const f=await make();const b=f.store.boardEntries;const foreign=await f.other();const other=await f.store.createDevice('other-device');
   await f.auth.issue({hash:'grant-two',email:'one@example.com',accountId:f.proof.accountId,expiresAt:1000000,requestHash:'r'},100);
   const again=(await f.auth.redeem('grant-two',{hash:'session-two',csrfHash:'csrf',now:100,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
   const secondSession={...f.proof,sessionHash:'session-two'};expect(again.accountId).toBe(f.proof.accountId);
   await b.setVisibility(f.proof,f.device, 'private');
   expect((await b.read(secondSession,f.device)).hidden).toBe(true);
   await b.publish(foreign,other,{...write,name:'Other'});
   expect(await b.read(foreign,other)).toEqual({...stored,name:'Other'});
   expect((await b.read(f.proof,f.device)).hidden).toBe(true);expect((await b.read(f.proof,f.device)).name).toBeNull();
   await b.deleteAllForAccount(f.proof.accountId);
   expect(await b.read(foreign,other)).toEqual({...stored,name:'Other'});
  });
  it('1699 AC-12 changes the country freely before the first ranked duel and stamps nothing',async()=>{
   const f=await make();const b=f.store.boardEntries;
   expect(await b.publish(f.proof,f.device,write)).toEqual(stored);
   expect(await b.publish(f.proof,f.device,{...write,country:'FR'})).toEqual({...stored,country:'FR'});
   expect(await b.publish(f.proof,f.device,{...write,country:'NL'})).toEqual({...stored,country:'NL'});
   // The first ranked duel after the last change starts no lock: only a change after it does.
   await rate(f,f.proof.accountId,f.proof.now());
   expect(await b.read(f.proof,f.device)).toEqual({...stored,country:'NL'});
  });
  it('1699 AC-12 after the first ranked duel accepts one change in 30 days, refuses an earlier one with its date and never a rename',async()=>{
   const f=await make();const b=f.store.boardEntries;
   await b.publish(f.proof,f.device,write);await rate(f,f.proof.accountId,f.proof.now());f.advance(10);
   const first=f.proof.now();
   expect(await b.publish(f.proof,f.device,{...write,country:'FR'})).toEqual({...stored,country:'FR',countryChangeAt:first+LOCK});
   expect(await b.publish(f.proof,f.device,{...write,name:'Nora',country:'FR',chosen:true})).toEqual({...stored,name:'Nora',country:'FR',chosen:true,countryChangeAt:first+LOCK});
   expect(await b.setVisibility(f.proof,f.device, 'private')).toEqual({...stored,name:'Nora',country:'FR',chosen:true,hidden:true,visibility:'private',countryChangeAt:first+LOCK});
   f.advance(LOCK-1);const day29=await resume(f,'day29');
   // The refusal is whole: neither the name nor the country of the refused write is kept.
   await expect(b.publish(day29,f.device,{...write,name:'Nell',country:'NL'})).rejects.toMatchObject({code:'country-locked',countryChangeAt:first+LOCK});
   expect(await b.read(day29,f.device)).toEqual({...stored,name:'Nora',country:'FR',chosen:true,hidden:true,visibility:'private',countryChangeAt:first+LOCK});
   f.advance(1);const day30=await resume(f,'day30');
   expect(await b.read(day30,f.device)).toMatchObject({country:'FR',countryChangeAt:null});
   expect(await b.publish(day30,f.device,{...write,country:'NL'})).toEqual({...stored,country:'NL',hidden:true,visibility:'private',countryChangeAt:first+2*LOCK});
  });
  it('1699 AC-12 a held duel counts as ranked and a change to or from XX is a change like any other',async()=>{
   const f=await make();const b=f.store.boardEntries;
   await b.publish(f.proof,f.device,write);await hold(f,f.proof.accountId,f.proof.now());
   const at=f.proof.now();
   expect(await b.publish(f.proof,f.device,{...write,country:'XX'})).toEqual({...stored,country:'XX',countryChangeAt:at+LOCK});
   await expect(b.publish(f.proof,f.device,{...write,country:'DE'})).rejects.toMatchObject({code:'country-locked',countryChangeAt:at+LOCK});
   // Another account is not locked by this one.
   const other=await f.other();const otherDevice=await f.store.createDevice('other-device');
   await b.publish(other,otherDevice,write);
   expect(await b.publish(other,otherDevice,{...write,country:'FR'})).toEqual({...stored,country:'FR'});
  });
  it('refuses a revoked or expired session and a device of another account',async()=>{
   const f=await make();const b=f.store.boardEntries;
   await b.publish(f.proof,f.device,write);
   await expect(b.read({...f.proof,sessionHash:'invalid'},f.device)).rejects.toMatchObject({code:'unauthorized'});
   await f.store.accounts.select(f.proof,f.device,{local:[],accountRevision:0,deviceRevision:0,choice:'local'},{maxDocs:100,maxBytes:100000});
   const foreign=await f.other();
   await expect(b.publish(foreign,f.device,write)).rejects.toMatchObject({code:'account-linked'});
   await expect(b.setVisibility(foreign,f.device, 'private')).rejects.toMatchObject({code:'account-linked'});
   await f.auth.revoke(f.proof.sessionHash);
   for(const call of [()=>b.read(f.proof,f.device),()=>b.publish(f.proof,f.device,write),()=>b.setVisibility(f.proof,f.device, 'private')])await expect(call()).rejects.toMatchObject({code:'unauthorized'});
   const expired=await make();expired.advance(200000);await expect(expired.store.boardEntries.read(expired.proof,expired.device)).rejects.toMatchObject({code:'unauthorized'});
  });
 });
}
