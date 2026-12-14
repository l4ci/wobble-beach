import { routePath } from '@wobble/shared/protocol';
import { requestDeadline } from './request-deadline';

/**
 * The one request to the account API (#1435, #1505): the session cookie (same-origin), the device secret as Bearer, the
 * CSRF token on every non-GET that carries a session, the client build (`X-Wobble-Build`, for the request log, #1655), never
 * cached, bounded by one deadline. Every module in `src/app`
 * that talks to the account API sends through it and keeps only its own state machine and reply mapping. Apart on
 * purpose: `cloud-transport.ts` (guest sync, device secret alone, `credentials: 'omit'`) and the anonymous visit and
 * connect-failure reports.
 */
export interface AccountRequests {
  /** A signed-in session and a device secret: only then is a request with the default credentials sent. */
  usable(): boolean;
  send(route: { method: string; path: string }, opts?: AccountRequestOptions): Promise<AccountReply>;
}
/** `required`: nothing is sent without it (`signed-out`). `if-held`: sent when there is one. `none`: never sent. */
export type CredentialNeed = 'required' | 'if-held' | 'none';
/**
 * Which credentials a request carries. The session is the cookie plus its CSRF token on a non-GET; `none` still sends the
 * cookie (a sign-in has no session yet) but never the token. `public`: no cookie at all (`credentials: 'omit'`) and no
 * credential header.
 */
export type AccountAuth = { session: CredentialNeed; device: CredentialNeed } | 'public';
export interface AccountRequestOptions {
  params?: Record<string, string>;
  /** Appended to the path as is (`?a=1`); the caller encodes it. */
  query?: string;
  /** Sent as JSON. */
  body?: unknown;
  /** Read the JSON body of a refused reply too (error, reason, a 422 verdict). Off: a refused reply's body is never read. */
  errorBody?: boolean;
  /** Default: session and device both required. */
  auth?: AccountAuth;
  /** Headers that are not credentials (e.g. `X-Wobble-Confirm`). The adapter's own headers win over them. */
  headers?: Record<string, string>;
  /** The caller's abort: the reply settles at once as a failure (status 0). */
  signal?: AbortSignal;
}
/**
 * `ok`: a 2xx; `body` is null on 204 and undefined when it is not JSON. `unauthorized`: a 401. `failed`: any other status,
 * or status 0 for a network error, the deadline or the caller's abort. `body` of a refused reply is only read with
 * `errorBody`. `signed-out`: a required session or device secret is missing, so nothing was sent.
 */
export type AccountReply =
  | { kind: 'ok'; status: number; body: unknown }
  | { kind: 'unauthorized' | 'failed'; status: number; body: unknown; retryAfterMs: number | null }
  | { kind: 'signed-out' };

/** Whose credentials a request carries: read once when it is sent. */
export interface AccountCredentials {
  identity(): { csrfToken: string } | null;
  deviceToken(): string | null;
}
/** An adapter for a caller that holds its own session or device secret (account service, account cloud, replay cloud). */
export type AccountRequestsFor = (own: AccountCredentials) => AccountRequests;

export interface AccountRequestDeps extends AccountCredentials {
  origin: string;
  fetch: typeof fetch;
  timeoutMs?: number;
  /** This client's build id, sent as `X-Wobble-Build` for the server's request log (#1655). Absent: no such header. */
  build?: string;
}

const TIMEOUT_MS = 15_000;
const DEFAULT_AUTH = { session: 'required', device: 'required' } as const;
const FAILED: AccountReply = { kind: 'failed', status: 0, body: undefined, retryAfterMs: null };

/** Binds origin, fetch and deadline once; each holder of credentials gets its own adapter. */
export function accountRequestsFor(base: Omit<AccountRequestDeps, keyof AccountCredentials>): AccountRequestsFor {
  return own => createAccountRequests({ ...base, ...own });
}

/** An adapter bound to the caller's credentials, with an optional deadline of its own (rating, economy). */
export type AccountApi = (own: AccountCredentials, timeoutMs?: number) => AccountRequests;
/**
 * The page's account API (#2207): `null` without an API origin, so the missing origin is decided here once and every
 * service gets either an adapter or none.
 */
export function accountApi(base: { origin: string | null; fetch: typeof fetch; build?: string }): AccountApi | null {
  const { origin, fetch, build } = base;
  if (origin === null) return null;
  return (own, timeoutMs) => createAccountRequests({ origin, fetch, build, ...(timeoutMs === undefined ? {} : { timeoutMs }), ...own });
}

export function createAccountRequests(deps: AccountRequestDeps): AccountRequests {
  return {
    usable: () => !!deps.identity() && !!deps.deviceToken(),
    async send(route, opts = {}) {
      const { params = {}, query = '', body, errorBody = false, auth = DEFAULT_AUTH, headers = {}, signal } = opts;
      const isPublic = auth === 'public';
      const session = isPublic || auth.session === 'none' ? null : deps.identity();
      const device = isPublic || auth.device === 'none' ? null : deps.deviceToken();
      if (!isPublic && ((auth.session === 'required' && !session) || (auth.device === 'required' && !device))) return { kind: 'signed-out' };
      if (signal?.aborted) return FAILED;
      try {
        return await requestDeadline(async (deadline): Promise<AccountReply> => {
          // The caller's abort settles the reply at once, even while fetch or the body ignore the signal.
          const request = signal ? new AbortController() : null, stop = (): void => request?.abort();
          if (signal) { deadline.addEventListener('abort', stop, { once: true }); signal.addEventListener('abort', stop, { once: true }); }
          const aborted = new Promise<never>((_, reject) => { request?.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); });
          const exchange = async (): Promise<AccountReply> => {
            const res = await deps.fetch(`${deps.origin}${routePath(route.path, params)}${query}`, {
              method: route.method, credentials: isPublic ? 'omit' : 'same-origin', cache: 'no-store', signal: request?.signal ?? deadline,
              headers: {
                ...headers,
                ...(device ? { Authorization: `Bearer ${device}` } : {}),
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...(session && route.method !== 'GET' ? { 'X-CSRF-Token': session.csrfToken } : {}),
                ...(deps.build ? { 'X-Wobble-Build': deps.build } : {}),
              },
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
            const read = (): Promise<unknown> => res.status === 204 ? Promise.resolve(null) : res.json().catch(() => undefined);
            if (res.ok) return { kind: 'ok', status: res.status, body: await read() };
            const after = Number(res.headers.get('Retry-After'));
            return {
              kind: res.status === 401 ? 'unauthorized' : 'failed', status: res.status,
              body: errorBody ? await read() : undefined,
              retryAfterMs: Number.isFinite(after) && after > 0 ? after * 1000 : null,
            };
          };
          if (!signal) return await exchange();
          try { return await Promise.race([aborted, exchange()]); } finally { signal.removeEventListener('abort', stop); }
        }, deps.timeoutMs ?? TIMEOUT_MS);
      } catch {
        return FAILED;
      }
    },
  };
}
