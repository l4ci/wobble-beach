import { ROUTES } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DepsOf } from '../app';
import type { AccountProof } from '../account-save-store';
import { DeletionPendingError, fileDeletionJournal, type DeletionHooks } from '../deletion-store';
import { CloudUnavailableError } from '../store';
import { cookieSecret } from '../http/auth';
import { describeError } from '../error-log';
import { requestedMailLang } from '../mailer';
export interface AccountDeletionDeps extends DeletionHooks { journalPath:string; onUncertain?:()=>void }
export function accountDeletionRoutes(app:FastifyInstance,deps:DepsOf<'auth'|'deletion'|'hashSecret'|'newSecret','deletions'>,failClosed:()=>void,deleted:(accountId:string)=>void=()=>{}):void {
 const proofOf=async(req:FastifyRequest):Promise<AccountProof>=>{
  const session=await app.accountGuard.requireSession(req);
  return {accountId:session.accountId,sessionHash:deps.hashSecret(cookieSecret(req)!),now:app.now};
 };
 app.post(ROUTES.accountDeleteLink.path,{config:{rateLimit:false,surface:'deletion' as const}},async(req,reply)=>{
  reply.header('Cache-Control','no-store');const proof=await proofOf(req);
  // A missing body stays valid (legacy clients send none); an unlisted key is refused before any mail (#2475).
  const body=req.body??{};
  if(!ROUTES.accountDeleteLink.req(body))return reply.code(400).send({error:'invalid-request'});
  if(!deps.deletion||!deps.auth?.mailer)return reply.code(503).send({error:'account-unavailable'});
  // proofOf already authenticated this request; the guard returns that cached session.
  const session=await app.accountGuard.requireSession(req);
  app.accountGuard.allowMail(req,session.email);
  const token=deps.newSecret();const policy=deps.auth.policy;
  const email=await deps.auth.store.issueDeletion(deps.hashSecret(token),proof,proof.now()+policy.loginTtlMs);
  if(!email)return reply.code(401).send({error:'unauthorized'});
  // The language the game showed when the player asked; legacy clients send none and get the fallback language.
  const lang=requestedMailLang(body.lang);
  try{await deps.auth.mailer.sendLogin(email,`${policy.origin}/#account-delete-token=${encodeURIComponent(token)}`,'delete',undefined,lang);}
  catch{return reply.code(503).send({error:'account-unavailable'});}
  return reply.code(202).send({status:'sent'});
 });
 app.post(ROUTES.accountDelete.path,{config:{rateLimit:false,surface:'deletion' as const}},async(req,reply)=>{
  reply.header('Cache-Control','no-store');const proof=await proofOf(req);
  const body=req.body;
  if(!ROUTES.accountDelete.req(body)||body.confirm!==true||typeof body.token!=='string'||body.token.length<1||body.token.length>256)return reply.code(400).send({error:'confirmation-required'});
  app.accountGuard.allowToken(req,body.token);
  if(!deps.deletion)return reply.code(503).send({error:'account-unavailable'});
  try{await deps.store.deletions.delete(proof,deps.hashSecret(body.token),fileDeletionJournal(deps.deletion.journalPath),deps.deletion);}
  catch(error){
   if(error instanceof DeletionPendingError){console.error(`account deletion failed after its fence commit; cloud and accounts stay locked until restart: ${describeError(error.cause)}`);failClosed();deps.deletion.onUncertain?.();throw new CloudUnavailableError();}
   throw error;
  }
  deleted(proof.accountId);
  return reply.header('Set-Cookie','wobble_session=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0').code(204).send();
 });
}
