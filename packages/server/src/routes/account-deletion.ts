import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import type { AccountProof } from '../account-save-store';
import { AccountSaveError } from '../account-save-store';
import { DeletionPendingError, fileDeletionJournal, type DeletionHooks } from '../deletion-store';
import { cookieSecret } from './accounts';
export interface AccountDeletionDeps extends DeletionHooks { journalPath:string; onUncertain?:()=>void }
export function accountDeletionRoutes(app:FastifyInstance,deps:AppDeps,failClosed:()=>void):void {
 if(deps.auth?.store.memoryDeletion)deps.store.deletions.bindAuth?.(deps.auth.store.memoryDeletion);
 const proofOf=async(req:FastifyRequest,reply:FastifyReply):Promise<AccountProof|null>=>{
  const session=await app.accountGuard.requireSession(req,reply);if(!session)return null;
  return {accountId:session.accountId,sessionHash:deps.hashSecret(cookieSecret(req)!),now:deps.auth?.now??Date.now};
 };
 app.post('/account/delete-link',{config:{rateLimit:false}},async(req,reply)=>{
  reply.header('Cache-Control','no-store');const proof=await proofOf(req,reply);if(!proof)return;
  if(!deps.deletion||!deps.auth?.mailer)return reply.code(503).send({error:'account-unavailable'});
  const token=deps.newSecret();const policy=deps.auth.policy;
  const email=await deps.auth.store.issueDeletion(deps.hashSecret(token),proof,proof.now()+policy.loginTtlMs);
  if(!email)return reply.code(401).send({error:'unauthorized'});
  if(!app.accountGuard.allowMail(req,reply,email))return;
  try{await deps.auth.mailer.sendLogin(email,`${policy.origin}/#account-delete-token=${encodeURIComponent(token)}`,'delete');}
  catch{return reply.code(503).send({error:'account-unavailable'});}
  return reply.code(202).send({status:'sent'});
 });
 app.post('/account/delete',{config:{rateLimit:false}},async(req,reply)=>{
  reply.header('Cache-Control','no-store');const proof=await proofOf(req,reply);if(!proof)return;
  const body=req.body as {token?:unknown;confirm?:unknown}|null;
  if(body?.confirm!==true||typeof body.token!=='string'||body.token.length<1||body.token.length>256)return reply.code(400).send({error:'confirmation-required'});
  if(!app.accountGuard.allowToken(req,reply,body.token))return;
  if(!deps.deletion)return reply.code(503).send({error:'account-unavailable'});
  try{await deps.store.deletions.delete(proof,deps.hashSecret(body.token),fileDeletionJournal(deps.deletion.journalPath),deps.deletion);}
  catch(error){
   if(error instanceof DeletionPendingError){failClosed();deps.deletion.onUncertain?.();return reply.code(503).send({error:'cloud-unavailable'});}
   if(error instanceof AccountSaveError&&error.code==='unauthorized'){const bearer=/^Bearer (.+)$/.exec(req.headers.authorization??'');if(bearer)await deps.store.deviceBySecretHash(deps.hashSecret(bearer[1]));}
   if(error instanceof AccountSaveError)return reply.code(error.code==='unauthorized'?401:400).send({error:error.code==='unauthorized'?'unauthorized':'invalid-delete-link'});
   throw error;
  }
  return reply.header('Set-Cookie','wobble_session=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0').code(204).send();
 });
}
