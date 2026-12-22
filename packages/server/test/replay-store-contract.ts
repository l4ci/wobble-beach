import { expect, it } from 'vitest';
import { contractSuite } from './contract-guard';
import { harnessHttp, UNSTORABLE, type accountHarness } from './account-saves-contract';
const doc={rules:{mode:'bot'},names:['A','B'],score:[2,0],sets:[2,0],length:600,extra:{opaque:true}};
export function replayStoreContract(name:string,make:()=>Promise<Awaited<ReturnType<typeof accountHarness>>>):void {
 contractSuite(`378 ${name} replay store contract`,()=>{
  it('caps concurrent inserts at 20, keeps the newest and preserves timestamps on retry',async()=>{
   const f=await make();const r=f.store.replays;
   await r.putAccount(f.proof,f.device,'old',doc);f.advance(1);
   await Promise.all(Array.from({length:20},(_,i)=>r.putAccount(f.proof,f.device,`r${i.toString().padStart(2,'0')}`,doc)));
   const rows=await r.listAccount(f.proof,f.device);expect(rows).toHaveLength(20);expect(rows.some(row=>row.id==='old')).toBe(false);
   expect(rows[0]).toEqual({id:'r19',createdAt:101,summary:{mode:'bot',names:doc.names,score:doc.score,sets:doc.sets,length:600}});
   rows[0]!.summary.names='changed outside';expect((await r.listAccount(f.proof,f.device))[0]!.summary.names).toEqual(doc.names);
   f.advance(1);await r.putAccount(f.proof,f.device,'r00',{names:['new','names']});expect((await r.listAccount(f.proof,f.device)).at(-1)).toEqual({id:'r00',createdAt:101,summary:{names:['new','names']}});
  });
  it('isolates identical ids per account and deletes just the requested account',async()=>{
   const f=await make();const foreign=await f.other();const second=await f.store.createDevice('second');const r=f.store.replays;
   await r.putAccount(f.proof,f.device,'same',doc);await r.putAccount(foreign,second,'same',{names:['X','Y']});
   expect(await r.readAccount(f.proof,f.device,'same')).toEqual({body:doc});
   expect(await r.readAccount(foreign,second,'same')).toEqual({body:{names:['X','Y']}});
   expect(await r.readAccount(f.proof,f.device,'missing')).toBeNull();
   await r.deleteAccount(f.proof,f.device,'missing');await r.deleteAccount(foreign,second,'same');expect(await r.listAccount(f.proof,f.device)).toHaveLength(1);expect(await r.listAccount(foreign,second)).toEqual([]);
   await r.deleteAllForAccount(f.proof.accountId);expect(await r.listAccount(f.proof,f.device)).toEqual([]);
  });
  it('checks session revocation, expiry and device account ownership',async()=>{
   const f=await make();const r=f.store.replays;
   await expect(r.listAccount({...f.proof,sessionHash:'invalid'},f.device)).rejects.toMatchObject({code:'unauthorized'});
   await f.store.accounts.select(f.proof,f.device,{local:[],accountRevision:0,deviceRevision:0,choice:'local'},{maxDocs:100,maxBytes:100000});
   await expect(r.putAccount(await f.other(),f.device,'foreign',doc)).rejects.toMatchObject({code:'account-linked'});
   await f.auth.revoke(f.proof.sessionHash);await expect(r.readAccount(f.proof,f.device,'same')).rejects.toMatchObject({code:'unauthorized'});await expect(r.deleteAccount(f.proof,f.device,'any')).rejects.toMatchObject({code:'unauthorized'});
   const expired=await make();expired.advance(200000);await expect(expired.store.replays.listAccount(expired.proof,expired.device)).rejects.toMatchObject({code:'unauthorized'});
  });
  it('refuses oversized documents without evicting an account entry or creating a share',async()=>{
   const f=await make();const r=f.store.replays;await r.putAccount(f.proof,f.device,'keep',doc);
   const big={text:'x'.repeat(524288)};
   await expect(r.putAccount(f.proof,f.device,'big',big)).rejects.toThrow('replay too large');await expect(r.share(big,100)).rejects.toThrow('replay too large');expect((await r.listAccount(f.proof,f.device)).map(row=>row.id)).toEqual(['keep']);
  });
  it('stores arbitrary JSON, copies share bodies and physically removes an expired read',async()=>{
   const f=await make();const r=f.store.replays;const body={anything:['ü',null,1]};const id=await r.share(body,100);body.anything[0]='changed';
   expect(await r.readShare(id,100+30*86400000-1)).toEqual({body:{anything:['ü',null,1]}});
   expect(await r.readShare(id,100+30*86400000)).toBeNull();expect(await r.readShare(id,100)).toBeNull();
   const scalar=await r.share(null,100);expect(await r.readShare(scalar,100)).toEqual({body:null});
  });
  it.each(UNSTORABLE)('2781 refuses a body with %s, in a value or a key, and stores nothing',async(_label,text)=>{
   const f=await make();const {app,headers}=await harnessHttp(f);
   try {
    for(const [method,url] of [['PUT','/account/replays/id'],['POST','/replays/share']] as const)for(const body of [{names:[text,'B']},{extra:[{[text]:1}]}]){
     const res=await app.inject({method,url,headers,payload:JSON.stringify(body)});
     expect([res.statusCode,res.json()],`${method} ${JSON.stringify(body)}`).toEqual([400,{error:'invalid-body'}]);
    }
    expect(await f.store.replays.listAccount(f.proof,f.device)).toEqual([]);
   } finally {await app.close();}
  });
  it('2781 stores whole emoji, other control characters and escape-like text unchanged',async()=>{
   const f=await make();const {app,headers}=await harnessHttp(f);
   const body={names:['a😀','👨‍👩‍👧'],'k😀':'\u0001\n\ufffd',literal:'\\u0000 \\ud83d'};
   try {
    expect((await app.inject({method:'PUT',url:'/account/replays/id',headers,payload:JSON.stringify(body)})).statusCode).toBe(204);
    expect((await app.inject({url:'/account/replays/id',headers})).json()).toEqual(body);
   } finally {await app.close();}
  });
  it('caps the stored share bytes: a share over the ceiling is refused and frees up after the purge',async()=>{
   const f=await make();const r=f.store.replays;const size=Buffer.byteLength(JSON.stringify(doc));
   await r.share(doc,100,2*size);const second=await r.share(doc,100,2*size);
   await expect(r.share(doc,100,2*size)).rejects.toMatchObject({code:'quota'});
   expect(await r.readShare(second,100)).toEqual({body:doc});
   await r.share(doc,100);// no ceiling given: no check
   await r.purgeExpired(100+30*86400000);await expect(r.share(doc,100+30*86400000,2*size)).resolves.toBeTruthy();
  });
  it('purges only expired shares, including the exact expiry boundary; account cleanup leaves shares alive',async()=>{
   const f=await make();const r=f.store.replays;const first=await r.share(doc,100);const later=await r.share(doc,101);
   await r.purgeExpired(100+30*86400000);expect(await r.readShare(first,100)).toBeNull();expect(await r.readShare(later,100)).toEqual({body:doc});
   await r.deleteAllForAccount(f.proof.accountId);expect(await r.readShare(later,100)).toEqual({body:doc});
  });
 });
}
