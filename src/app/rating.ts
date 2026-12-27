import type { AccountSession } from '../ui/contracts/account';
import type { RatingPorts, RatingRead } from '../ui/contracts/online';
import type { OnlineRating } from '../config/online-view';
import { ROUTES, type RankedMode } from '@wobble/shared/protocol';
import type { AccountRequests } from './account-request';

export interface RatingDeps {
  /** The account adapter with the rating deadline (`RATING_DEADLINE_MS`); null when no account API is configured. */
  api: AccountRequests | null;
  session(): AccountSession | null;
}

/** The ranked search waits this long for the rating, then hides the line. */
export const RATING_DEADLINE_MS = 5_000;

const ERROR: RatingRead = { state: 'error' };

/**
 * `GET /account/rating` with the device token. Never rejects: no session or API, network, any non-2xx (401 too),
 * the deadline, the caller's abort and an invalid reply all read as `error`; `{ rating: null }` reads as `unrated`. Turbo (#2926) on a
 * server that does not send it is an `error` too, never the Classic rating.
 */
export async function readRating(deps: RatingDeps, signal: AbortSignal, mode: RankedMode): Promise<RatingRead> {
  if (deps.api === null || !deps.session() || signal.aborted) return ERROR;
  const res = await deps.api.send(ROUTES.accountRating, { signal });
  if (res.kind !== 'ok' || !ROUTES.accountRating.res(res.body)) return ERROR;
  const own = mode === 'turbo' ? res.body.turbo : res.body;
  if (!own) return ERROR;
  return own.rating === null ? { state: 'unrated' } : { state: 'rated', rating: own.rating, provisional: own.provisional };
}

/** The rating port plus the hand-over from a rated result (#1449). */
export interface RatingCache extends RatingPorts {
  /** A ticket's rating step for this seat in the mode of its ticket: only `rated` hands its `after` to the next read; anything else hands over nothing. */
  handOver(step: OnlineRating, mode: RankedMode): void;
}

/**
 * The next read after a rated result answers with its new rating at once, without a request; the hand-over serves that one
 * read only, so the read after it asks the server again and a wrong hand-over corrects itself. It belongs to the account
 * that was signed in when the result came, and a later result of the same mode replaces an unused one. Each ranked mode (#2926) keeps
 * its own, so no search ever shows the rating of the other mode.
 */
export function createRating(deps: RatingDeps): RatingCache {
  const handed: Partial<Record<RankedMode, { accountId: string; read: RatingRead }>> = {};
  return {
    read(signal, mode) {
      const h = handed[mode]; delete handed[mode];
      if (h && h.accountId === deps.session()?.accountId) return Promise.resolve(h.read);
      return readRating(deps, signal, mode);
    },
    handOver(step, mode) {
      const accountId = deps.session()?.accountId;
      if (step.kind !== 'rated' || !accountId) return;
      handed[mode] = { accountId, read: { state: 'rated', rating: step.after, provisional: step.provisional } };
    },
  };
}
