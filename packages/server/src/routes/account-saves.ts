import { ROUTES, normalizeCurrentCollection, parseKnown, type AccountCollection, type AccountSelection } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import { ACCOUNT_BODY_BYTES, DEFAULT_ACCOUNT_SAVE_LIMITS, type AccountProof } from '../account-save-store';
import { authenticate } from '../http/auth';
import { QuotaError } from '../store';
const revision=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0;
export function accountSavesRoutes(app:FastifyInstance,deps:AppDeps,deviceOf:(req:FastifyRequest)=>Promise<string|null>):void {
 const limits=deps.accountLimits??DEFAULT_ACCOUNT_SAVE_LIMITS;
 if(deps.auth?.store.isSessionLive)deps.store.accounts.bindSessionCheck?.(deps.auth.store.isSessionLive.bind(deps.auth.store));
 const options={bodyLimit:ACCOUNT_BODY_BYTES,config:{rateLimit:false,surface:'saves' as const}};
 const run=async(req:FastifyRequest,action:(proof:AccountProof,device:string)=>Promise<unknown>):Promise<unknown>=>{
  const {proof,device}=await authenticate(app,req,deps,deviceOf);
  return action(proof,device);
 };
 function collection(input:unknown):AccountCollection|null {
  if(Array.isArray(input)&&input.length>limits.maxDocs)throw new QuotaError('too many collection docs');
  return normalizeCurrentCollection(input);
 }
 app.get(ROUTES.accountSavesRead.path,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,(proof,device)=>deps.store.accounts.read(proof,device));});
 app.get(ROUTES.accountSavesPoll.path,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,async(proof,device)=>{
  const known=parseKnown(req.query);if(!known)return reply.code(400).send({error:'collection'});
  return deps.store.accounts.poll(proof,device,known);
 });});
 app.post(ROUTES.accountSavesSelect.path,options,async(req,reply)=>run(req,async(proof,device)=>{
  const body=req.body as Partial<AccountSelection>|null;const local=collection(body?.local);
  if(!local||!revision(body?.accountRevision)||!revision(body?.deviceRevision)||!['local','device','account'].includes(body?.choice??''))return reply.code(400).send({error:'collection'});
  if(body.localBackups!==undefined&&(!Array.isArray(body.localBackups)||body.localBackups.length>limits.maxSnapshots))return reply.code(400).send({error:'collection'});
  const backups=(body.localBackups??[]).map(collection);
  if(backups.some(docs=>docs===null))return reply.code(400).send({error:'collection'});
  return deps.store.accounts.select(proof,device,{local,localBackups:backups as AccountCollection[],accountRevision:body.accountRevision,deviceRevision:body.deviceRevision,choice:body.choice!},limits);
 }));
 app.put(ROUTES.accountSavesWrite.path,options,async(req,reply)=>run(req,async(proof,device)=>{
  const body=req.body as {collection?:unknown;revision?:unknown}|null;const docs=collection(body?.collection);
  if(!docs||!revision(body?.revision))return reply.code(400).send({error:'collection'});
  return deps.store.accounts.write(proof,device,docs,body.revision,limits);
 }));
 app.get(ROUTES.accountSavesSnapshots.path,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,async(proof,device)=>({snapshots:await deps.store.accounts.snapshots(proof,device)}));});
 app.post(ROUTES.accountSavesRestore.path,options,async(req,reply)=>run(req,async(proof,device)=>{
  const body=req.body as {snapshotId?:unknown;revision?:unknown;local?:unknown}|null;const local=collection(body?.local);
  if(!local||!revision(body?.revision)||typeof body?.snapshotId!=='string'||body.snapshotId.length>128)return reply.code(400).send({error:'collection'});
  return deps.store.accounts.restore(proof,device,body.snapshotId,body.revision,local,limits);
 }));
}
