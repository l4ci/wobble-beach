import { detectLang, type Lang } from '@wobble/shared/languages';
import { ROUTES } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import { clientKey } from '../client-ip';
import { loadAuthPolicy, type AuthPolicy } from '../auth-config';
import type { AuthSession, AuthStore } from '../auth-store';
import type { Mailer } from '../mailer';
import { timingSafeEqual } from 'node:crypto';
import { isLoginCode, newLoginCode } from '../login-code';
import { AuthError, SESSION_COOKIE as COOKIE, LOGIN_COOKIE, cookieSecret, loginRequestSecret, revokedBearerCheck } from '../http/auth';
export interface AuthDeps { store: AuthStore; policy: AuthPolicy; mailer?: Mailer;
  /** Set by `buildApp` to the server clock (`AppDeps.now`) for the routes #1506 left out (matches, tournaments, quest and
   *  achievement claims); anything set here is replaced. Removed with their follow-up. */
  now?: () => number;
  /** The 6-digit sign-in code; tests inject fixed values. Defaults to a uniform CSPRNG draw. */
  newCode?: () => string }
export interface AccountGuard {
  /** The live session of a request; throws `AuthError` (rate limit, origin, CSRF, no or unknown session). */
  requireSession(req: FastifyRequest): Promise<AuthSession>;
  /** `known`: the address has an account. Throws 429 only for limits that hit known and unknown addresses alike.
   *  Returns false when mail to an address without an account hit its own global cap: the caller must answer as if it sent. */
  allowMail(req:FastifyRequest,email:string,known?:boolean):boolean;
  /** Charges the per-IP and per-token confirm budgets (deletion tokens; the caller already holds a live session). */
  allowToken(req:FastifyRequest,token:string):void;
  /** Charges only the per-IP confirm budget. Per-token buckets are created by `allowKnownToken`, after the secret is known to be valid. */
  allowConfirmIp(req:FastifyRequest):void;
  allowKnownToken(token:string):void;
}
declare module 'fastify' { interface FastifyInstance { accountGuard: AccountGuard } }
/** One bounded expiring registry shared across all account routes. Keys never contain raw addresses or IPs. */
export class AuthBudgets {
  private readonly buckets = new Map<string, { until: number; count: number }>();
  constructor(private readonly capacity: number) {}
  /** Buckets in creation order, one FIFO per window length: within a FIFO the head always expires first. */
  private readonly queues = new Map<number, { keys: string[]; head: number }>();
  /** Each key is `[key, max, windowMs]`; the window defaults to one minute. A key must always use the same window. */
  take(keys: [string, number, number?][], now: number): boolean {
    for (const q of this.queues.values()) {
      while (q.head < q.keys.length) {
        const key = q.keys[q.head];
        if (key === undefined) break;
        const b = this.buckets.get(key);
        if (b && b.until > now) break;
        this.buckets.delete(key); q.head++;
      }
      if (q.head > 1024 && q.head * 2 > q.keys.length) { q.keys.splice(0, q.head); q.head = 0; }
    }
    // Refuse before any insert or increment when a bucket of this call is already at its limit.
    for (const [key,max] of keys) if ((this.buckets.get(key)?.count ?? 0) + 1 > max) return false;
    const missing = keys.filter(([k]) => !this.buckets.has(k)).length;
    if (this.buckets.size + missing > this.capacity) return false;
    for (const [key,,windowMs = 60000] of keys) {
      const b = this.buckets.get(key);
      if (b) { b.count++; continue; }
      this.buckets.set(key,{ until: now+windowMs, count: 1 });
      let q = this.queues.get(windowMs); if (!q) this.queues.set(windowMs, q = { keys: [], head: 0 });
      q.keys.push(key);
    }
    return true;
  }
  get size(): number { return this.buckets.size; }
}
const HOUR = 3600000, DAY = 86400000;
/** `p***@example.com`: enough for a recipient to recognise the address, not enough to harvest it. */
function maskedEmail(email: string): string { const at = email.lastIndexOf('@'); return `${email.slice(0, 1)}***${email.slice(at)}`; }
/** A bare ASCII addr-spec; no display-name parser or header syntax reaches the mail transport. */
function normalizedEmail(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 254 || /[\s\u0000-\u001f\u007f]/.test(value) || !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9.-]+$/.test(value)) return null;
  const [local, domain] = value.split('@');
  if (local === undefined || domain === undefined || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some(label => label.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label))) return null;
  return value.toLowerCase();
}
export function accountsRoutes(app: FastifyInstance, deps: AppDeps): void {
  const auth = deps.auth; const policy = auth?.policy ?? loadAuthPolicy({}); const now = app.now;
  const budgets = new AuthBudgets(policy.bucketCapacity);
  const hash = deps.hashSecret;
  /** The code is hashed together with this browser's binding secret, so a leaked table holds nothing to brute-force: 10^6 codes times a 256-bit secret. */
  const codeHash = (requestSecret: string, code: string): string => hash(`login-code:${requestSecret}:${code}`);
  const sameHash = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const cookie = (secret: string, maxAge = Math.floor(policy.absoluteMs/1000)) => `${COOKIE}=${secret}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
  const loginCookie = (secret: string, maxAge = Math.ceil(policy.loginTtlMs/1000)) => `${LOGIN_COOKIE}=${secret}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
  const origin = (req: FastifyRequest): void => {
    if (req.headers.origin !== policy.origin) throw new AuthError(403, 'origin');
  };
  const limit = (keys: [string, number, number?][]): void => {
    if (!budgets.take(keys,now())) throw new AuthError(429, 'rate-limit', { 'Retry-After': '60' });
  };
  /** Charged only for a request whose credentials fail, so a valid session never competes with other traffic on a shared IP. The valid side has the per-session bucket. */
  const sessionFailKey = (req: FastifyRequest): [string,number] => ['session-fail-ip:'+hash(clientKey(req.ip)),policy.sessionPerIp];
  /** Per-session buckets are keyed on a secret: create one only for a session that exists, never for a cookie value a client made up. */
  const sessionKey = (secret: string): [string,number] => ['session:'+hash(secret),policy.sessionPerSession];
  const unauthorized=async(req:FastifyRequest):Promise<never>=>{await revokedBearerCheck(req,deps);throw new AuthError(401,'unauthorized');};
  const authenticated = new WeakMap<FastifyRequest, AuthSession>();
  const guard: AccountGuard = {
    allowMail(req,email,known=true){
      // One call: a refused request charges no bucket, so refused traffic cannot drain the shared global caps.
      // Per-IP hour/day caps make draining the global caps need many IPs. Deletion links share every cap.
      // Addresses without an account have their own global pair, so sign-up traffic cannot lock out existing accounts.
      // A drained new-address cap must not look different from success (no account-existence hint): it is accepted silently, without mail.
      const a=hash(email), ip=hash(clientKey(req.ip)), g=known?'mail-global':'mail-new-global';
      const [perHour,perDay]=known?[policy.mailGlobalPerHour,policy.mailGlobalPerDay]:[policy.mailNewGlobalPerHour,policy.mailNewGlobalPerDay];
      const shared: [string,number,number?][]=[['mail-ip:'+ip,policy.requestsPerIp],['mail-address:'+a,policy.requestsPerAddress],
        ['mail-ip-hour:'+ip,policy.mailPerIpPerHour,HOUR],['mail-ip-day:'+ip,policy.mailPerIpPerDay,DAY],
        ['mail-address-hour:'+a,policy.mailPerAddressPerHour,HOUR],['mail-address-day:'+a,policy.mailPerAddressPerDay,DAY]];
      if (known) { limit([...shared,[g+'-hour',perHour,HOUR],[g+'-day',perDay,DAY]]); return true; }
      if (budgets.take([...shared,[g+'-hour',perHour,HOUR],[g+'-day',perDay,DAY]],now())) return true;
      limit(shared); return false;
    },
    allowToken(req,token){limit([['confirm-ip:'+hash(clientKey(req.ip)),policy.confirmPerIp],['confirm-token:'+hash(token),policy.confirmPerToken]]);},
    allowConfirmIp(req){limit([['confirm-ip:'+hash(clientKey(req.ip)),policy.confirmPerIp]]);},
    allowKnownToken(token){limit([['confirm-token:'+hash(token),policy.confirmPerToken]]);},
    async requireSession(req) {
    const cached=authenticated.get(req); if (cached) return cached;
    const secret=cookieSecret(req);
    if (!auth || !secret) { limit([sessionFailKey(req)]); return unauthorized(req); }
    const mutation=!['GET','HEAD','OPTIONS'].includes(req.method);
    if (mutation) origin(req);
    // The preHandler uses this same guard: passive heartbeats must never extend the idle deadline.
    const refreshIdle=req.routeOptions.url!==ROUTES.accountHeartbeat.path;
    const session=await auth.store.session(hash(secret),now(),policy.idleMs,now,refreshIdle);
    if (!session) { limit([sessionFailKey(req)]); return unauthorized(req); }
    limit([sessionKey(secret)]);
    const csrf=req.headers['x-csrf-token'];
    if (mutation && (typeof csrf!=='string' || hash(csrf)!==session.csrfHash)) throw new AuthError(403,'csrf');
    authenticated.set(req,session); return session;
  }};
  app.decorate('accountGuard',guard);
  // T2/T3 routes use app.accountGuard.requireSession; successful preHandler checks are cached per request.
  app.addHook('preHandler',async(req)=>{
    if (!auth || ['GET','HEAD','OPTIONS'].includes(req.method) || [ROUTES.accountConfirm.path,ROUTES.accountLogin.path].some(p=>(req.routeOptions.url??'').startsWith(p))) return;
    if (cookieSecret(req)) await guard.requireSession(req);
  });
  app.post(ROUTES.accountLogin.path, { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); origin(req);
    const body = req.body as {email?: unknown; lang?: unknown} | null;
    const email=normalizedEmail(body?.email);
    if (!email) return reply.code(400).send({error:'email'});
    // The lookup comes first: mail to an address without an account is charged to its own global caps.
    // The reply is the same either way.
    const account=auth?.mailer?await auth.store.accountByEmail(email):null;
    const send=guard.allowMail(req,email,!!account);
    if (!auth?.mailer) return reply.code(503).send({error:'account-unavailable'});
    // Over the new-address cap: the same reply as a sent mail, with a cookie that binds nothing.
    if (!send) return reply.header('Set-Cookie',loginCookie(deps.newSecret())).code(202).send({status:'sent'});
    // The grant is bound to this browser: the link only completes where this cookie is present.
    // The secret is always minted here, never taken from the request, so a client cannot plant a value (fixation).
    const token=deps.newSecret(); const requestSecret=deps.newSecret(); const code=(auth.newCode??newLoginCode)();
    // The code lives in the same grant as the link token, so both expire together and the first use of either ends both.
    await auth.store.issue({hash:hash(token),email,accountId:account?.accountId??null,expiresAt:now()+policy.loginTtlMs,requestHash:hash(requestSecret),codeHash:codeHash(requestSecret,code)},now());
    // Legacy callers omit locale; supplied tags use only public registry entries.
    const rawLanguage = body?.lang;
    const language: [] | [Lang] = rawLanguage === undefined ? [] : [detectLang(typeof rawLanguage === 'string' && rawLanguage.length <= 64 ? rawLanguage : undefined)];
    try { await auth.mailer.sendLogin(email,`${policy.origin}/#account-token=${encodeURIComponent(token)}&account-hint=${encodeURIComponent(maskedEmail(email))}`,'login',code,...language); }
    catch { return reply.code(503).send({error:'account-unavailable'}); }
    return reply.header('Set-Cookie',loginCookie(requestSecret)).code(202).send({status:'sent'});
  });
  /** Marks the account as in use and returns its `previousVisit` for the session reply; empty when there is none. A failing write never fails the request. */
  const visit = async (accountId: string): Promise<{ previousVisit?: string }> => {
    try { const a=await auth!.store.touch(accountId,now()); return a?.previousVisit!=null?{previousVisit:new Date(a.previousVisit).toISOString()}:{}; }
    catch { return {}; }
  };
  /** Completes a login for a grant whose token hash is known: the one place that mints a session, for the link and for the code. */
  const completeLogin = async (req: FastifyRequest, tokenHash: string, requestSecret: string): Promise<{ secret: string; body: object } | null> => {
    const prior=cookieSecret(req);
    // The prior cookie is client-supplied: charge the per-session bucket only when it names a live session.
    if (prior) { if (await auth!.store.session(hash(prior),now(),policy.idleMs,now)) limit([sessionKey(prior)]); else limit([sessionFailKey(req)]); }
    const secret=deps.newSecret(); const csrfToken=hash('csrf:'+secret);
    const account=await auth!.store.redeem(tokenHash,{hash:hash(secret),csrfHash:hash(csrfToken),now:now(),idleMs:policy.idleMs,absoluteMs:policy.absoluteMs,clock:now,retryMs:policy.confirmRetryMs,requestHash:hash(requestSecret)},prior?hash(prior):undefined);
    return account?{secret,body:{...account,csrfToken,...await visit(account.accountId)}}:null;
  };
  app.post(ROUTES.accountConfirm.path, { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); origin(req);
    if (req.headers['x-wobble-confirm']!=='1') return reply.code(403).send({error:'confirmation-required'});
    const token=(req.body as {token?: unknown}|null)?.token;
    if (typeof token!=='string' || token.length<1 || token.length>256) return reply.code(400).send({error:'token'});
    guard.allowConfirmIp(req);
    if (!auth) return reply.code(503).send({error:'account-unavailable'});
    // The per-token bucket exists only for a link that has a live grant, so made-up tokens cannot fill the registry.
    const requestSecret=loginRequestSecret(req); const known=await auth.store.hasGrant(hash(token),now()); if (known) guard.allowKnownToken(token);
    if (!requestSecret) return reply.code(401).send({error:known?'wrong-browser':'invalid-link'});
    const account=await completeLogin(req,hash(token),requestSecret);
    // A bound grant that exists but did not match came from another browser; otherwise the link is expired or used.
    if (!account) return reply.code(401).send({error:known?'wrong-browser':'invalid-link'});
    return reply.header('Set-Cookie',[cookie(account.secret),loginCookie('',0)]).send(account.body);
  });
  app.post(ROUTES.accountLoginCode.path, { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); origin(req);
    const code=(req.body as {code?: unknown}|null)?.code;
    if (!isLoginCode(code)) return reply.code(400).send({error:'code'});
    const requestSecret=loginRequestSecret(req);
    // Only the per-IP confirm budget. The per-request limit is the attempt limit, so a rate-limit answer cannot come before it.
    guard.allowConfirmIp(req);
    if (!auth) return reply.code(503).send({error:'account-unavailable'});
    // Without the binding there is nothing to try. The answer matches a request whose grant is gone.
    if (!requestSecret) return reply.code(401).send({error:'expired'});
    const attempt=await auth.store.attemptCode(hash(requestSecret),now(),policy.loginCodeAttempts);
    if (attempt.status==='locked') return reply.code(429).send({error:'too-many-attempts'});
    if (attempt.status==='none') return reply.code(401).send({error:'expired'});
    if (!sameHash(attempt.codeHash,codeHash(requestSecret,code))) return reply.code(attempt.attempts>=policy.loginCodeAttempts?429:401).send({error:attempt.attempts>=policy.loginCodeAttempts?'too-many-attempts':'wrong-code'});
    // A right code finishes exactly like the link: the same redeem, which consumes the whole grant.
    const account=await completeLogin(req,attempt.tokenHash,requestSecret);
    if (!account) return reply.code(401).send({error:'expired'});
    return reply.header('Set-Cookie',[cookie(account.secret),loginCookie('',0)]).send(account.body);
  });
  app.get(ROUTES.accountSession.path, { config:{rateLimit:false} }, async(req,reply) => {
    reply.header('Cache-Control','no-store');
    const s=await guard.requireSession(req);
    return {accountId:s.accountId,isAdmin:s.isAdmin,email:s.email,csrfToken:hash('csrf:'+cookieSecret(req)!),...await visit(s.accountId)};
  });
  app.post(ROUTES.accountHeartbeat.path, { config:{rateLimit:false} }, async(req,reply) => {
    const s=await guard.requireSession(req);
    await auth!.store.touch(s.accountId,now());
    return reply.code(204).send();
  });
  app.post(ROUTES.accountLogout.path, { config:{rateLimit:false} }, async(req,reply) => {
    await guard.requireSession(req);
    const secret=cookieSecret(req)!;
    await auth!.store.revoke(hash(secret)); return reply.header('Set-Cookie',cookie('',0)).code(204).send();
  });
}
