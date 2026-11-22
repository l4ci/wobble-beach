import type { AccountSession } from '../ui/contracts/account';
import type { LeaderboardUi, LeaderboardView } from '../ui/contracts/leaderboard';
import { LEADERBOARD_ROUTE, isLeaderboardReply, type LeaderboardReply } from '../ui/contracts/leaderboard-wire';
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
 * visible while it is in flight.
 */
export function createLeaderboard(deps: LeaderboardDeps): LeaderboardService {
  let generation = 0;
  let status: LeaderboardView['status'] = 'signin';
  let reply: LeaderboardReply | null = null;

  const set = (s: LeaderboardView['status'], r: LeaderboardReply | null): void => { status = s; reply = r; deps.changed(); };

  async function read(device: string, origin: string): Promise<LeaderboardReply> {
    const body = await requestDeadline(async signal => {
      const res = await deps.fetch(`${origin}${LEADERBOARD_ROUTE.path}`, {
        method: LEADERBOARD_ROUTE.method, credentials: 'same-origin', cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${device}` },
      });
      if (!res.ok) throw new LeaderboardRequestError(res.status);
      return await res.json() as unknown;
    }, 15_000);
    if (!isLeaderboardReply(body)) throw new Error('invalid leaderboard reply');
    return body;
  }

  return {
    view: () => deps.origin === null ? { status: 'off', reply: null } : { status, reply },
    async refresh() {
      const origin = deps.origin, device = deps.deviceToken();
      if (origin === null) return;
      const gen = ++generation;
      if (!device || !deps.session()) { set('signin', null); return; }
      set('loading', reply);
      try {
        const r = await read(device, origin);
        if (gen === generation) set('ready', r);
      } catch (e) {
        if (gen !== generation) return;
        if (e instanceof LeaderboardRequestError && e.status === 401) set('signin', null);
        else set('error', reply);
      }
    },
    connect(session) {
      generation++;
      set(session ? 'loading' : 'signin', null);
    },
  };
}
