import { ROUTES, previousSavePath } from '@wobble/shared';
import { createHmac, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DepsOf } from '../app';
import { clientKey } from '../client-ip';
import { loadAuthPolicy } from '../auth-config';
import type { AuthSession } from '../auth-store';
import { AuthBudgets } from './auth-budgets';
import { AuthError, cookieSecret, revokedBearerCheck } from './auth';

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
  /** Throws 403 `origin` unless the request carries the configured origin. */
  requireOrigin(req:FastifyRequest):void;
  /** A login's prior session cookie is client-supplied: charges the per-session bucket only when it names a live session, else the per-IP failure bucket. */
  chargePriorSession(req:FastifyRequest,secret:string):Promise<void>;
  /** The request log's session field (#1655): a short keyed hash of the live session `requireSession` found (also when its budget then refused the request), else undefined. */
  logSession(req:FastifyRequest):string|undefined;
}
declare module 'fastify' { interface FastifyInstance { accountGuard: AccountGuard } }
const HOUR = 3600000, DAY = 86400000;

// Explicit method + registered route patterns, never a URL prefix or a command family's name.
// In particular GET match status can settle/void tickets; admin aggregates keep their existing strict cap.
// Unknown routes stay strict. HEAD runs the same handler and pays the same bucket as GET.
const passiveRoutes = new Set([
  ROUTES.accountSession, ROUTES.accountSavesRead, ROUTES.accountSavesPoll, ROUTES.accountEconomy,
  ROUTES.achievementRewards, ROUTES.friendsRead, ROUTES.friendSearch, ROUTES.boardEntryRead, ROUTES.accountRating,
  ROUTES.leaderboard, ROUTES.publicProfile, ROUTES.accountReferrals, ROUTES.accountReplays,
  ROUTES.accountReplayRead, ROUTES.accountHeartbeat, ROUTES.matchPublicId,
].map(route => `${route.method} ${route.path}`));
for (const route of [ROUTES.accountSavesRead, ROUTES.accountSavesPoll]) passiveRoutes.add(`GET ${previousSavePath(route.path)}`);

/** Decorates `app.accountGuard` and adds the session check of mutating requests. Register it before any route. */
export function registerAccountGuard(app: FastifyInstance, deps: DepsOf<'auth' | 'hashSecret', 'deviceBySecretHash'>): void {
  const auth = deps.auth; const policy = auth?.policy ?? loadAuthPolicy({}); const now = app.now;
  const budgets = new AuthBudgets(policy.bucketCapacity);
  // Read traffic cannot occupy the bounded registry protecting changes, mail and failed authentication.
  const readBudgets = new AuthBudgets(policy.bucketCapacity);
  const addressBudgets = new AuthBudgets(policy.mailAddressBucketCapacity, 'skip-new');
  const hash = deps.hashSecret;
  const origin = (req: FastifyRequest): void => {
    if (req.headers.origin !== policy.origin) throw new AuthError(403, 'origin');
  };
  const take = (keys: [string, number, number?][], addresses: [string, number, number?][] = []): boolean =>
    addresses.length ? AuthBudgets.takeAll([[budgets,keys],[addressBudgets,addresses]],now()) : budgets.take(keys,now());
  const limit = (keys: [string, number, number?][], addresses: [string, number, number?][] = []): void => {
    if (!take(keys,addresses)) throw new AuthError(429, 'rate-limit', { 'Retry-After': '60' });
  };
  /** Charged only for a request whose credentials fail, so a valid session never competes with other traffic on a shared IP. The valid side has the per-session bucket. */
  const sessionFailKey = (req: FastifyRequest): [string,number] => ['session-fail-ip:'+hash(clientKey(req.ip)),policy.sessionPerIp];
  /** Per-session buckets are keyed on a secret: create one only for a session that exists, never for a cookie value a client made up. */
  const sessionKey = (secret: string): [string,number] => ['session:'+hash(secret),policy.sessionPerSession];
  const unauthorized=async(req:FastifyRequest):Promise<never>=>{await revokedBearerCheck(req,deps);throw new AuthError(401,'unauthorized');};
  const authenticated = new WeakMap<FastifyRequest, AuthSession>();
  // No server-side secret exists (`hashSecret` is a plain SHA-256), so the log key is random per process: the hash cannot be
  // matched to the store's session hash or recomputed from a cookie, and it changes on restart (#1655).
  const logKey = randomBytes(32);
  const logged = new WeakMap<FastifyRequest, string>();
  const guard: AccountGuard = {
    allowMail(req,email,known=true){
      // One call: a refused request charges no bucket, so refused traffic cannot drain the shared global caps.
      // Per-IP hour/day caps make draining the global caps need many IPs. Deletion links share every cap.
      // Addresses without an account have their own global pair, so sign-up traffic cannot lock out existing accounts.
      // A drained new-address cap must not look different from success (no account-existence hint): it is accepted silently, without mail.
      const a=hash(email), ip=hash(clientKey(req.ip)), g=known?'mail-global':'mail-new-global';
      const [perHour,perDay]=known?[policy.mailGlobalPerHour,policy.mailGlobalPerDay]:[policy.mailNewGlobalPerHour,policy.mailNewGlobalPerDay];
      const shared: [string,number,number?][]=[['mail-ip:'+ip,policy.requestsPerIp],
        ['mail-ip-hour:'+ip,policy.mailPerIpPerHour,HOUR],['mail-ip-day:'+ip,policy.mailPerIpPerDay,DAY]];
      // At capacity, omit new address counters without evicting live limits; IP and global caps still apply.
      const addresses: [string,number,number?][]=[['mail-address:'+a,policy.requestsPerAddress],
        ['mail-address-hour:'+a,policy.mailPerAddressPerHour,HOUR],['mail-address-day:'+a,policy.mailPerAddressPerDay,DAY]];
      if (known) { limit([...shared,[g+'-hour',perHour,HOUR],[g+'-day',perDay,DAY]],addresses); return true; }
      if (take([...shared,[g+'-hour',perHour,HOUR],[g+'-day',perDay,DAY]],addresses)) return true;
      limit(shared,addresses); return false;
    },
    allowToken(req,token){limit([['confirm-ip:'+hash(clientKey(req.ip)),policy.confirmPerIp],['confirm-token:'+hash(token),policy.confirmPerToken]]);},
    allowConfirmIp(req){limit([['confirm-ip:'+hash(clientKey(req.ip)),policy.confirmPerIp]]);},
    allowKnownToken(token){limit([['confirm-token:'+hash(token),policy.confirmPerToken]]);},
    requireOrigin:origin,
    logSession:req=>logged.get(req),
    async chargePriorSession(req,secret){
      if (await auth!.store.session(hash(secret),now(),policy.idleMs,now)) limit([sessionKey(secret)]); else limit([sessionFailKey(req)]);
    },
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
    // Before the budget check: a live session's refused requests (429) count for that session in the log too.
    logged.set(req,createHmac('sha256',logKey).update(secret).digest('hex').slice(0,10));
    const method=req.method==='HEAD'?'GET':req.method;
    if (passiveRoutes.has(`${method} ${req.routeOptions.url}`)) {
      if (!readBudgets.take([['session-read:'+hash(secret),policy.sessionReadsPerSession]],now())) {
        throw new AuthError(429,'rate-limit',{'Retry-After':'60'});
      }
    } else limit([sessionKey(secret)]);
    const csrf=req.headers['x-csrf-token'];
    if (mutation && (typeof csrf!=='string' || hash(csrf)!==session.csrfHash)) throw new AuthError(403,'csrf');
    authenticated.set(req,session); return session;
  }};
  app.decorate('accountGuard',guard);
  // T2/T3 routes use app.accountGuard.requireSession; successful preHandler checks are cached per request.
  // A root hook covers every route, whenever the route registers.
  app.addHook('preHandler',async(req)=>{
    if (!auth || ['GET','HEAD','OPTIONS'].includes(req.method) || [ROUTES.accountConfirm.path,ROUTES.accountLogin.path].some(p=>(req.routeOptions.url??'').startsWith(p))) return;
    if (cookieSecret(req)) await guard.requireSession(req);
  });
}
