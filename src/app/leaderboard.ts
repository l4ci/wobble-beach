import type { AccountSession } from '../ui/contracts/account';
import type { LeaderboardUi, LeaderboardView } from '../ui/contracts/leaderboard';
import { ROUTES, type LeaderboardReply } from '@wobble/shared/protocol';
import { requestDeadline } from './request-deadline';

export interface LeaderboardDeps {
  /** Account API origin; null when no account API is configured (`off`). */
  origin: string | null;
  fetch: typeof fetch;
  deviceToken(): string | null;
  session(): AccountSession | null;
  changed(): void;
}
export interface LeaderboardService extends LeaderboardUi {
  /** Resets everything on an identity change. */
  connect(session: AccountSession | null): void;
}
class LeaderboardRequestError extends Error {
  constructor(readonly status: number) { super(`leaderboard request ${status}`); }
}

/**
 * The public leaderboard for the signed-in account: a guest gets `signin` without a request; a 401 also reads as
 * `signin`. A reply that arrives after an identity change (`connect`) is dropped. A refresh keeps the last reply
 * visible while it is in flight. A background refresh skips while a read is in flight, never shows `loading`, and on
 * failure keeps the last board as it was (#1414).
 */
export function createLeaderboard(deps: LeaderboardDeps): LeaderboardService {
  let generation = 0;
  let status: LeaderboardView['status'] = 'signin';
  let reply: LeaderboardReply | null = null;
  /** The generation of the read in flight; a newer generation (identity change, sign-out, foreground refresh) supersedes it. */
  let reading: number | null = null;

  const set = (s: LeaderboardView['status'], r: LeaderboardReply | null): void => { status = s; reply = r; deps.changed(); };

  async function read(device: string, origin: string): Promise<LeaderboardReply> {
    const body = await requestDeadline(async signal => {
      const res = await deps.fetch(`${origin}${ROUTES.leaderboard.path}`, {
        method: ROUTES.leaderboard.method, credentials: 'same-origin', cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${device}` },
      });
      if (!res.ok) throw new LeaderboardRequestError(res.status);
      return await res.json() as unknown;
    }, 15_000);
    if (!ROUTES.leaderboard.res(body)) throw new Error('invalid leaderboard reply');
    return body;
  }

  return {
    view: () => deps.origin === null ? { status: 'off', reply: null } : { status, reply },
    async refresh(opts) {
      const origin = deps.origin, device = deps.deviceToken(), background = opts?.background === true;
      if (origin === null || (background && reading === generation)) return;
      const gen = ++generation;
      if (!device || !deps.session()) { set('signin', null); return; }
      if (!background) set('loading', reply);
      reading = gen;
      try {
        const r = await read(device, origin);
        if (gen === generation) set('ready', r);
      } catch (e) {
        if (gen !== generation) return;
        if (e instanceof LeaderboardRequestError && e.status === 401) set('signin', null);
        else if (!background || reply === null) set('error', reply);
      } finally {
        if (reading === gen) reading = null;
      }
    },
    connect(session) {
      generation++;
      set(session ? 'loading' : 'signin', null);
    },
  };
}
