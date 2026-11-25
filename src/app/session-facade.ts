import type { AppState } from '../game/state';
import type * as Game from '../game/session';
import type { SessionDeps } from '../game/session';
import type { GameMode } from '../config/rules';
import { ruleInputs } from '../game/match-rules';
import { effectiveBotLevel } from '../game/weekly-event';
import { isTicketMode } from '../game/session';
import type { Profile } from '../config/types';
import type { Side } from '../sim/types';
import type { LocalTickets, LocalTicketRequest } from './local-tickets';

/** The slice of url-navigation that session changes need. */
export interface NavigationSink { changed(replace?: boolean): void }

export type SessionOps = Pick<typeof Game, 'newGame' | 'pauseGame' | 'resumeGame' | 'startOrRestart' | 'startMatch' | 'toMainMenu' | 'showTournament'>;

/**
 * The one way the host changes the session (new game, pause, match start, tournament plan). Every change tells
 * URL navigation exactly once, so a caller cannot skip the URL sync by reaching for `game/session` directly.
 * A match start pushes a history entry; every other change replaces the current one. Leaving to the main menu
 * is not announced here: it goes through the router, whose `onShow` schedules the URL write.
 */
export function createSessionFacade(d: { app: AppState; deps(): SessionDeps; navigation(): NavigationSink; game: SessionOps;
  /** Main-Branch-Verhalten (#577): vor dem Verlassen eines laufenden Matches die nächste Random-Wahl ziehen. */
  rerollAfterQuit(): void;
  /** Nach dem Hauptmenü: Menü-Blob in der Farbe der nächsten Wahl zeigen. */
  afterMainMenu(): void;
  /** Funnel signal, once per match that really started (also a rematch). A resume or a refused start reports nothing. */
  matchStarted?(mode: GameMode): void;
  /** Admission for a fresh match (for example, an expired event needs new consent). Never gates a resume. */
  beforeNewMatch?(): boolean;
  /** Server tickets for local bot, 2p and tournament matches (#1346). Absent: every start is synchronous, as without an account. */
  tickets?: LocalTickets;
  /**
   * The profile on a side for a ticket request. In a tournament it is the one of the upcoming bracket match (`tour.cur` still
   * names the last match before the next one starts); absent: `deps().profileOf`.
   */
  seatProfile?(side: Side): Profile | null;
  /** A fresh match in a ticket mode started without a ticket while the last attempt to get one failed for being offline. */
  offlineStart?(): void;
}) {
  const { app, game } = d;
  const announce = (replace = true): void => d.navigation().changed(replace);
  /** `game/session` bumps `matchIdentity` for every new match; a resume, an input conflict or an online no-op leaves it. */
  const tracked = <T>(run: () => T): T => {
    const before = app.session.matchIdentity;
    const result = run();
    if (app.session.matchIdentity !== before) d.matchStarted?.(app.session.mode);
    return result;
  };
  /** The ticket request of the match the session would start now, or null when none is wanted: no ticket mode, the attract match, guests only. */
  const ticketRequest = (): LocalTicketRequest | null => {
    const s = app.session, mode = s.mode;
    if (!isTicketMode(mode) || s.attract) return null;
    const seat = (i: Side): string | null => (d.seatProfile ? d.seatProfile(i) : d.deps().profileOf(i))?.id ?? null;
    const profiles: LocalTicketRequest['profiles'] = mode === 'bot' ? [seat(0), null] : [seat(0), seat(1)];
    // a local match needs a profile on a side, and the server takes no profile twice
    if (mode !== 'bot' && ((profiles[0] === null && profiles[1] === null) || profiles[0] === profiles[1])) return null;
    if (mode !== 'tournament') return { mode, rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profiles };
    // a tournament match belongs to the server bracket of its run (#1497); without one it asks for nothing
    const bracketId = s.tour.bracketId;
    return bracketId === undefined ? null : { mode, rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profiles, bracketId };
  };
  /**
   * A signed-in match start in a ticket mode takes the server ticket an earlier request fetched, if one fits, and a bot or 2p
   * start asks for the next one in the background (`LocalTickets.take`). It never waits: without a ticket the start is the same,
   * on `deps.rng`. A start that gets none while the last attempt failed for being offline says so (`offlineStart`).
   */
  const startDeps = (): SessionDeps => {
    const base = d.deps(), req = d.tickets ? ticketRequest() : null;
    if (!d.tickets || !req) return base;
    const ticket = d.tickets.wanted(req.mode) ? d.tickets.take(req) : null;
    if (!ticket && d.tickets.offline()) d.offlineStart?.();
    return ticket ? { ...base, ticket } : base;
  };
  /** The bracket of this run (`tour.order` is rebuilt by every run) being opened right now, so a second look does not ask again. */
  let opening: unknown = null;
  /**
   * The next tournament match is known and shown: fetch its ticket now, so the start takes it without waiting. A run without a
   * server bracket opens one first (#1497, never waited for) and keeps it only if that run is still the running one when the
   * reply arrives; then the first ticket is primed. Without the bracket the run plays unverified, as without an account.
   */
  const primeTournament = (): void => {
    if (!d.tickets || app.session.mode !== 'tournament' || !d.tickets.wanted('tournament')) return;
    const tour = app.session.tour;
    if (tour.bracketId === undefined) {
      if (tour.stage !== 'running' || opening === tour.order) return;
      const run = tour.order, tickets = d.tickets;
      opening = run;
      void tickets.openBracket(tour.format, tour.players.length).then(id => {
        if (opening === run) opening = null;
        if (id === null || app.session.tour !== tour || tour.order !== run || tour.bracketId !== undefined) return;
        tour.bracketId = id;
        primeTournament();
      });
      return;
    }
    const req = ticketRequest();
    if (req) d.tickets.prime(req);
  };
  return {
    newGame(): boolean { if (d.beforeNewMatch?.() === false) return false; const started = tracked(() => game.newGame(app, startDeps())); announce(); return started; },
    pauseGame(reason?: Parameters<SessionOps['pauseGame']>[2]): void { game.pauseGame(app, d.deps(), reason); announce(); },
    resumeGame(): void { game.resumeGame(app, d.deps()); announce(); },
    startOrRestart(): void {
      const over = app.session.match.phase === 'over';
      if (over && d.beforeNewMatch?.() === false) return;
      tracked(() => game.startOrRestart(app, over && app.session.mode !== 'tournament' ? startDeps() : d.deps())); announce();
    },
    startMatch(): void {
      const fresh = app.session.match.phase !== 'paused';
      if (fresh && d.beforeNewMatch?.() === false) return;
      tracked(() => game.startMatch(app, fresh ? startDeps() : d.deps())); announce(false);
    },
    showTournament(): void { d.rerollAfterQuit(); game.showTournament(app, d.deps()); primeTournament(); announce(); },
    toMainMenu(): void { d.rerollAfterQuit(); game.toMainMenu(app, d.deps()); d.afterMainMenu(); },
    leaveTournament(): void { game.toMainMenu(app, d.deps()); },
    /** A step outside `game/` (online match opened, link state changed, start screen opened) changed what the URL should say. */
    announce(): void { announce(); },
  };
}
