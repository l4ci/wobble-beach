import { routePath } from '@wobble/shared/protocol';
import type { AccountAuth, AccountCredentials, AccountReply, AccountRequestOptions, AccountRequests, AccountRequestsFor } from '../../../src/app/account-request';

/**
 * One request a service sent through the account adapter. `path` carries the query. `auth` and `headers` appear only when
 * the service set them; `device` only on an adapter bound to the service's own credentials (`for`), as the device secret
 * that went out (null: none).
 */
export interface SentRequest {
  method: string; path: string; body: Record<string, unknown> | null;
  auth?: AccountAuth; headers?: Record<string, string>; device?: string | null;
}

/**
 * An in-memory account adapter (#1435, #1505): records each request and answers it with `answer`. It refuses as the real
 * adapter does: while `usable()` is false (default credentials), or, on an adapter bound with `for`, while a credential the
 * request requires is missing, it sends nothing and answers `signed-out`. The body of a refused reply reaches the service
 * only with `errorBody`. Headers, credentials and the deadline belong to the real adapter and are pinned in
 * `account-request-contract.test.ts`.
 */
export function memoryAccount(answer: (req: SentRequest) => AccountReply | Promise<AccountReply>, usable: () => boolean = () => true) {
  const requests: SentRequest[] = [];
  async function record(route: { method: string; path: string }, opts: AccountRequestOptions, device?: string | null): Promise<AccountReply> {
    const req: SentRequest = { method: route.method, path: routePath(route.path, opts.params) + (opts.query ?? ''), body: (opts.body ?? null) as Record<string, unknown> | null };
    if (opts.auth) req.auth = opts.auth;
    if (opts.headers) req.headers = opts.headers;
    if (device !== undefined) req.device = device;
    requests.push(req);
    const reply = await answer(req);
    return reply.kind === 'unauthorized' || reply.kind === 'failed' ? { ...reply, body: opts.errorBody ? reply.body : undefined } : reply;
  }
  const api: AccountRequests = {
    usable,
    send(route, opts = {}) {
      // Like the real adapter, a public request needs no session or device secret.
      return usable() || opts.auth === 'public' ? record(route, opts) : Promise.resolve({ kind: 'signed-out' });
    },
  };
  /** An adapter bound to the caller's own session and device secret, like `accountRequestsFor`. */
  const bound: AccountRequestsFor = (own: AccountCredentials) => ({
    usable: () => !!own.identity() && !!own.deviceToken(),
    send(route, opts = {}) {
      const auth = opts.auth ?? { session: 'required', device: 'required' };
      if (auth === 'public') return record(route, opts, null);
      const session = auth.session === 'none' ? null : own.identity(), device = auth.device === 'none' ? null : own.deviceToken();
      if ((auth.session === 'required' && !session) || (auth.device === 'required' && !device)) return Promise.resolve({ kind: 'signed-out' });
      return record(route, opts, device);
    },
  });
  return { api, for: bound, requests };
}

/** The adapter's reply for an HTTP status; 0 is a network error or the deadline. A refused reply keeps `body` for `errorBody`. */
export const replyOf = (status: number, body?: unknown, retryAfterMs: number | null = null): AccountReply =>
  status >= 200 && status < 300 ? { kind: 'ok', status, body } : { kind: status === 401 ? 'unauthorized' : 'failed', status, body, retryAfterMs };
