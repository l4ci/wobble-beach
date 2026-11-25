import { routePath } from '@wobble/shared/protocol';
import type { AccountReply, AccountRequests } from '../../../src/app/account-request';

/** One request a service sent through the account adapter. */
export interface SentRequest { method: string; path: string; body: Record<string, unknown> | null }

/**
 * An in-memory account adapter (#1435): records each request and answers it with `answer`. While `usable()` is false it
 * sends nothing and answers `signed-out`, as the real adapter does. Headers, credentials and the deadline belong to the
 * real adapter and are pinned in `account-request-contract.test.ts`.
 */
export function memoryAccount(answer: (req: SentRequest) => AccountReply | Promise<AccountReply>, usable: () => boolean = () => true) {
  const requests: SentRequest[] = [];
  const api: AccountRequests = {
    usable,
    async send(route, opts = {}) {
      if (!usable()) return { kind: 'signed-out' };
      const req: SentRequest = { method: route.method, path: routePath(route.path, opts.params), body: (opts.body ?? null) as Record<string, unknown> | null };
      requests.push(req);
      return answer(req);
    },
  };
  return { api, requests };
}

/** The adapter's reply for an HTTP status; 0 is a network error or the deadline. */
export const replyOf = (status: number, body?: unknown): AccountReply =>
  status >= 200 && status < 300 ? { kind: 'ok', status, body } : { kind: status === 401 ? 'unauthorized' : 'failed', status, body: undefined, retryAfterMs: null };
