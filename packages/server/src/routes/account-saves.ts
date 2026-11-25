import { ROUTES, normalizeCurrentCollection, parseKnown, previousSavePath, type AccountCollection, type AccountSelection } from '@wobble/shared';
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
 // Each route under the current and the previous prefix; app.ts answers the previous one 426 while the economy is live.
 const both=(path:string):string[]=>[path,previousSavePath(path)];
 for(const path of both(ROUTES.accountSavesRead.path))app.get(path,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,(proof,device)=>deps.store.accounts.read(proof,device));});
 for(const path of both(ROUTES.accountSavesPoll.path))app.get(path,options,async(req,reply)=>{reply.header('Cache-Control','no-store');return run(req,async(proof,device)=>{
  const known=parseKnown(req.query);if(!known)return reply.code(400).send({error:'collection'});
  return deps.store.accounts.poll(proof,device,known);
 });});
 for(const path of both(ROUTES.accountSavesSelect.path))app.post(path,options,async(req,reply)=>run(req,async(proof,device)=>{
  const body=req.body as Partial<AccountSelection>|null;const local=collection(body?.local);
  if(!local||!revision(body?.accountRevision)||!revision(body?.deviceRevision)||(body?.choice!=='local'&&body?.choice!=='account'))return reply.code(400).send({error:'collection'});
  return deps.store.accounts.select(proof,device,{local,accountRevision:body.accountRevision,deviceRevision:body.deviceRevision,choice:body.choice},limits);
 }));
 for(const path of both(ROUTES.accountSavesWrite.path))app.put(path,options,async(req,reply)=>run(req,async(proof,device)=>{
  const body=req.body as {collection?:unknown;revision?:unknown}|null;const docs=collection(body?.collection);
  if(!docs||!revision(body?.revision))return reply.code(400).send({error:'collection'});
  return deps.store.accounts.write(proof,device,docs,body.revision,limits);
 }));
}
