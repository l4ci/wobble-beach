import type { AppState } from '../game/state';
import type * as Game from '../game/session';
import type { SessionDeps } from '../game/session';

/** The slice of url-navigation that session changes need. */
export interface NavigationSink { changed(replace?: boolean): void }

export type SessionOps = Pick<typeof Game, 'newGame' | 'pauseGame' | 'resumeGame' | 'startOrRestart' | 'startMatch' | 'toMainMenu' | 'showTournament' | 'leaveTournament'>;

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
}) {
  const { app, game } = d;
  const announce = (replace = true): void => d.navigation().changed(replace);
  return {
    newGame(): boolean { const started = game.newGame(app, d.deps()); announce(); return started; },
    pauseGame(reason?: Parameters<SessionOps['pauseGame']>[2]): void { game.pauseGame(app, d.deps(), reason); announce(); },
    resumeGame(): void { game.resumeGame(app, d.deps()); announce(); },
    startOrRestart(): void { game.startOrRestart(app, d.deps()); announce(); },
    startMatch(): void { game.startMatch(app, d.deps()); announce(false); },
    showTournament(): void { d.rerollAfterQuit(); game.showTournament(app, d.deps()); announce(); },
    toMainMenu(): void { d.rerollAfterQuit(); game.toMainMenu(app, d.deps()); d.afterMainMenu(); },
    leaveTournament(): void { game.leaveTournament(app, d.deps()); },
    /** A step outside `game/` (online match opened, link state changed, start screen opened) changed what the URL should say. */
    announce(): void { announce(); },
  };
}
