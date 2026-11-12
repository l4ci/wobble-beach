import type { Side } from '../sim/types';

/** What the host does when a game ends (#577): finish the match, then draw the next Random pick so the next round, rematch and menu use it. Not for bot vs bot. */
export function createGameOverHandler(d: { finish(winner: Side): void; mode(): string; rerollPicks(): void; releasePointerLock(): void;
  /** Funnel signal, once per ended match. Bot vs bot restarts itself, so it reports nothing. */
  matchEnded?(mode: string): void }): (winner: Side) => void {
  return winner => {
    d.finish(winner);
    if (d.mode() === 'bots') return;
    d.matchEnded?.(d.mode());
    d.rerollPicks();
    d.releasePointerLock();
  };
}
