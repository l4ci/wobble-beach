import { expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import { normalizeCollection, type AccountCollection } from '@wobble/shared';
import type { DocStore } from '../src/store';
import type { AuthStore } from '../src/auth-store';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as limits, type AccountProof } from '../src/account-save-store';
export const collection=(n:number):AccountCollection=>[{key:'streak:1',body:{cur:n,best:n},updatedAt:0}];
export async function accountHarness(store:DocStore,auth:AuthStore) {
 let now=100;
 await auth.issue({hash:'grant-one',email:'one@example.com',accountId:null,expiresAt:1000000,requestHash:'r'},now);
 const a=(await auth.redeem('grant-one',{hash:'session-one',csrfHash:'csrf',now,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
 const proof:AccountProof={accountId:a.accountId,sessionHash:'session-one',now:()=>now};
 store.accounts.bindSessionCheck?.(auth.isSessionLive!.bind(auth));
 const device=await store.createDevice('device-one');
 const other=async()=>{
  await auth.issue({hash:'grant-other',email:'other@example.com',accountId:null,expiresAt:1000000,requestHash:'r'},now);
  const a=(await auth.redeem('grant-other',{hash:'session-other',csrfHash:'csrf',now,idleMs:100000,absoluteMs:200000,requestHash:'r'}))!;
  return {accountId:a.accountId,sessionHash:'session-other',now:()=>now} satisfies AccountProof;
 };
 return {store,auth,proof,device,other,advance:(n:number)=>{now+=n;}};
}
export function accountSaveContract(name:string,make:()=>Promise<Awaited<ReturnType<typeof accountHarness>>>):void {
 contractSuite(`223 ${name} atomic account save contract`,()=>{
  it('shows all candidates without linking, preserves every distinct source before explicit local adoption',async()=>{
   const {store,proof,device}=await make();await store.upsert(device,[{...collection(1)[0]!,updatedAt:50}]);
   expect(await store.accounts.read(proof,device)).toEqual({account:null,device:{collection:collection(1),revision:1,linked:false}});
   expect((await store.since(device,0,500)).docs[0]!.updatedAt).toBe(50);
   expect(await store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits)).toEqual({collection:collection(2),revision:1});
   const saved=await store.accounts.snapshots(proof,device);expect(saved.map(s=>s.collection)).toEqual(expect.arrayContaining([collection(1),collection(2)]));expect(saved).toHaveLength(2);
   expect((await store.accounts.read(proof,device)).device).toEqual({collection:collection(1),revision:1,linked:true});
   await expect(store.upsert(device,collection(3))).rejects.toMatchObject({code:'account-linked'});await expect(store.since(device,0,500)).rejects.toMatchObject({code:'account-linked'});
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
  it('817 poll applies the same authentication as read',async()=>{
   const {store,proof,device,other}=await make();const known={account:null,device:0,linked:false};
   await expect(store.accounts.poll({...proof,sessionHash:'wrong'},device,known)).rejects.toMatchObject({code:'unauthorized'});
   await expect(store.accounts.poll(proof,'missing-device',known)).rejects.toBeDefined();
   await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   await expect(store.accounts.poll(await other(),device,{account:1,device:0,linked:true})).rejects.toMatchObject({code:'account-linked'});
  });
  it('preserves all competing local tab collections before selection and rolls back if their backups exceed quota',async()=>{
   const {store,proof,device}=await make();
   await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   const selection={local:collection(3),localBackups:[collection(2),collection(3)],accountRevision:1,deviceRevision:0,choice:'local' as const};
   await expect(store.accounts.select(proof,device,selection,{...limits,maxSnapshots:2})).rejects.toThrow('quota');
   expect((await store.accounts.read(proof,device)).account?.collection).toEqual(collection(1));
   await store.accounts.select(proof,device,selection,limits);
   expect((await store.accounts.snapshots(proof,device)).map(s=>s.collection)).toEqual(expect.arrayContaining([collection(1),collection(2),collection(3)]));
  });
  it('supports device/account choices, empty collections and same-content dedup across devices',async()=>{
   const {store,proof,device}=await make();await store.upsert(device,collection(1));
   const first=await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:1,choice:'device'},limits);expect(first.collection).toEqual(collection(1));expect(await store.accounts.snapshots(proof,device)).toHaveLength(1);
   const second=await store.createDevice('device-two');
   await store.accounts.select(proof,second,{local:collection(2),accountRevision:1,deviceRevision:0,choice:'account'},limits);
   expect((await store.accounts.read(proof,second)).account).toEqual({collection:collection(1),revision:2});
   const archives=await store.accounts.snapshots(proof,second);expect(archives).toHaveLength(2);expect(archives.map(s=>s.collection)).toEqual(expect.arrayContaining([[],collection(1)]));expect(archives.map(s=>s.collection)).not.toContainEqual(collection(2));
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
  it('requires session and device membership, never accepts foreign account or bearer identity alone',async()=>{
   const {store,proof,device,other}=await make();
   await expect(store.accounts.write(proof,device,collection(1),0,limits)).rejects.toMatchObject({code:'device-unlinked'});
   await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   await expect(store.accounts.read({...proof,sessionHash:'wrong'},device)).rejects.toMatchObject({code:'unauthorized'});
   const foreign=await other();await expect(store.accounts.read(foreign,device)).rejects.toMatchObject({code:'account-linked'});
   await expect(store.accounts.restore(foreign,device,'unknown',1,[],limits)).rejects.toMatchObject({code:'account-linked'});
  });
  it('rolls back active, snapshot count and aggregate byte quota failures without linking or discarding guest data',async()=>{
   for(const restricted of [{...limits,maxBytes:1},{...limits,maxSnapshots:1},{...limits,maxSnapshotBytes:1}]){
    const {store,proof,device}=await make();await store.upsert(device,collection(1));
    await expect(store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},restricted)).rejects.toThrow('quota');
    expect((await store.accounts.read(proof,device)).account).toBeNull();expect((await store.since(device,0,500)).docs).toEqual(collection(1));
    await store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits);expect(await store.accounts.snapshots(proof,device)).toHaveLength(2);
   }
  });
  it('restores using the same CAS and preserves current server/local work before replacement',async()=>{
   const {store,proof,device}=await make();await store.upsert(device,collection(1));await store.accounts.select(proof,device,{local:collection(2),accountRevision:0,deviceRevision:1,choice:'local'},limits);
   const old=(await store.accounts.snapshots(proof,device)).find(s=>JSON.stringify(s.collection)===JSON.stringify(collection(1)))!;
   await store.accounts.write(proof,device,collection(3),1,limits);
   await expect(store.accounts.restore(proof,device,old.id,1,collection(4),limits)).rejects.toMatchObject({code:'conflict'});
   await expect(store.accounts.restore(proof,device,old.id,2,collection(4),{...limits,maxSnapshots:2})).rejects.toThrow('quota');
   expect((await store.accounts.read(proof,device)).account).toEqual({collection:collection(3),revision:2});expect(await store.accounts.snapshots(proof,device)).toHaveLength(2);
   expect(await store.accounts.restore(proof,device,old.id,2,collection(4),limits)).toEqual({collection:collection(1),revision:3});
   expect((await store.accounts.snapshots(proof,device)).map(s=>s.collection)).toEqual(expect.arrayContaining([collection(1),collection(2),collection(3),collection(4)]));
  });
  it('serializes simultaneous account writes so exactly one CAS wins',async()=>{
   const {store,proof,device}=await make();await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   const second=await store.createDevice('device-two');await store.accounts.select(proof,second,{local:collection(1),accountRevision:1,deviceRevision:0,choice:'account'},limits);
   const results=await Promise.allSettled([store.accounts.write(proof,device,collection(2),2,limits),store.accounts.write(proof,second,collection(3),2,limits)]);
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);expect((await store.accounts.read(proof,device)).account?.revision).toBe(3);
  });
  it('rolls back an oversized conditional push without changing revision or recovery snapshots',async()=>{
   const {store,proof,device}=await make();await store.accounts.select(proof,device,{local:collection(1),accountRevision:0,deviceRevision:0,choice:'local'},limits);
   const snapshots=await store.accounts.snapshots(proof,device);
   await expect(store.accounts.write(proof,device,collection(2),1,{...limits,maxBytes:1})).rejects.toThrow('quota');
   expect((await store.accounts.read(proof,device)).account).toEqual({collection:collection(1),revision:1});expect(await store.accounts.snapshots(proof,device)).toEqual(snapshots);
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
