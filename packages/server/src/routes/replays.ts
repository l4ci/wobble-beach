import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ROUTES, REPLAY_BODY_BYTES, SHARES_PER_HOUR, type ShareReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import { clientKey } from '../client-ip';
import type { AccountProof } from '../account-save-store';
import { AuthError, authenticate } from '../http/auth';
import type { Limits } from '../config';
import { createFixedWindow } from '../fixed-window';

/** Account replay ids are minted by the client (`newId`: base36); shared ids are server UUIDs. Anything else never reaches SQL (NUL bytes raise Postgres 22021). */
const ACCOUNT_ID=/^[A-Za-z0-9_-]{1,64}$/;
const SHARE_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isReplayBody=(body:unknown):boolean=>body!==null&&typeof body==='object'&&!Array.isArray(body);

export function replaysRoutes(app:FastifyInstance,deps:DepsOf<'hashSecret','accounts'|'replays'>,deviceOf:(req:FastifyRequest)=>Promise<string|null>,limits:Limits):void {
  const now=app.now;
  // Devices are free, so the per-device hourly count alone does not bound what one address can store.
  // Bytes per address over 24 hours; a refused upload is not charged.
  const shareBytes=createFixedWindow(now,24*60*60*1000,{messages:Infinity,bytes:limits.shareBytesPerDayPerIp},false);
  const prune=setInterval(()=>shareBytes.prune(),60*60*1000);prune.unref();
  app.addHook('onClose',async()=>{clearInterval(prune);});
  const store=deps.store.replays;
  const options={bodyLimit:REPLAY_BODY_BYTES,config:{rateLimit:false as const,surface:'replays' as const}};
  const run=async(req:FastifyRequest,reply:FastifyReply,action:(proof:AccountProof,device:string)=>Promise<unknown>):Promise<unknown>=>{
    reply.header('Cache-Control','no-store');
    const {proof,device}=await authenticate(app,req,deps,deviceOf);
    return action(proof,device);
  };
  app.get(ROUTES.accountReplays.path,options,(req,reply)=>run(req,reply,async(proof,device)=>({replays:await store.listAccount(proof,device)})));
  app.get<{Params:{id:string}}>(ROUTES.accountReplayRead.path,options,(req,reply)=>run(req,reply,async(proof,device)=>{if(!ACCOUNT_ID.test(req.params.id))return reply.code(400).send({error:'invalid-id'});const row=await store.readAccount(proof,device,req.params.id);return row?reply.send(row.body):reply.code(404).send({error:'not-found'});}));
  app.put<{Params:{id:string}}>(ROUTES.accountReplayPut.path,options,(req,reply)=>run(req,reply,async(proof,device)=>{if(!ACCOUNT_ID.test(req.params.id))return reply.code(400).send({error:'invalid-id'});if(!isReplayBody(req.body))return reply.code(400).send({error:'invalid-body'});await store.putAccount(proof,device,req.params.id,req.body);return reply.code(204).send();}));
  app.delete<{Params:{id:string}}>(ROUTES.accountReplayDelete.path,options,(req,reply)=>run(req,reply,async(proof,device)=>{if(!ACCOUNT_ID.test(req.params.id))return reply.code(400).send({error:'invalid-id'});await store.deleteAccount(proof,device,req.params.id);return reply.code(204).send();}));
  app.post(ROUTES.replayShare.path,{
    bodyLimit:REPLAY_BODY_BYTES,
    config:{rateLimit:{max:SHARES_PER_HOUR,timeWindow:'1 hour',keyGenerator:async req=>{const device=await deviceOf(req);return device?`device:${device}`:`ip:${clientKey(req.ip)}`;}}},
  },async(req,reply)=>{
    reply.header('Cache-Control','no-store');if(!await deviceOf(req))throw new AuthError(401,'unauthorized');
    if(!isReplayBody(req.body))return reply.code(400).send({error:'invalid-body'});
    if(!shareBytes.take(clientKey(req.ip),Buffer.byteLength(JSON.stringify(req.body))))return reply.code(429).send({error:'share-quota'});
    return {shareId:await store.share(req.body,now(),limits.maxSharedBytes)} satisfies ShareReply;
  });
  app.get<{Params:{shareId:string}}>(ROUTES.replayShared.path,async(req,reply)=>{
    reply.header('Cache-Control','no-store');if(!SHARE_ID.test(req.params.shareId))return reply.code(404).send({error:'not-found'});const row=await store.readShare(req.params.shareId,now());
    return row?reply.send(row.body):reply.code(404).send({error:'not-found'});
  });
}
