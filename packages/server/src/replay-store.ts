import type { MemoryAccountGuard } from './memory-account-guard';
import { randomUUID } from 'node:crypto';
import { ACCOUNT_REPLAY_MAX, REPLAY_BODY_BYTES, SHARE_TTL_MS, type ReplaySummary } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { describeError } from './error-log';
import { QuotaError } from './store';

/** Bodies arrive without a NUL or an unpaired surrogate, which `jsonb` refuses: `withholdUnstorableBodies` (http/storable-body) holds that for every request (#2781). */
export interface ReplayStore {
  listAccount(proof:AccountProof, device:string):Promise<ReplaySummary[]>;
  readAccount(proof:AccountProof, device:string, id:string):Promise<{body:unknown}|null>;
  putAccount(proof:AccountProof, device:string, id:string, body:unknown):Promise<void>;
  deleteAccount(proof:AccountProof, device:string, id:string):Promise<void>;
  /** Called inside the account-deletion transaction/fence. */
  deleteAllForAccount(accountId:string):Promise<void>;
  /** `maxTotalBytes`: refuse (QuotaError 'quota') when the stored share bodies plus this one would exceed it. */
  share(body:unknown, now:number, maxTotalBytes?:number):Promise<string>;
  readShare(id:string, now:number):Promise<{body:unknown}|null>;
  purgeExpired(now:number):Promise<void>;
}
/** Throws above the size limit; returns the body's size in bytes. */
export function checkReplaySize(body:unknown):number {
  const bytes=Buffer.byteLength(JSON.stringify(body));
  if(bytes>REPLAY_BODY_BYTES)throw new QuotaError('replay too large','replay-too-large');
  return bytes;
}
/** Project only list metadata, without validating or rewriting the stored document. */
export function replaySummary(body:unknown):Record<string,unknown> {
  if(body===null||typeof body!=='object')return {};
  const doc=body as Record<string,unknown>;const summary:Record<string,unknown>={};
  const rules=doc.rules;
  if(rules!==null&&typeof rules==='object'&&'mode' in rules)summary.mode=rules.mode;
  for(const key of ['names','score','sets','length','tournament'])if(key in doc)summary[key]=doc[key];
  return summary;
}
export function memoryReplayStore(guard: MemoryAccountGuard):ReplayStore {
  const accounts=new Map<string,ReplaySummary[]>();
  const bodies=new Map<string,Map<string,unknown>>();
  const shares=new Map<string,{body:unknown;expiresAt:number;bytes:number}>();
  const clone=<T>(v:T):T=>structuredClone(v);
  return {
    async listAccount(proof,device){
      return guard(proof, device, () => {
        return clone(accounts.get(proof.accountId)??[]);
      });
    },
    async readAccount(proof,device,id){
      return guard(proof, device, () => {
        const docs=bodies.get(proof.accountId);return docs?.has(id)?{body:clone(docs.get(id))}:null;
      });
    },
    async putAccount(proof,device,id,body){
      return guard(proof, device, () => {
        checkReplaySize(body);
        const rows=accounts.get(proof.accountId)??[];const prior=rows.find(r=>r.id===id);
        const next=[...rows.filter(r=>r.id!==id),{id,createdAt:prior?.createdAt??proof.now(),summary:replaySummary(body)}]
          .sort((a,b)=>b.createdAt-a.createdAt||(a.id<b.id?1:a.id>b.id?-1:0)).slice(0,ACCOUNT_REPLAY_MAX);
        const docs=bodies.get(proof.accountId)??new Map<string,unknown>();docs.set(id,clone(body));
        for(const key of docs.keys())if(!next.some(r=>r.id===key))docs.delete(key);
        bodies.set(proof.accountId,docs);accounts.set(proof.accountId,clone(next));
      });
    },
    async deleteAccount(proof,device,id){
      return guard(proof, device, () => {
        accounts.set(proof.accountId,(accounts.get(proof.accountId)??[]).filter(r=>r.id!==id));bodies.get(proof.accountId)?.delete(id);
      });
    },
    async deleteAllForAccount(id){accounts.delete(id);bodies.delete(id);},
    async share(body,now,maxTotalBytes){
      const bytes=checkReplaySize(body);
      if(maxTotalBytes!==undefined&&[...shares.values()].reduce((n,row)=>n+row.bytes,0)+bytes>maxTotalBytes)throw new QuotaError('share storage full');
      const id=randomUUID();shares.set(id,{body:clone(body),expiresAt:now+SHARE_TTL_MS,bytes});return id;
    },
    async readShare(id,now){const row=shares.get(id);if(!row)return null;if(row.expiresAt<=now){shares.delete(id);return null;}return {body:clone(row.body)};},
    async purgeExpired(now){for(const [id,row]of shares)if(row.expiresAt<=now)shares.delete(id);},
  };
}
export const REPLAY_PURGE_INTERVAL_MS=60*60*1000;
export function startReplayPurge(store:ReplayStore, now:()=>number=Date.now, onError:(error:unknown)=>void=console.error):()=>void {
  const timer=setInterval(()=>{void store.purgeExpired(now()).catch(onError);},REPLAY_PURGE_INTERVAL_MS);
  timer.unref();return ()=>clearInterval(timer);
}
/** The purge at start-up. A failure is logged and never stops the API: signaling does not need it and the hourly purge retries. */
export async function purgeOnStart(store:ReplayStore, now:()=>number=Date.now, onError:(error:unknown)=>void=e=>console.error(`replay purge at start failed ${describeError(e)}`)):Promise<void> {
  try{await store.purgeExpired(now());}catch(error){onError(error);}
}
