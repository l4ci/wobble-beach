import type { AppState } from '../game/state';
import type * as Game from '../game/session';
import type { SessionDeps } from '../game/session';
import type { GameMode } from '../config/rules';
import { ruleInputs } from '../game/match-rules';
import { effectiveBotLevel } from '../game/weekly-event';
import { isTicketMode, type MatchTicketGrant } from '../game/session';
import type { Profile } from '../config/types';
import type { Side } from '../sim/types';
import { LOCAL_TICKET_DEADLINE_MS, type LocalTickets, type LocalTicketRequest } from './local-tickets';
import type { SeatTimers } from './online/match-ticket';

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
  /**
   * A fresh match in a ticket mode started without a ticket while the last attempt to get one failed for being offline, or while
   * the economy is live for a seated profile (`live`): the match pays nothing.
   */
  offlineStart?(): void;
  /** The server's economy is live for a profile seated in the match that would start now (#1540). Absent: never. */
  live?(): boolean;
  /** A live start waits for its ticket (true) or stopped waiting (false); the host blocks input meanwhile (#1540). */
  startWait?(waiting: boolean): void;
  /** The deadline timer of that wait; absent: `setTimeout`. */
  timers?: Pick<SeatTimers, 'set'>;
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
  /** The ticket at hand for the match the session would start now (`LocalTickets.take`, which also asks for the next one), or null. */
  const takeTicket = (): MatchTicketGrant | null => {
    const req = d.tickets ? ticketRequest() : null;
    return d.tickets && req && d.tickets.wanted(req.mode) ? d.tickets.take(req) : null;
  };
  /** The start's deps with `ticket`. A ticket-mode start without one says it pays nothing when offline or live (`offlineStart`). */
  const depsWith = (ticket: MatchTicketGrant | null): SessionDeps => {
    const base = d.deps(), s = app.session;
    if (ticket) return { ...base, ticket };
    if (d.tickets && isTicketMode(s.mode) && !s.attract && ((d.tickets.offline() && ticketRequest() !== null) || d.live?.())) d.offlineStart?.();
    return base;
  };
  /** What a waiting start must find unchanged to go ahead: no other match opened and no other phase was entered meanwhile. */
  const sessionKey = (): string => { const s = app.session; return `${s.mode}|${s.match.phase}|${s.matchIdentity}|${s.attract}`; };
  /** The live start waiting for its ticket, or null. A second start during the wait starts nothing; any other change cancels it. */
  let waiting: object | null = null;
  const endWait = (): void => { if (waiting === null) return; waiting = null; d.startWait?.(false); };
  const deadline = (): Promise<void> => new Promise(resolve => {
    if (d.timers) d.timers.set(resolve, LOCAL_TICKET_DEADLINE_MS); else setTimeout(resolve, LOCAL_TICKET_DEADLINE_MS);
  });
  /**
   * A signed-in match start in a ticket mode takes the server ticket an earlier request fetched, if one fits, and a bot or 2p
   * start asks for the next one in the background (`LocalTickets.take`). Without a fitting ticket the start is the same, on
   * `deps.rng`, and does not wait, except while the economy is live for a seated profile (#1540): then it waits for the ticket
   * request in flight (a tournament asks now), never longer than `LOCAL_TICKET_DEADLINE_MS`, and takes what arrived. A reply
   * after the deadline is dropped by `LocalTickets` and never used for this match.
   */
  const start = (run: (deps: SessionDeps) => void): void => {
    if (waiting !== null) return;
    const ticket = takeTicket(), s = app.session, tickets = d.tickets;
    // only a live start in a ticket mode waits; a request in flight for another start (the rematch's) never holds up a bots or online one
    const wait = !ticket && !!tickets && isTicketMode(s.mode) && !s.attract && !!d.live?.();
    const req = wait ? ticketRequest() : null;
    if (tickets && req?.mode === 'tournament' && tickets.wanted('tournament')) tickets.prime(req);   // a tournament take asks for nothing itself
    const pending = wait ? tickets!.pending() : null;
    if (!pending) { run(depsWith(ticket)); return; }
    const token = {}, before = sessionKey();
    waiting = token; d.startWait?.(true);
    const finish = (): void => {
      if (waiting !== token) return;   // cancelled meanwhile
      endWait();
      if (sessionKey() !== before) return;   // the session moved on (an online match opened): this start is void
      run(depsWith(takeTicket()));
    };
    // a rejection (none is expected: requests catch their errors) still ends the wait and starts without a ticket
    void Promise.race([pending, deadline()]).then(finish, finish);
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
    /** True when the match started now; false when it was refused, or waits for its ticket and starts later (#1540). */
    newGame(): boolean {
      if (waiting !== null || d.beforeNewMatch?.() === false) return false;
      let started = false;
      start(deps => { started = tracked(() => game.newGame(app, deps)); announce(); });
      return started;
    },
    pauseGame(reason?: Parameters<SessionOps['pauseGame']>[2]): void { endWait(); game.pauseGame(app, d.deps(), reason); announce(); },
    resumeGame(): void { endWait(); game.resumeGame(app, d.deps()); announce(); },
    startOrRestart(): void {
      if (waiting !== null) return;
      const over = app.session.match.phase === 'over';
      if (over && d.beforeNewMatch?.() === false) return;
      if (over && app.session.mode !== 'tournament') start(deps => { tracked(() => game.startOrRestart(app, deps)); announce(); });
      else { tracked(() => game.startOrRestart(app, d.deps())); announce(); }
    },
    startMatch(): void {
      if (waiting !== null) return;
      const fresh = app.session.match.phase !== 'paused';
      if (fresh && d.beforeNewMatch?.() === false) return;
      if (fresh) start(deps => { tracked(() => game.startMatch(app, deps)); announce(false); });
      else { tracked(() => game.startMatch(app, d.deps())); announce(false); }
    },
    showTournament(): void { endWait(); d.rerollAfterQuit(); game.showTournament(app, d.deps()); primeTournament(); announce(); },
    toMainMenu(): void { endWait(); d.rerollAfterQuit(); game.toMainMenu(app, d.deps()); d.afterMainMenu(); },
    leaveTournament(): void { endWait(); game.toMainMenu(app, d.deps()); },
    /** True while a live start waits for its ticket (#1540): the host ignores menu input that bypasses the wait layer. */
    starting(): boolean { return waiting !== null; },
    /** Drops a waiting start: nothing starts when its ticket arrives (browser back, #1540). */
    cancelStart(): void { endWait(); },
    /** A step outside `game/` (online match opened, link state changed, start screen opened) changed what the URL should say. */
    announce(): void { announce(); },
  };
}
