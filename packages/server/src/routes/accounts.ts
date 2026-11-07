import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import { loadAuthPolicy, type AuthPolicy } from '../auth-config';
import type { AuthSession, AuthStore } from '../auth-store';
import type { Mailer } from '../mailer';
export interface AuthDeps { store: AuthStore; policy: AuthPolicy; mailer?: Mailer; now?: () => number }
export interface AccountGuard {
  requireSession(req: FastifyRequest, reply: FastifyReply): Promise<AuthSession | null>;
  allowMail(req:FastifyRequest,reply:FastifyReply,email:string):boolean;
  allowToken(req:FastifyRequest,reply:FastifyReply,token:string):boolean;
}
declare module 'fastify' { interface FastifyInstance { accountGuard: AccountGuard } }
const COOKIE = 'wobble_session';
export const cookieSecret = (req: FastifyRequest): string | undefined => req.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
/** One bounded expiring registry shared across all account routes. Keys never contain raw addresses or IPs. */
export class AuthBudgets {
  private readonly buckets = new Map<string, { until: number; count: number }>();
  constructor(private readonly capacity: number) {}
  take(keys: [string, number][], now: number): boolean {
    for (const [key,b] of this.buckets) if (b.until <= now) this.buckets.delete(key);
    const missing = keys.filter(([k]) => !this.buckets.has(k)).length;
    if (this.buckets.size + missing > this.capacity) return false;
    let allowed = true;
    for (const [key,max] of keys) {
      const b = this.buckets.get(key) ?? { until: now+60000, count: 0 };
      b.count++; this.buckets.set(key,b); if (b.count>max) allowed=false;
    }
    return allowed;
  }
  get size(): number { return this.buckets.size; }
}
/** A bare ASCII addr-spec; no display-name parser or header syntax reaches the mail transport. */
function normalizedEmail(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 254 || /[\s\u0000-\u001f\u007f]/.test(value) || !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9.-]+$/.test(value)) return null;
  const [local, domain] = value.split('@');
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some(label => label.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label))) return null;
  return value.toLowerCase();
}
export function accountsRoutes(app: FastifyInstance, deps: AppDeps): void {
  const auth = deps.auth; const policy = auth?.policy ?? loadAuthPolicy({}); const now = auth?.now ?? Date.now;
  const budgets = new AuthBudgets(policy.bucketCapacity);
  const hash = deps.hashSecret;
  const cookie = (secret: string, maxAge = Math.floor(policy.absoluteMs/1000)) => `${COOKIE}=${secret}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
  const origin = (req: FastifyRequest, reply: FastifyReply): boolean => {
    if (req.headers.origin !== policy.origin) { reply.code(403).send({ error:'origin' }); return false; } return true;
  };
  const limited = (req: FastifyRequest, reply: FastifyReply, keys: [string, number][]): boolean => {
    if (!budgets.take(keys,now())) { reply.header('Retry-After','60').code(429).send({ error:'rate-limit' }); return true; } return false;
  };
  const sessionKeys = (req: FastifyRequest, secret: string): [string,number][] => [
    ['session-ip:'+hash(req.ip),policy.sessionPerIp],['session:'+hash(secret),policy.sessionPerSession]];
  const checkRevokedBearer=async(req:FastifyRequest):Promise<void>=>{const bearer=/^Bearer (.+)$/.exec(req.headers.authorization??'');if(bearer)await deps.store.deviceBySecretHash(hash(bearer[1]));};
  const authenticated = new WeakMap<FastifyRequest, AuthSession>();
  const guard: AccountGuard = {
    allowMail(req,reply,email){return !limited(req,reply,[['mail-ip:'+hash(req.ip),policy.requestsPerIp],['mail-address:'+hash(email),policy.requestsPerAddress]]);},
    allowToken(req,reply,token){return !limited(req,reply,[['confirm-ip:'+hash(req.ip),policy.confirmPerIp],['confirm-token:'+hash(token),policy.confirmPerToken]]);},
    async requireSession(req,reply) {
    const cached=authenticated.get(req); if (cached) return cached;
    const secret=cookieSecret(req);
    const keys: [string, number][] = secret ? sessionKeys(req,secret) : [['session-ip:'+hash(req.ip),policy.sessionPerIp]];
    if (limited(req,reply,keys)) return null;
    if (!auth || !secret) { await checkRevokedBearer(req); reply.code(401).send({error:'unauthorized'}); return null; }
    const mutation=!['GET','HEAD','OPTIONS'].includes(req.method);
    if (mutation && !origin(req,reply)) return null;
    const session=await auth.store.session(hash(secret),now(),policy.idleMs,now);
    if (!session) { await checkRevokedBearer(req); reply.code(401).send({error:'unauthorized'}); return null; }
    const csrf=req.headers['x-csrf-token'];
    if (mutation && (typeof csrf!=='string' || hash(csrf)!==session.csrfHash)) { reply.code(403).send({error:'csrf'}); return null; }
    authenticated.set(req,session); return session;
  }};
  app.decorate('accountGuard',guard);
  // T2/T3 routes use app.accountGuard.requireSession; successful preHandler checks are cached per request.
  app.addHook('preHandler',async(req,reply)=>{
    if (!auth || ['GET','HEAD','OPTIONS'].includes(req.method) || req.url.startsWith('/account/confirm') || req.url.startsWith('/account/login')) return;
    if (cookieSecret(req)) await guard.requireSession(req,reply);
  });
  app.post('/account/login', { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); if (!origin(req,reply)) return;
    const body = req.body as {email?: unknown} | null;
    const email=normalizedEmail(body?.email);
    if (!email) return reply.code(400).send({error:'email'});
    if (!guard.allowMail(req,reply,email)) return;
    if (!auth?.mailer) return reply.code(503).send({error:'account-unavailable'});
    const token=deps.newSecret(); const account=await auth.store.accountByEmail(email);
    await auth.store.issue({hash:hash(token),email,accountId:account?.accountId??null,expiresAt:now()+policy.loginTtlMs},now());
    try { await auth.mailer.sendLogin(email,`${policy.origin}/#account-token=${encodeURIComponent(token)}`); }
    catch { return reply.code(503).send({error:'account-unavailable'}); }
    return reply.code(202).send({status:'sent'});
  });
  app.post('/account/confirm', { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); if (!origin(req,reply)) return;
    if (req.headers['x-wobble-confirm']!=='1') return reply.code(403).send({error:'confirmation-required'});
    const token=(req.body as {token?: unknown}|null)?.token;
    if (typeof token!=='string' || token.length<1 || token.length>256) return reply.code(400).send({error:'token'});
    if (!guard.allowToken(req,reply,token)) return;
    if (!auth) return reply.code(503).send({error:'account-unavailable'});
    const prior=cookieSecret(req);
    if (prior && limited(req,reply,sessionKeys(req,prior))) return;
    const secret=deps.newSecret(); const csrfToken=hash('csrf:'+secret);
    const account=await auth.store.redeem(hash(token),{hash:hash(secret),csrfHash:hash(csrfToken),now:now(),idleMs:policy.idleMs,absoluteMs:policy.absoluteMs,clock:now},cookieSecret(req)?hash(cookieSecret(req)!):undefined);
    if (!account) return reply.code(401).send({error:'invalid-link'});
    return reply.header('Set-Cookie',cookie(secret)).send({...account,csrfToken});
  });
  app.get('/account', { config:{rateLimit:false} }, async(req,reply) => {
    reply.header('Cache-Control','no-store');
    const s=await guard.requireSession(req,reply); if (!s) return;
    return {accountId:s.accountId,isAdmin:s.isAdmin,email:s.email,csrfToken:hash('csrf:'+cookieSecret(req)!)};
  });
  app.post('/account/logout', { config:{rateLimit:false} }, async(req,reply) => {
    if (!await guard.requireSession(req,reply)) return;
    const secret=cookieSecret(req)!;
    await auth!.store.revoke(hash(secret)); return reply.header('Set-Cookie',cookie('',0)).code(204).send();
  });
}
