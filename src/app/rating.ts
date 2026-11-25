import type { AccountSession } from '../ui/contracts/account';
import type { RatingPorts, RatingRead } from '../ui/contracts/online';
import type { OnlineRating } from '../config/online-view';
import { ROUTES } from '@wobble/shared/protocol';
import { requestDeadline } from './request-deadline';

export interface RatingDeps {
  /** Account API origin; null when no account API is configured. */
  origin: string | null;
  fetch: typeof fetch;
  deviceToken(): string | null;
  session(): AccountSession | null;
}

/** The ranked search waits this long for the rating, then hides the line. */
export const RATING_DEADLINE_MS = 5_000;

const ERROR: RatingRead = { state: 'error' };

/**
 * `GET /account/rating` with the device token. Never rejects: no session or API, network, any non-2xx (401 too),
 * the deadline, the caller's abort and an invalid reply all read as `error`; `{ rating: null }` reads as `unrated`.
 */
export async function readRating(deps: RatingDeps, signal: AbortSignal): Promise<RatingRead> {
  const origin = deps.origin, device = deps.deviceToken();
  if (origin === null || !device || !deps.session() || signal.aborted) return ERROR;
  try {
    const body = await requestDeadline(async deadline => {
      // One request signal for both the deadline and the caller; the caller's abort settles the read at once.
      const request = new AbortController();
      const stop = (): void => request.abort();
      deadline.addEventListener('abort', stop, { once: true });
      signal.addEventListener('abort', stop, { once: true });
      const aborted = new Promise<never>((_, reject) => { request.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); });
      try {
        return await Promise.race([aborted, (async () => {
          const res = await deps.fetch(`${origin}${ROUTES.accountRating.path}`, {
            method: ROUTES.accountRating.method, credentials: 'same-origin', cache: 'no-store', signal: request.signal,
            headers: { Authorization: `Bearer ${device}` },
          });
          if (!res.ok) throw new Error(`rating request ${res.status}`);
          return await res.json() as unknown;
        })()]);
      } finally {
        signal.removeEventListener('abort', stop);
      }
    }, RATING_DEADLINE_MS);
    if (!ROUTES.accountRating.res(body)) return ERROR;
    return body.rating === null ? { state: 'unrated' } : { state: 'rated', rating: body.rating, provisional: body.provisional };
  } catch {
    return ERROR;
  }
}

/** The rating port plus the hand-over from a rated result (#1449). */
export interface RatingCache extends RatingPorts {
  /** A ticket's rating step for this seat: only `rated` hands its `after` to the next read; anything else hands over nothing. */
  handOver(step: OnlineRating): void;
}

/**
 * The next read after a rated result answers with its new rating at once, without a request; the hand-over serves that one
 * read only, so the read after it asks the server again and a wrong hand-over corrects itself. It belongs to the account
 * that was signed in when the result came, and a later result replaces an unused one.
 */
export function createRating(deps: RatingDeps): RatingCache {
  let handed: { accountId: string; read: RatingRead } | null = null;
  return {
    read(signal) {
      const h = handed; handed = null;
      if (h && h.accountId === deps.session()?.accountId) return Promise.resolve(h.read);
      return readRating(deps, signal);
    },
    handOver(step) {
      const accountId = deps.session()?.accountId;
      if (step.kind !== 'rated' || !accountId) return;
      handed = { accountId, read: { state: 'rated', rating: step.after, provisional: step.provisional } };
    },
  };
}
