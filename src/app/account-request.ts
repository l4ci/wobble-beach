import { routePath } from '@wobble/shared/protocol';
import { requestDeadline } from './request-deadline';

/**
 * The one request of the signed-in account (#1435): the session cookie (same-origin), the device secret as Bearer, the
 * CSRF token on every non-GET, never cached, bounded by one deadline. Ticket client, board entry and leaderboard send
 * through it and keep only their own state machines. `cloud-transport.ts` stays apart on purpose: its sync routes trust
 * the device secret alone and send `credentials: 'omit'`.
 */
export interface AccountRequests {
  /** A signed-in session and a device secret: only then is a request sent. */
  usable(): boolean;
  send(route: { method: string; path: string }, opts?: AccountRequestOptions): Promise<AccountReply>;
}
export interface AccountRequestOptions {
  params?: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
  /** Read the JSON body of a refused reply too (error, reason, a 422 verdict). Off: a refused reply's body is never read. */
  errorBody?: boolean;
}
/**
 * `ok`: a 2xx; `body` is null on 204 and undefined when it is not JSON. `unauthorized`: a 401. `failed`: any other status,
 * or status 0 for a network error or the deadline. `body` of a refused reply is only read with `errorBody`.
 * `signed-out`: no session or no device secret, so nothing was sent.
 */
export type AccountReply =
  | { kind: 'ok'; status: number; body: unknown }
  | { kind: 'unauthorized' | 'failed'; status: number; body: unknown; retryAfterMs: number | null }
  | { kind: 'signed-out' };

export interface AccountRequestDeps {
  origin: string;
  fetch: typeof fetch;
  identity(): { csrfToken: string } | null;
  deviceToken(): string | null;
  timeoutMs?: number;
}

const TIMEOUT_MS = 15_000;

export function createAccountRequests(deps: AccountRequestDeps): AccountRequests {
  return {
    usable: () => !!deps.identity() && !!deps.deviceToken(),
    async send(route, opts = {}) {
      const identity = deps.identity(), device = deps.deviceToken();
      if (!identity || !device) return { kind: 'signed-out' };
      const { params = {}, body, errorBody = false } = opts;
      try {
        return await requestDeadline(async (signal): Promise<AccountReply> => {
          const res = await deps.fetch(`${deps.origin}${routePath(route.path, params)}`, {
            method: route.method, credentials: 'same-origin', cache: 'no-store', signal,
            headers: { Authorization: `Bearer ${device}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(route.method !== 'GET' ? { 'X-CSRF-Token': identity.csrfToken } : {}) },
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
        }, deps.timeoutMs ?? TIMEOUT_MS);
      } catch {
        return { kind: 'failed', status: 0, body: undefined, retryAfterMs: null };
      }
    },
  };
}
