import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DepsOf } from '../app';
import { AccountSaveError, type AccountProof } from '../account-save-store';

/** The route family an error is read in (see `errorReply`). */
export type Surface = 'device' | 'saves' | 'replays' | 'board' | 'rating' | 'matches' | 'deletion';

/** A refused request: status and body code, plus headers such as `Retry-After`. */
export class AuthError extends Error {
  constructor(readonly status: number, readonly code: string, readonly headers?: Record<string, string>) { super(code); }
}

/** What a bearer lookup reads. */
export type BearerDeps = DepsOf<'hashSecret', 'deviceBySecretHash'>;
/** What `authenticate` reads. */
export type AuthenticateDeps = DepsOf<'hashSecret', 'accounts'>;
const COOKIE = 'wobble_session';
export const SESSION_COOKIE = COOKIE;
export const LOGIN_COOKIE = '__Secure-wobble_login';
/** A cookie's value; a duplicated cookie reads as none, so a planted copy cannot win. */
const cookieValue = (req: FastifyRequest, name: string): string | undefined => {
  const found = req.headers.cookie?.split(';').map(s => s.trim()).filter(s => s.startsWith(name + '='));
  return found?.length === 1 ? found[0]?.slice(name.length + 1) : undefined;
};
/** The session cookie's value; a duplicated `wobble_session` cookie reads as none. */
export const cookieSecret = (req: FastifyRequest): string | undefined => cookieValue(req, COOKIE);
/** The secret that ties a login link to the browser that requested it. */
export const loginRequestSecret = (req: FastifyRequest): string | undefined => cookieValue(req, LOGIN_COOKIE) || undefined;

/** The secret of an `Authorization: Bearer` header. */
export function bearer(req: FastifyRequest): string | null {
  return /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
}

/**
 * The device behind a request's bearer secret, looked up once per request (the rate-limit key generator and the
 * handlers share the result).
 */
export function deviceLookup({ store, hashSecret }: BearerDeps): (req: FastifyRequest) => Promise<string | null> {
  const cache = new WeakMap<FastifyRequest, Promise<string | null>>();
  return req => {
    let hit = cache.get(req);
    if (!hit) {
      const secret = bearer(req);
      hit = secret ? store.deviceBySecretHash(hashSecret(secret)) : Promise.resolve(null);
      cache.set(req, hit);
    }
    return hit;
  };
}

/** A refused account call still looks the bearer's device up: a deleted cloud answers 410 before the 401. */
export async function revokedBearerCheck(req: FastifyRequest, { store, hashSecret }: BearerDeps): Promise<void> {
  const secret = bearer(req);
  if (secret) await store.deviceBySecretHash(hashSecret(secret));
}

/** Device (bearer) plus live session (cookie): the proof every account-bound route acts under. Throws `AuthError`. */
export async function authenticate(app: FastifyInstance, req: FastifyRequest, deps: AuthenticateDeps, deviceOf: (req: FastifyRequest) => Promise<string | null>): Promise<{ proof: AccountProof; device: string }> {
  const device = await deviceOf(req);
  const session = await app.accountGuard.requireSession(req);
  if (!device) throw new AuthError(401, 'unauthorized');
  const proof = { accountId: session.accountId, sessionHash: deps.hashSecret(cookieSecret(req)!), now: app.now };
  // Routes without their own account transaction (for example referrals) need the same ownership check.
  // Mutating stores must still recheck inside their transaction after any lock wait.
  try { await deps.store.accounts.authorize(proof, device); }
  catch (error) {
    if (error instanceof AccountSaveError && (error.code === 'unauthorized' || error.code === 'account-linked')) {
      throw new AuthError(error.code === 'unauthorized' ? 401 : 409, error.code);
    }
    throw error;
  }
  return { device, proof };
}
