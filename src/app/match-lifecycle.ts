import type { GameMode } from '../config/rules';
import type { Side } from '../sim/types';

/**
 * How a match started. `new` and `rematch` are a player's action in any mode (an online rematch is a new handshake, `new`).
 * `auto` is the automatic bot-vs-bot restart; `attract` is the onboarding scenery match (#1240) and its restarts.
 * `resume` is a bot match continued after a reload (#2407): it was counted as played when it began, so only the parts a running match needs run again.
 */
export type MatchStartKind = 'new' | 'rematch' | 'auto' | 'attract' | 'resume';

/** What the host does around a match; the lifecycle decides which of them run and in which order. */
export interface MatchLifecyclePorts {
  /** Device play history: one more started match. */
  recordPlay(): void;
  /** Quests capture the match they count on. */
  startQuests(): void;
  /** Funnel signals (#948). */
  visitStart(mode: GameMode): void;
  visitEnd(mode: GameMode): void;
  /** The host part of game over (replay, awards, records). */
  finish(winner: Side): void;
  /** Draws the next Random pick (#577), so the next round, rematch and menu use it. */
  rerollPicks(kinds: ('ball' | 'color')[], opts: { matchOver: true }): void;
  releasePointer(): void;
  /** Whether the match on court is a trial of the admin (#3065): the statistics never hear of it. */
  trial(): boolean;
  /** A match started, in any mode: the bar of a trial shows for a trial and goes for every other match. */
  trialChanged(): void;
  /** The question for a rating (#3096): a player's match was played to its end, or a match starts and the question goes. */
  askRating(): void;
  dropRating(): void;
}

export interface MatchLifecycle {
  started(mode: GameMode, how: MatchStartKind): void;
  ended(winner: Side, mode: GameMode): void;
  /** A local match was given up (#2410): settled by the session already, so only the report and the reset of the next picks remain. */
  givenUp(mode: GameMode): void;
}

/** The one owner of "a match started" and "a match ended" for every mode (#2095); wiring only supplies the ports. */
export function createMatchLifecycle(p: MatchLifecyclePorts): MatchLifecycle {
  return {
    started(mode, how) {
      p.trialChanged();
      p.dropRating();
      if (how === 'attract') return;   // scenery: no play, no quest, no visit
      if (how !== 'resume' && !p.trial()) p.recordPlay();
      p.startQuests();
      if (how !== 'auto' && !p.trial()) p.visitStart(mode);   // the automatic bot-vs-bot restart is not a visitor action (#948)
    },
    ended(winner, mode) {
      p.finish(winner);
      if (mode === 'bots') return;   // bot vs bot (attract included) restarts itself: no report, no reroll
      if (!p.trial()) { p.visitEnd(mode); p.askRating(); }
      p.rerollPicks(['ball', 'color'], { matchOver: true });
      p.releasePointer();
    },
    givenUp(mode) {
      if (!p.trial()) p.visitEnd(mode);
      p.rerollPicks(['ball', 'color'], { matchOver: true });
      p.releasePointer();
    },
  };
}
