import { SAVE_ROUTE_PREFIX, normalizeCurrentCollection, type AccountCollection, type AccountSelection } from '@wobble/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import { AccountSaveError, ACCOUNT_BODY_BYTES, DEFAULT_ACCOUNT_SAVE_LIMITS, type AccountProof } from '../account-save-store';
import { QuotaError } from '../store';
import { cookieSecret } from './accounts';
const revision=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0;
export function accountSavesRoutes(app:FastifyInstance,deps:AppDeps,deviceOf:(req:FastifyRequest)=>Promise<string|null>):void {
 const limits=deps.accountLimits??DEFAULT_ACCOUNT_SAVE_LIMITS;
 if(deps.auth?.store.isSessionLive)deps.store.accounts.bindSessionCheck?.(deps.auth.store.isSessionLive.bind(deps.auth.store));
 const options={bodyLimit:ACCOUNT_BODY_BYTES,config:{rateLimit:false}};
 async function run(req:FastifyRequest,reply:FastifyReply,action:(proof:AccountProof,device:string)=>Promise<unknown>):Promise<unknown> {
  const device=await deviceOf(req);
  const session=await app.accountGuard.requireSession(req,reply);if(!session)return;
  if(!device)return reply.code(401).send({error:'unauthorized'});
  const proof:AccountProof={accountId:session.accountId,sessionHash:deps.hashSecret(cookieSecret(req)!),now:deps.auth?.now??Date.now};
  try{return await action(proof,device);}catch(error){
   if(error instanceof QuotaError)return reply.code(507).send({error:'quota'});
   if(error instanceof AccountSaveError){if(error.code==='unauthorized'){const bearer=/^Bearer (.+)$/.exec(req.headers.authorization??'');if(bearer)await deps.store.deviceBySecretHash(deps.hashSecret(bearer[1]));}const status=error.code==='unauthorized'?401:error.code==='not-found'?404:error.code==='invalid-choice'?400:409;return reply.code(status).send({error:error.code});}
   throw error;
  }
 }
 function collection(input:unknown):AccountCollection|null {
  if(Array.isArray(input)&&input.length>limits.maxDocs)throw new QuotaError('too many collection docs');
  return normalizeCurrentCollection(input);
 }
 app.get(`${SAVE_ROUTE_PREFIX}/account/saves`,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,reply,(proof,device)=>deps.store.accounts.read(proof,device));});
 app.post(`${SAVE_ROUTE_PREFIX}/account/saves/select`,options,async(req,reply)=>run(req,reply,async(proof,device)=>{
  const body=req.body as Partial<AccountSelection>|null;const local=collection(body?.local);
  if(!local||!revision(body?.accountRevision)||!revision(body?.deviceRevision)||!['local','device','account'].includes(body?.choice??''))return reply.code(400).send({error:'collection'});
  if(body.localBackups!==undefined&&(!Array.isArray(body.localBackups)||body.localBackups.length>limits.maxSnapshots))return reply.code(400).send({error:'collection'});
  const backups=(body.localBackups??[]).map(collection);
  if(backups.some(docs=>docs===null))return reply.code(400).send({error:'collection'});
  return deps.store.accounts.select(proof,device,{local,localBackups:backups as AccountCollection[],accountRevision:body.accountRevision,deviceRevision:body.deviceRevision,choice:body.choice!},limits);
 }));
 app.put(`${SAVE_ROUTE_PREFIX}/account/saves`,options,async(req,reply)=>run(req,reply,async(proof,device)=>{
  const body=req.body as {collection?:unknown;revision?:unknown}|null;const docs=collection(body?.collection);
  if(!docs||!revision(body?.revision))return reply.code(400).send({error:'collection'});
  return deps.store.accounts.write(proof,device,docs,body.revision,limits);
 }));
 app.get(`${SAVE_ROUTE_PREFIX}/account/saves/snapshots`,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,reply,async(proof,device)=>({snapshots:await deps.store.accounts.snapshots(proof,device)}));});
 app.post(`${SAVE_ROUTE_PREFIX}/account/saves/restore`,options,async(req,reply)=>run(req,reply,async(proof,device)=>{
  const body=req.body as {snapshotId?:unknown;revision?:unknown;local?:unknown}|null;const local=collection(body?.local);
  if(!local||!revision(body?.revision)||typeof body?.snapshotId!=='string'||body.snapshotId.length>128)return reply.code(400).send({error:'collection'});
  return deps.store.accounts.restore(proof,device,body.snapshotId,body.revision,local,limits);
 }));
}
