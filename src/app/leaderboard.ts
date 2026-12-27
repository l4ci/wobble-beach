import type { AccountSession } from '../ui/contracts/account';
import type { LeaderboardScope, LeaderboardScreenState, LeaderboardUi, LeaderboardView } from '../ui/contracts/leaderboard';
import { ROUTES, readLeaderboardReply, type LeaderboardReply, type RankedMode } from '@wobble/shared/protocol';
import type { AccountRequests } from './account-request';

export interface LeaderboardDeps {
  /** Sends the leaderboard read with the account's session and device secret; null when no account API is configured (`off`). */
  api: AccountRequests | null;
  /** The local profile's flag (`XX` without one): a guest reads the regional boards of this country (#2322). */
  country(): string;
  changed(): void;
  /** The ranked mode this device played last (#2926). */
  lastMode(): RankedMode | null;
  /** The injected clock (ms) for the Play menu's place throttle (#2588). */
  now(): number;
  /** `navigator.onLine`: false means the Play menu does not read. */
  online(): boolean;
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
/** The Play menu reads the player's own place at most this often per client (#2588); it matches the server's ranking cache. */
export const LEADERBOARD_PLACE_MS = 30_000;

/**
 * The public leaderboard. The signed-in account reads it with its own position; a guest (no session or no device secret) reads
 * the public board without credentials, with the regional boards of the local profile's country (#2322), and so does an account
 * whose session the server refused (401). A reply that arrives after an identity change (`connect`) is dropped. A refresh keeps the last reply
 * visible while it is in flight. A background refresh skips while a read is in flight, never shows `loading`, and on
 * failure keeps the last board as it was (#1414).
 *
 * The open screen's reload lives here too (#1438): every `LEADERBOARD_RELOAD_MS` while the screen is open and the page visible,
 * skipped while the screen is covered. A tick or a visibility change that finds the screen closed or the page hidden ends it;
 * a page that shows again with the screen open reloads at once and starts the interval over.
 */
export function createLeaderboard(deps: LeaderboardDeps): LeaderboardService {
  let generation = 0;
  let status: LeaderboardView['status'] = 'loading';
  let reply: LeaderboardReply | null = null;
  /** The generation of the read in flight; a newer generation (identity change, sign-out, foreground refresh) supersedes it. */
  let reading: number | null = null;
  /** The Play menu's place throttle (#2588): when the last menu read started, and whether a ranked result changed the rating since. */
  let placeReadAt: number | null = null;
  let placeStale = false;

  /** The selected board (#1699): session-local, Global after `connect`. */
  let selected: LeaderboardScope = 'global';
  const carries = (r: LeaderboardReply | null, s: LeaderboardScope): boolean => s === 'global' || !!r?.regional.some(b => b.scope === s);
  /** The mode chosen on the screen (#2926); null follows the mode played last. A board that was read stays for the way back. */
  let chosen: RankedMode | null = null;
  let boards: Partial<Record<RankedMode, LeaderboardReply>> = {};
  const mode = (): RankedMode => chosen ?? deps.lastMode() ?? 'classic';
  const set = (s: LeaderboardView['status'], r: LeaderboardReply | null): void => {
    status = s; reply = r;
    // A board that is gone (its region fell to the threshold) selects Global for good (AC-10); a returning board is not reselected.
    if (r !== null && !carries(r, selected)) selected = 'global';
    deps.changed();
  };
  /** The open screen's state, or null while none is open. */
  let screen: (() => LeaderboardScreenState) | null = null;
  let reloader: ReturnType<typeof setInterval> | undefined;
  const live = (): boolean => screen !== null && screen() !== 'closed' && !deps.pageHidden();
  const reload = (): void => { if (screen?.() === 'shown') void svc.refresh({ background: true }); };
  const stopReload = (): void => { deps.clearInterval(reloader); reloader = undefined; };
  function startReload(): void {
    stopReload();
    if (deps.api !== null) reloader = deps.setInterval(() => { if (live()) reload(); else stopReload(); }, LEADERBOARD_RELOAD_MS);
  }
  deps.onVisibilityChange(() => {
    if (!live()) { stopReload(); return; }
    reload(); startReload();
  });

  /** The board, or null for any failure (status, network, deadline, invalid reply). A guest or a refused session reads the public board. */
  async function read(api: AccountRequests): Promise<LeaderboardReply | null> {
    const turbo = mode() === 'turbo';   // Classic asks as before the modes; a server without them ignores the word
    const own = api.usable() ? await api.send(ROUTES.leaderboard, turbo ? { query: '?mode=turbo' } : {}) : null;
    const r = own === null || own.kind === 'unauthorized'
      ? await api.send(ROUTES.leaderboard, { auth: 'public', query: `?country=${encodeURIComponent(deps.country())}${turbo ? '&mode=turbo' : ''}` }) : own;
    return r.kind === 'ok' ? readLeaderboardReply(r.body) : null;
  }

  const svc: LeaderboardService = {
    view: () => deps.api === null ? { status: 'off', reply: null } : { status, reply },
    async refresh(opts) {
      const api = deps.api, background = opts?.background === true;
      if (api === null || (background && reading === generation)) return;
      const gen = ++generation;
      if (!background) set('loading', reply);
      reading = gen;
      try {
        const r = await read(api);
        if (gen !== generation) return;
        if (r?.mode) boards[r.mode] = r;
        if (r !== null) set('ready', r);
        // A failed background read keeps the board on screen, but another mode's board is none: the screen would wait for ever.
        else if (!background || reply === null || (reply.modes && reply.mode !== mode())) set('error', reply);
      } finally {
        if (reading === gen) reading = null;
      }
    },
    refreshPlace() {
      const api = deps.api;
      if (api === null || !api.usable() || !deps.online() || reading === generation) return;
      const now = deps.now();
      if (!placeStale && placeReadAt !== null && now - placeReadAt < LEADERBOARD_PLACE_MS) return;
      placeReadAt = now; placeStale = false;
      void svc.refresh({ background: true });   // keeps the last reply on failure; the next try waits for the window
    },
    rankedEnded() { placeStale = true; chosen = null; },
    connect() {
      placeReadAt = null; placeStale = false;
      generation++;
      selected = 'global'; chosen = null; boards = {};
      set('loading', null);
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
    scope: () => carries(reply, selected) ? selected : 'global',
    select(scope) {
      selected = carries(reply, scope) ? scope : 'global';
      deps.changed();
    },
    mode, lastMode: () => deps.lastMode(),
    selectMode(next) {
      chosen = next;
      const known = boards[next];
      if (known && reply?.modes) set('loading', { ...known, modes: reply.modes });   // the ranks of the tile and the profile stay the newest
      return svc.refresh();
    },
  };
  return svc;
}
