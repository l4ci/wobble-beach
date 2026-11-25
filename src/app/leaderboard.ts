import type { AccountSession } from '../ui/contracts/account';
import type { LeaderboardScreenState, LeaderboardUi, LeaderboardView } from '../ui/contracts/leaderboard';
import { ROUTES, type LeaderboardReply } from '@wobble/shared/protocol';
import { requestDeadline } from './request-deadline';

export interface LeaderboardDeps {
  /** Account API origin; null when no account API is configured (`off`). */
  origin: string | null;
  fetch: typeof fetch;
  deviceToken(): string | null;
  session(): AccountSession | null;
  changed(): void;
  /** Page visibility: read on every reload, and `onVisibilityChange` calls back on each change. */
  pageHidden(): boolean;
  onVisibilityChange(fn: () => void): void;
  /** The reload clock; the app passes the window timers, a test fake ones. */
  setInterval(fn: () => void, ms: number): ReturnType<typeof setInterval>;
  clearInterval(id: ReturnType<typeof setInterval> | undefined): void;
}
export interface LeaderboardService extends LeaderboardUi {
  /** Resets everything on an identity change. */
  connect(session: AccountSession | null): void;
}
/**
 * An open, visible leaderboard reloads itself this often (#1414). With the server's 30 s ranking cache (`LEADERBOARD_CACHE_MS`)
 * a verified result shows within 60 s (#1470); a test holds the sum.
 */
export const LEADERBOARD_RELOAD_MS = 30_000;

class LeaderboardRequestError extends Error {
  constructor(readonly status: number) { super(`leaderboard request ${status}`); }
}

/**
 * The public leaderboard for the signed-in account: a guest gets `signin` without a request; a 401 also reads as
 * `signin`. A reply that arrives after an identity change (`connect`) is dropped. A refresh keeps the last reply
 * visible while it is in flight. A background refresh skips while a read is in flight, never shows `loading`, and on
 * failure keeps the last board as it was (#1414).
 *
 * The open screen's reload lives here too (#1438): every `LEADERBOARD_RELOAD_MS` while the screen is open and the page visible,
 * skipped while the screen is covered. A tick or a visibility change that finds the screen closed or the page hidden ends it;
 * a page that shows again with the screen open reloads at once and starts the interval over.
 */
export function createLeaderboard(deps: LeaderboardDeps): LeaderboardService {
  let generation = 0;
  let status: LeaderboardView['status'] = 'signin';
  let reply: LeaderboardReply | null = null;
  /** The generation of the read in flight; a newer generation (identity change, sign-out, foreground refresh) supersedes it. */
  let reading: number | null = null;

  const set = (s: LeaderboardView['status'], r: LeaderboardReply | null): void => { status = s; reply = r; deps.changed(); };
  /** The open screen's state, or null while none is open. */
  let screen: (() => LeaderboardScreenState) | null = null;
  let reloader: ReturnType<typeof setInterval> | undefined;
  const live = (): boolean => screen !== null && screen() !== 'closed' && !deps.pageHidden();
  const reload = (): void => { if (screen?.() === 'shown') void svc.refresh({ background: true }); };
  const stopReload = (): void => { deps.clearInterval(reloader); reloader = undefined; };
  function startReload(): void {
    stopReload();
    if (deps.origin !== null) reloader = deps.setInterval(() => { if (live()) reload(); else stopReload(); }, LEADERBOARD_RELOAD_MS);
  }
  deps.onVisibilityChange(() => {
    if (!live()) { stopReload(); return; }
    reload(); startReload();
  });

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

  const svc: LeaderboardService = {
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
    open(state) {
      screen = state;
      void svc.refresh();
      startReload();
    },
    close() {
      screen = null;
      stopReload();
    },
  };
  return svc;
}
