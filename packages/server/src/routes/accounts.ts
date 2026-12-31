import { ROUTES, isLoginCode, normalizedEmail } from '@wobble/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DepsOf } from '../app';
import { loadAuthPolicy, type AuthPolicy } from '../auth-config';
import type { AccountProof } from '../account-save-store';
import { sameHash, type AuthStore } from '../auth-store';
import { requestedMailLang, type Mailer } from '../mailer';
import { newLoginCode } from '../login-code';
import { SESSION_COOKIE as COOKIE, LOGIN_COOKIE, cookieSecret, loginRequestSecret } from '../http/auth';
import { describeMailError } from '../error-log';
export interface AuthDeps { store: AuthStore; policy: AuthPolicy; mailer?: Mailer;
  /** Refused by `buildApp`: the server clock is `AppDeps.now` (#1506). */
  now?: never;
  /** The 6-digit sign-in code; tests inject fixed values. Defaults to a uniform CSPRNG draw. */
  newCode?: () => string }
/** `p***@example.com`: enough for a recipient to recognise the address, not enough to harvest it. */
function maskedEmail(email: string): string { const at = email.lastIndexOf('@'); return `${email.slice(0, 1)}***${email.slice(at)}`; }
export function accountsRoutes(app: FastifyInstance, deps: DepsOf<'auth' | 'hashSecret' | 'newSecret'>, othersSignedOut: (accountId: string, keptSession: string) => void | Promise<void> = () => {}, signedOut: (session: string) => void | Promise<void> = () => {},
  /** A sign-in replaced the session `prior`, live or not, by `session` of `accountId`. */ replaced: (prior: string, accountId: string, session: string) => Promise<void> = async () => {}): void {
  const auth = deps.auth; const policy = auth?.policy ?? loadAuthPolicy({}); const now = app.now;
  const hash = deps.hashSecret;
  /** The code is hashed together with this browser's binding secret, so a leaked table holds nothing to brute-force: 10^6 codes times a 256-bit secret. */
  const codeHash = (requestSecret: string, code: string): string => hash(`login-code:${requestSecret}:${code}`);
  const cookie = (secret: string, maxAge = Math.floor(policy.absoluteMs/1000)) => `${COOKIE}=${secret}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
  const loginCookie = (secret: string, maxAge = Math.ceil(policy.loginTtlMs/1000)) => `${LOGIN_COOKIE}=${secret}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
  app.post(ROUTES.accountLogin.path, { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); app.accountGuard.requireOrigin(req);
    // An unlisted key is refused like a bad address, before any mail or bucket (#2475).
    if (!ROUTES.accountLogin.req(req.body)) return reply.code(400).send({error:'email'});
    const body = req.body;
    const email=normalizedEmail(body.email);
    if (!email) return reply.code(400).send({error:'email'});
    // The lookup comes first: mail to an address without an account is charged to its own global caps.
    // The reply is the same either way.
    const account=auth?.mailer?await auth.store.accountByEmail(email):null;
    const send=app.accountGuard.allowMail(req,email,!!account);
    if (!auth?.mailer) return reply.code(503).send({error:'account-unavailable'});
    // Over the new-address cap: the same reply as a sent mail, with a cookie that binds nothing.
    if (!send) return reply.header('Set-Cookie',loginCookie(deps.newSecret())).code(202).send({status:'sent'});
    // The grant is bound to this browser: the link only completes where this cookie is present.
    // The secret is always minted here, never taken from the request, so a client cannot plant a value (fixation).
    const token=deps.newSecret(); const requestSecret=deps.newSecret(); const code=(auth.newCode??newLoginCode)();
    // The code lives in the same grant as the link token, so both expire together and the first use of either ends both.
    await auth.store.issue({hash:hash(token),email,accountId:account?.accountId??null,expiresAt:now()+policy.loginTtlMs,requestHash:hash(requestSecret),codeHash:codeHash(requestSecret,code)},now());
    // Legacy callers omit locale; supplied tags use only public registry entries.
    try { await auth.mailer.sendLogin(email,`${policy.origin}/#account-token=${encodeURIComponent(token)}&account-hint=${encodeURIComponent(maskedEmail(email))}`,'login',code,requestedMailLang(body?.lang)); }
    catch (e) { console.error(`mail send failed (sign-in): ${describeMailError(e)}`); return reply.code(503).send({error:'account-unavailable'}); }
    return reply.header('Set-Cookie',loginCookie(requestSecret)).code(202).send({status:'sent'});
  });
  /** Marks the account as in use and returns its `previousVisit` for the session reply; empty when there is none. A failing write never fails the request. */
  const visit = async (accountId: string): Promise<{ previousVisit?: string }> => {
    try { const a=await auth!.store.touch(accountId,now()); return a?.previousVisit!=null?{previousVisit:new Date(a.previousVisit).toISOString()}:{}; }
    catch { return {}; }
  };
  const tag = async (accountId:string):Promise<{tag?:number}> => {
    try { const number=await auth!.store.ensureTag(accountId);return number===null?{}:{tag:number}; }
    catch { console.warn('account number assignment failed');return {}; }
  };
  /** Completes a login for a grant whose token hash is known: the one place that mints a session, for the link and for the code. */
  const completeLogin = async (req: FastifyRequest, tokenHash: string, requestSecret: string): Promise<{ secret: string; body: object } | null> => {
    const prior=cookieSecret(req);
    // The prior cookie is client-supplied: charge the per-session bucket only when it names a live session.
    if (prior) await app.accountGuard.chargePriorSession(req,prior);
    const secret=deps.newSecret(); const csrfToken=hash('csrf:'+secret);
    const account=await auth!.store.redeem(tokenHash,{hash:hash(secret),csrfHash:hash(csrfToken),now:now(),idleMs:policy.idleMs,absoluteMs:policy.absoluteMs,clock:now,retryMs:policy.confirmRetryMs,requestHash:hash(requestSecret)},prior?hash(prior):undefined);
    if (account&&prior) await replaced(hash(prior),account.accountId,hash(secret));
    return account?{secret,body:{...account,csrfToken,...await visit(account.accountId),...await tag(account.accountId)}}:null;
  };
  app.post(ROUTES.accountConfirm.path, { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); app.accountGuard.requireOrigin(req);
    if (req.headers['x-wobble-confirm']!=='1') return reply.code(403).send({error:'confirmation-required'});
    const token=ROUTES.accountConfirm.req(req.body)?req.body.token:undefined;
    if (typeof token!=='string' || token.length<1 || token.length>256) return reply.code(400).send({error:'token'});
    app.accountGuard.allowConfirmIp(req);
    if (!auth) return reply.code(503).send({error:'account-unavailable'});
    // The per-token bucket exists only for a link that has a live grant, so made-up tokens cannot fill the registry.
    const requestSecret=loginRequestSecret(req); const known=await auth.store.hasGrant(hash(token),now()); if (known) app.accountGuard.allowKnownToken(token);
    if (!requestSecret) return reply.code(401).send({error:known?'wrong-browser':'invalid-link'});
    const account=await completeLogin(req,hash(token),requestSecret);
    // A bound grant that exists but did not match came from another browser; otherwise the link is expired or used.
    if (!account) return reply.code(401).send({error:known?'wrong-browser':'invalid-link'});
    return reply.header('Set-Cookie',[cookie(account.secret),loginCookie('',0)]).send(account.body);
  });
  app.post(ROUTES.accountLoginCode.path, { config:{rateLimit:false} }, async (req,reply) => {
    reply.header('Cache-Control','no-store'); app.accountGuard.requireOrigin(req);
    const code=ROUTES.accountLoginCode.req(req.body)?req.body.code:undefined;
    if (!isLoginCode(code)) return reply.code(400).send({error:'code'});
    const requestSecret=loginRequestSecret(req);
    // Only the per-IP confirm budget. The per-request limit is the attempt limit, so a rate-limit answer cannot come before it.
    app.accountGuard.allowConfirmIp(req);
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
    const s=await app.accountGuard.requireSession(req);
    return {accountId:s.accountId,isAdmin:s.isAdmin,email:s.email,csrfToken:hash('csrf:'+cookieSecret(req)!),...await visit(s.accountId),...await tag(s.accountId)};
  });
  app.post(ROUTES.accountHeartbeat.path, { config:{rateLimit:false} }, async(req,reply) => {
    const s=await app.accountGuard.requireSession(req);
    await auth!.store.touch(s.accountId,now());
    return reply.code(204).send();
  });
  /** A sign-out with a session that has expired is refused, and still ends what belongs to that session. */
  const cleanExpired = async (req: FastifyRequest, _reply: unknown, refused: Error): Promise<void> => {
    const old=cookieSecret(req);
    if (!old||(refused as {status?:number}).status!==401||req.headers['x-csrf-token']!==hash('csrf:'+old)) return;
    app.accountGuard.requireOrigin(req); await signedOut(hash(old));
  };
  app.post(ROUTES.accountLogout.path, { config:{rateLimit:false}, onError:cleanExpired }, async(req,reply) => {
    await app.accountGuard.requireSession(req);
    const secret=cookieSecret(req)!;
    await auth!.store.revoke(hash(secret)); await signedOut(hash(secret)); return reply.header('Set-Cookie',cookie('',0)).code(204).send();
  });
  /** Hashed with the session's own secret and its own label: the code of another session or of a sign-in mail never matches. */
  const signOutCodeHash = (sessionSecret: string, code: string): string => hash(`sign-out-others:${sessionSecret}:${code}`);
  app.post(ROUTES.accountLogoutOthersCode.path, { config:{rateLimit:false} }, async(req,reply) => {
    reply.header('Cache-Control','no-store'); const s=await app.accountGuard.requireSession(req); const secret=cookieSecret(req)!;
    const body=req.body??{};
    if (!ROUTES.accountLogoutOthersCode.req(body)) return reply.code(400).send({error:'invalid-request'});
    if (!auth?.mailer) return reply.code(503).send({error:'account-unavailable'});
    app.accountGuard.allowMail(req,s.email);
    const code=(auth.newCode??newLoginCode)(); const proof:AccountProof={accountId:s.accountId,sessionHash:hash(secret),now};
    const email=await auth.store.issueSignOutOthers(proof,signOutCodeHash(secret,code),now()+policy.loginTtlMs);
    if (!email) return reply.code(401).send({error:'unauthorized'});
    try { await auth.mailer.sendSignOutCode(email,code,requestedMailLang(body.lang)); }
    catch (e) { console.error(`mail send failed (sign-out-others): ${describeMailError(e)}`); return reply.code(503).send({error:'account-unavailable'}); }
    return reply.code(202).send({status:'sent'});
  });
  // A refused code answers 403 or 429, never 401: the client reads a 401 as a lost session.
  app.post(ROUTES.accountLogoutOthers.path, { config:{rateLimit:false} }, async(req,reply) => {
    reply.header('Cache-Control','no-store'); const s=await app.accountGuard.requireSession(req); const secret=cookieSecret(req)!;
    const body=req.body;
    if (!ROUTES.accountLogoutOthers.req(body)||body.confirm!==true) return reply.code(400).send({error:'confirmation-required'});
    if (!isLoginCode(body.code)) return reply.code(400).send({error:'code'});
    app.accountGuard.allowConfirmIp(req);
    const kept=hash(secret);
    const result=await auth!.store.signOutOthers({accountId:s.accountId,sessionHash:kept,now},signOutCodeHash(secret,body.code),policy.loginCodeAttempts);
    if (result==='unauthorized') return reply.code(401).send({error:'unauthorized'});
    if (result==='locked') return reply.code(429).send({error:'too-many-attempts'});
    if (result==='expired'||result==='wrong-code') return reply.code(403).send({error:result==='expired'?'code-expired':'wrong-code'});
    if (result==='done') await othersSignedOut(s.accountId,kept);
    return reply.code(204).send();
  });
}
