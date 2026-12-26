import { expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import { newProfileStats, normalizeCollection, type AccountCollection } from '@wobble/shared';
import type { DocStore } from '../src/store';
import type { AuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { testApp } from './test-app';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
export const collection=(n:number):AccountCollection=>[{key:'streak:1',body:{cur:n,best:n},updatedAt:0}];
export async function accountHarness(store:DocStore,auth:AuthStore) {
 let now=100;
 await auth.issue({hash:'grant-one',email:'one@example.com',accountId:null,expiresAt:1000000,requestHash:'r'},now);
 const a=(await auth.redeem('grant-one',{hash:'session-one',csrfHash:'csrf',now,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
 const proof:AccountProof={accountId:a.accountId,sessionHash:'session-one',now:()=>now};
 const device=await store.createDevice('device-one');
 const other=async()=>{
  await auth.issue({hash:'grant-other',email:'other@example.com',accountId:null,expiresAt:1000000,requestHash:'r'},now);
  const a=(await auth.redeem('grant-other',{hash:'session-other',csrfHash:'csrf',now,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
  return {accountId:a.accountId,sessionHash:'session-other',now:()=>now} satisfies AccountProof;
 };
 return {store,auth,proof,device,other,advance:(n:number)=>{now+=n;}};
}
/** The harness behind the HTTP routes: its account signed in on its device. The caller closes `app`. */
export async function harnessHttp(f:Awaited<ReturnType<typeof accountHarness>>) {
 const app=await testApp({store:f.store,hashSecret:s=>s,now:f.proof.now,matches:{enabled:true,sweepMs:0},auth:{store:f.auth,policy:loadAuthPolicy({})}});
 return {app,headers:{authorization:'Bearer device-one',origin:'https://wobble-beach.gg',cookie:'wobble_session=session-one','x-csrf-token':'csrf','content-type':'application/json'}};
}
/** Text JSON allows and `jsonb` refuses (#2781). */
export const UNSTORABLE:readonly [string,string][]=[['a NUL','a\u0000b'],['a high surrogate alone','a\ud83d'],['a low surrogate alone','\ude00b']];
export function accountSaveContract(name:string,make:()=>Promise<Awaited<ReturnType<typeof accountHarness>>>):void {
 contractSuite(`223 ${name} atomic account save contract`,()=>{
  it('1865 refuses local selection from a linked device and leaves the saved collection intact',async()=>{
   const {store,proof,device}=await make();
   await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   await expect(store.accounts.select(proof,device,{local:collection(2),accountRevision:1,deviceRevision:0,choice:'local'},limits)).rejects.toMatchObject({code:'invalid-choice'});
   expect((await store.accounts.read(proof,device)).account).toEqual({collection:collection(1),revision:1});
  });
  it('936 select keeps the chosen save, links the device and deletes its guest docs; nothing else is kept',async()=>{
   const {store,proof,device}=await make();await store.upsert(device,[{...collection(1)[0]!,updatedAt:50}]);
   expect(await store.accounts.read(proof,device)).toEqual({account:null,device:{collection:collection(1),revision:1,linked:false}});
   expect((await store.since(device,0,500)).docs[0]!.updatedAt).toBe(50);
   expect(await store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits)).toEqual({collection:collection(2),revision:1});
   expect(await store.accounts.read(proof,device)).toEqual({account:{collection:collection(2),revision:1},device:{collection:[],revision:1,linked:true}});
   expect(store.accounts).not.toHaveProperty('snapshots');expect(store.accounts).not.toHaveProperty('restore');
   await expect(store.upsert(device,collection(3))).rejects.toMatchObject({code:'account-linked'});await expect(store.since(device,0,500)).rejects.toMatchObject({code:'account-linked'});
  });
  it.each(UNSTORABLE)('2781 refuses a save with %s and keeps answering the profile check',async(_label,text)=>{
   const f=await make();const {app,headers}=await harnessHttp(f);
   const save=(id:string,name:string):AccountCollection=>[{key:`profile:${id}`,body:{id,name,ballEquipmentVersion:2},updatedAt:0}];
   const profileCheck=async()=>(await app.inject({url:'/account/economy/p',headers})).statusCode;
   try {
    const select=(local:AccountCollection)=>app.inject({method:'POST',url:'/v4/account/saves/select',headers,payload:JSON.stringify({local,accountRevision:0,deviceRevision:0,choice:'local'})});
    const refusedSelect=await select(save('p',text));
    expect([refusedSelect.statusCode,await profileCheck()]).toEqual([400,404]);
    expect((await select(save('p','Ada'))).statusCode).toBe(200);
    for(const collection of [save('p',text),[...save('p','Ada'),...save(text,'Bob')]]){
     const put=await app.inject({method:'PUT',url:'/v4/account/saves',headers,payload:JSON.stringify({collection,revision:1})});
     expect([put.statusCode,put.json(),await profileCheck()]).toEqual([400,{error:'collection'},200]);
    }
    expect((await f.store.accounts.read(f.proof,f.device)).account?.revision).toBe(1);
   } finally {await app.close();}
  });
  it('2781 cuts an over-long name in a save before the emoji, so the profile check answers',async()=>{
   const f=await make();const {app,headers}=await harnessHttp(f);
   try {
    const local=[{key:'profile:p',body:{id:'p',name:'a'.repeat(17)+'😀',ballEquipmentVersion:2},updatedAt:0}];
    const saved=await app.inject({method:'POST',url:'/v4/account/saves/select',headers,payload:{local,accountRevision:0,deviceRevision:0,choice:'local'}});
    expect(saved.json().collection[0].body.name).toBe('a'.repeat(17));
    expect((await app.inject({url:'/account/economy/p',headers})).statusCode).toBe(200);
   } finally {await app.close();}
  });
  it('2687 keeps the outfit slots of a profile when a device with a version before them writes the save',async()=>{
   const {store,proof,device}=await make();
   const outfit=(color:string)=>({skin:{id:'bumps',parts:[]},color,ball:'ball:logo'});
   const save=(name:string,outfits?:unknown):AccountCollection=>normalizeCollection([{key:'profile:p',body:{id:'p',name,color:'Orange',ball:'ball:logo',ballEquipmentVersion:2,country:'DE',skin:{id:'bumps',parts:[]},inventory:['bumps'],...(outfits?{outfits}:{})}}])!;
   const slots=[outfit('Blau'),null,outfit('Orange')];
   await store.accounts.select(proof,device,{local:save('Ada',slots),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   // The old version read the save without the slots and writes the whole profile back.
   expect(await store.accounts.write(proof,device,save('Bea'),1,limits)).toEqual({collection:save('Bea',slots),revision:2});
   const kept=(await store.accounts.read(proof,device)).account!;
   expect(kept).toEqual({collection:save('Bea',slots),revision:2});
   expect(kept.collection[0]!.body).toMatchObject({name:'Bea',outfits:slots});
   // A sent slot counts. One that is empty there is "not known": the device may have filled its slots before its first sync.
   const next=[outfit('Orange'),outfit('Blau')];
   expect(await store.accounts.write(proof,device,save('Bea',next),2,limits)).toEqual({collection:save('Bea',[...next,outfit('Orange')]),revision:3});
   // The quota sees the slots it keeps.
   await expect(store.accounts.write(proof,device,save('Cleo'),3,{...limits,maxBytes:JSON.stringify(save('Cleo')).length})).rejects.toThrow('quota');
   // A deleted profile takes its slots along.
   expect(await store.accounts.write(proof,device,[{key:'profile:p',body:null,updatedAt:0}],3,limits)).toEqual({collection:[{key:'profile:p',body:null,updatedAt:0}],revision:4});
  });
  it('limits stats growth by the server write time and caps the first write',async()=>{
   const {store,proof,device,advance}=await make();
   const stats=(o:object):AccountCollection=>[{key:'stats:p1',body:{...newProfileStats(),...o},updatedAt:0}];
   await expect(store.accounts.select(proof,device,{local:stats({xp:3_000_000}),accountRevision:0,deviceRevision:0,choice:'local'},limits)).rejects.toMatchObject({code:'implausible'});
   await store.accounts.select(proof,device,{local:stats({xp:100}),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   await expect(store.accounts.write(proof,device,stats({xp:60_000}),1,limits)).rejects.toMatchObject({code:'implausible'});
   advance(1000); // a short elapsed time still counts as one day
   expect(await store.accounts.write(proof,device,stats({xp:40_000}),1,limits)).toMatchObject({revision:2});
  });
  it('936 choosing the account keeps it and deletes the guest docs of the joining device',async()=>{
   const {store,proof,device}=await make();await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   const second=await store.createDevice('device-two');await store.upsert(second,collection(5));
   expect(await store.accounts.select(proof,second,{local:collection(6),accountRevision:1,deviceRevision:1,choice:'account'},limits)).toEqual({collection:collection(1),revision:2});
   expect(await store.accounts.read(proof,second)).toEqual({account:{collection:collection(1),revision:2},device:{collection:[],revision:1,linked:true}});
  });
  it('936 a refused select deletes nothing: no account plus choice account, a stale revision, an oversized save',async()=>{
   const {store,proof,device}=await make();await store.upsert(device,collection(1));
   await expect(store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'account'},limits)).rejects.toMatchObject({code:'invalid-choice'});
   await expect(store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:0,choice:'local'},limits)).rejects.toMatchObject({code:'conflict'});
   await expect(store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},{...limits,maxBytes:1})).rejects.toThrow('quota');
   expect(await store.accounts.read(proof,device)).toEqual({account:null,device:{collection:collection(1),revision:1,linked:false}});
   expect((await store.since(device,0,500)).docs).toEqual(collection(1));
  });
  it('817 polls with known revisions: unchanged answers no collections, any revision or link change answers the full read',async()=>{
   const {store,proof,device}=await make();
   await store.upsert(device,collection(1));
   const known=(r:{account:{revision:number}|null;device:{revision:number;linked:boolean}})=>({account:r.account?.revision??null,device:r.device.revision,linked:r.device.linked});
   let shown=await store.accounts.read(proof,device);
   expect(await store.accounts.poll(proof,device,known(shown))).toEqual({unchanged:true});
   expect(await store.accounts.poll(proof,device,{...known(shown),device:0})).toEqual(shown);
   expect(await store.accounts.poll(proof,device,{...known(shown),linked:true})).toEqual(shown);
   expect(await store.accounts.poll(proof,device,{...known(shown),account:0})).toEqual(shown);
   await store.upsert(device,[{key:'streak:2',body:{cur:1,best:1},updatedAt:0}]);
   expect(await store.accounts.poll(proof,device,known(shown))).toEqual(await store.accounts.read(proof,device));
   shown=await store.accounts.read(proof,device);
   await store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:shown.device.revision,choice:'local'},limits);
   const linked=await store.accounts.read(proof,device);expect(linked.account?.revision).toBe(1);
   expect(await store.accounts.poll(proof,device,known(shown))).toEqual(linked);
   expect(await store.accounts.poll(proof,device,known(linked))).toEqual({unchanged:true});
   await store.accounts.write(proof,device,collection(3),1,limits);
   expect(await store.accounts.poll(proof,device,known(linked))).toEqual(await store.accounts.read(proof,device));
  });
  it('does not silently overwrite an arriving guest push or a newer account revision',async()=>{
   const {store,proof,device}=await make();const displayed=await store.accounts.read(proof,device);await store.upsert(device,collection(1));
   await expect(store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:displayed.device.revision,choice:'local'},limits)).rejects.toMatchObject({code:'conflict'});
   expect((await store.accounts.read(proof,device)).account).toBeNull();expect((await store.since(device,0,500)).docs).toEqual(collection(1));
   await store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits);
   await store.accounts.write(proof,device,collection(3),1,limits);
   await expect(store.accounts.write(proof,device,collection(4),1,limits)).rejects.toMatchObject({code:'conflict'});
   const second=await store.createDevice('device-two');await expect(store.accounts.select(proof,second,{local:collection(4),accountRevision:1,deviceRevision:0,choice:'local'},limits)).rejects.toMatchObject({code:'conflict'});
   expect((await store.accounts.read(proof,device)).account).toEqual({collection:collection(3),revision:2});
  });
  it('serializes simultaneous account writes so exactly one CAS wins',async()=>{
   const {store,proof,device}=await make();await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   const second=await store.createDevice('device-two');await store.accounts.select(proof,second,{local:collection(1),accountRevision:1,deviceRevision:0,choice:'account'},limits);
   const results=await Promise.allSettled([store.accounts.write(proof,device,collection(2),2,limits),store.accounts.write(proof,second,collection(3),2,limits)]);
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);expect((await store.accounts.read(proof,device)).account?.revision).toBe(3);
  });
  it('rolls back an oversized conditional push without changing the revision',async()=>{
   const {store,proof,device}=await make();await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   await expect(store.accounts.write(proof,device,collection(2),1,{...limits,maxBytes:1})).rejects.toThrow('quota');
   expect((await store.accounts.read(proof,device)).account).toEqual({collection:collection(1),revision:1});
  });
  it('honors revocation/expiry at transaction entry after a successful earlier guard check',async()=>{
   const {store,auth,proof,device,advance}=await make();expect(await auth.session(proof.sessionHash,proof.now(),100000)).not.toBeNull();
   await auth.revoke(proof.sessionHash);await expect(store.accounts.select(proof,device,{local:[],accountRevision:0,deviceRevision:0,choice:'local'},limits)).rejects.toMatchObject({code:'unauthorized'});
   const f=await make();f.advance(100000);await expect(f.store.accounts.read(f.proof,f.device)).rejects.toMatchObject({code:'unauthorized'});advance(1);
  });
  it('uses projected normalized whole collections including tombstones and rejects duplicate keys',()=>{
   const value=normalizeCollection([{key:'stats:p',body:{games:3},updatedAt:999},{key:'profile:p',body:{id:'p',name:'Player',device:'tilt',settings:{secret:true}},updatedAt:1},{key:'streak:1',body:null,updatedAt:10}]);
   expect(value?.map(d=>d.key)).toEqual(['profile:p','stats:p','streak:1']);expect(value?.every(d=>d.updatedAt===0)).toBe(true);expect(value?.[0]!.body).not.toHaveProperty('device');expect(value?.[0]!.body).not.toHaveProperty('settings');
   expect(normalizeCollection([...collection(1),...collection(2)])).toBeNull();expect(normalizeCollection([{key:'settings',body:{},updatedAt:0}])).toBeNull();
  });
 });
}
