import { expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
const write={profileId:'p1',name:'  Nina  ',country:'DE',chosen:false};
const empty={profileId:null,name:null,country:null,chosen:false,hidden:false};
const stored={profileId:'p1',name:'Nina',country:'DE',chosen:false,hidden:false};
export function boardEntryStoreContract(name:string,make:()=>Promise<Awaited<ReturnType<typeof accountHarness>>>):void {
 contractSuite(`1342 ${name} board entry store contract`,()=>{
  it('reads an all-null entry before any write, then publishes the stored form',async()=>{
   const f=await make();const b=f.store.boardEntries;
   expect(await b.read(f.proof,f.device)).toEqual(empty);
   expect(await b.publish(f.proof,f.device,write)).toEqual(stored);
   expect(await b.read(f.proof,f.device)).toEqual(stored);
   expect(await b.publish(f.proof,f.device,{...write,name:'Nora',chosen:true})).toEqual({...stored,name:'Nora',chosen:true});
  });
  it('setHidden then a publish from a second device of the same account leaves hidden=true',async()=>{
   const f=await make();const b=f.store.boardEntries;const second=await f.store.createDevice('second');
   await b.publish(f.proof,f.device,write);expect(await b.setHidden(f.proof,f.device,true)).toEqual({...stored,hidden:true});
   expect(await b.publish(f.proof,second,{...write,name:'Nora'})).toEqual({...stored,name:'Nora',hidden:true});
   expect(await b.read(f.proof,second)).toEqual({...stored,name:'Nora',hidden:true});
  });
  it('setHidden before any publish keeps hidden=true through the first publish',async()=>{
   const f=await make();const b=f.store.boardEntries;
   expect(await b.setHidden(f.proof,f.device,true)).toEqual({...empty,hidden:true});
   expect(await b.read(f.proof,f.device)).toEqual({...empty,hidden:true});
   expect(await b.publish(f.proof,f.device,write)).toEqual({...stored,hidden:true});
   expect(await b.setHidden(f.proof,f.device,false)).toEqual(stored);
  });
  it('shows the same hidden to every session of one account and isolates other accounts',async()=>{
   const f=await make();const b=f.store.boardEntries;const foreign=await f.other();const other=await f.store.createDevice('other-device');
   await f.auth.issue({hash:'grant-two',email:'one@example.com',accountId:f.proof.accountId,expiresAt:1000000,requestHash:'r'},100);
   const again=(await f.auth.redeem('grant-two',{hash:'session-two',csrfHash:'csrf',now:100,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
   const secondSession={...f.proof,sessionHash:'session-two'};expect(again.accountId).toBe(f.proof.accountId);
   await b.setHidden(f.proof,f.device,true);
   expect((await b.read(secondSession,f.device)).hidden).toBe(true);
   await b.publish(foreign,other,{...write,name:'Other'});
   expect(await b.read(foreign,other)).toEqual({...stored,name:'Other'});
   expect((await b.read(f.proof,f.device)).hidden).toBe(true);expect((await b.read(f.proof,f.device)).name).toBeNull();
   await b.deleteAllForAccount(f.proof.accountId);
   expect(await b.read(foreign,other)).toEqual({...stored,name:'Other'});
  });
  it('refuses a revoked or expired session and a device of another account',async()=>{
   const f=await make();const b=f.store.boardEntries;
   await b.publish(f.proof,f.device,write);
   await expect(b.read({...f.proof,sessionHash:'invalid'},f.device)).rejects.toMatchObject({code:'unauthorized'});
   await f.store.accounts.select(f.proof,f.device,{local:[],accountRevision:0,deviceRevision:0,choice:'local'},{maxDocs:100,maxBytes:100000});
   const foreign=await f.other();
   await expect(b.publish(foreign,f.device,write)).rejects.toMatchObject({code:'account-linked'});
   await expect(b.setHidden(foreign,f.device,true)).rejects.toMatchObject({code:'account-linked'});
   await f.auth.revoke(f.proof.sessionHash);
   for(const call of [()=>b.read(f.proof,f.device),()=>b.publish(f.proof,f.device,write),()=>b.setHidden(f.proof,f.device,true)])await expect(call()).rejects.toMatchObject({code:'unauthorized'});
   const expired=await make();expired.advance(200000);await expect(expired.store.boardEntries.read(expired.proof,expired.device)).rejects.toMatchObject({code:'unauthorized'});
  });
 });
}
