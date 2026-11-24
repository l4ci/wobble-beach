import type { AppState } from '../game/state';
import type * as Game from '../game/session';
import type { SessionDeps } from '../game/session';
import type { GameMode } from '../config/rules';
import { ruleInputs } from '../game/match-rules';
import { effectiveBotLevel } from '../game/weekly-event';
import type { LocalTickets } from './local-tickets';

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
  /** Server tickets for local bot matches (#1346). Absent: every start is synchronous, as without an account. */
  tickets?: LocalTickets;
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
  /**
   * A bot match start that takes a server ticket first. The caller has checked `wanted('bot')`. The ticket is asked for the
   * rules and scene frame of now; the start runs when it answers (or the deadline passed) if nothing else changed meanwhile.
   * Further starts are ignored while one waits. No ticket: the same start, on `deps.rng`.
   */
  let waiting = false, epoch = 0;
  const wantsTicket = (): boolean => !!d.tickets && app.session.mode === 'bot' && !app.session.attract && d.tickets.wanted('bot');
  const askOf = () => { const s = app.session; return { rules: ruleInputs(s), level: effectiveBotLevel(s), initialFrame: s.match.frame, profileId: d.deps().profileOf(0)?.id ?? null }; };
  function startWithTicket(start: (deps: SessionDeps) => void, after: () => void): void {
    const tickets = d.tickets!, s = app.session;
    waiting = true;
    const ask = askOf(), seen = { epoch, identity: s.matchIdentity, phase: s.match.phase, mode: s.mode };
    void tickets.issue(ask).then(ticket => {
      waiting = false;
      // Something else started, left or changed the match while the ticket was on its way: that decision stands, the ticket expires.
      if (epoch !== seen.epoch || s.matchIdentity !== seen.identity || s.match.phase !== seen.phase || s.mode !== seen.mode) return;
      const now = askOf();
      const same = JSON.stringify([now.rules, now.level]) === JSON.stringify([ask.rules, ask.level]);
      tracked(() => start(ticket && same ? { ...d.deps(), ticket } : d.deps())); after();
    });
  }
  return {
    newGame(): boolean { if (d.beforeNewMatch?.() === false) return false; const started = tracked(() => game.newGame(app, d.deps())); announce(); return started; },
    pauseGame(reason?: Parameters<SessionOps['pauseGame']>[2]): void { game.pauseGame(app, d.deps(), reason); announce(); },
    resumeGame(): void { game.resumeGame(app, d.deps()); announce(); },
    startOrRestart(): void {
      if (waiting) return;
      if (app.session.match.phase === 'over' && d.beforeNewMatch?.() === false) return;
      if (app.session.match.phase === 'over' && wantsTicket()) { startWithTicket(deps => game.startOrRestart(app, deps), announce); return; }
      tracked(() => game.startOrRestart(app, d.deps())); announce();
    },
    startMatch(): void {
      if (waiting) return;
      if (app.session.match.phase !== 'paused' && d.beforeNewMatch?.() === false) return;
      if (app.session.match.phase !== 'paused' && wantsTicket()) { startWithTicket(deps => game.startMatch(app, deps), () => announce(false)); return; }
      tracked(() => game.startMatch(app, d.deps())); announce(false);
    },
    showTournament(): void { epoch++; d.rerollAfterQuit(); game.showTournament(app, d.deps()); announce(); },
    toMainMenu(): void { epoch++; d.rerollAfterQuit(); game.toMainMenu(app, d.deps()); d.afterMainMenu(); },
    leaveTournament(): void { epoch++; game.toMainMenu(app, d.deps()); },
    /** A step outside `game/` (online match opened, link state changed, start screen opened) changed what the URL should say. */
    announce(): void { announce(); },
  };
}
