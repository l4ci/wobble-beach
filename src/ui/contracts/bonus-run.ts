import type { RunBonusId, RunCard, RunChoice } from '../../config/run-bonuses';
import type { ColorName } from '../../data/colors';
import type { SkinRef } from '../../config/types';

export interface RunRivalView { readonly name: string; readonly skin: SkinRef; readonly color: ColorName }
/** What the Bonus Run screen (#2976) shows now. `score` has the player first. */
export type RunView =
  /** No run yet; the first ten rivals of the next one. */
  | { readonly kind: 'start'; readonly rivals: readonly RunRivalView[]; /** Most wins in one run so far. */ readonly best: number }
  | { readonly kind: 'cards'; readonly beaten: string; readonly score: string; readonly next: string; /** Bonuses, and gold or XP cards when too few are left (#3093). */ readonly offer: readonly RunChoice[]; readonly picks: readonly RunBonusId[] }
  /** A match is due and waits for its button: the next rival, a match that was left (`open`) or one played again with the Second Chance (`again`). */
  | { readonly kind: 'due'; readonly again: string | null; readonly open: boolean; readonly next: RunRivalView; readonly picks: readonly RunBonusId[]; /** Paid with this match. */ readonly card: RunCard | null }
  | { readonly kind: 'result'; readonly wins: number; readonly beaten: readonly RunRivalView[]; readonly last: RunRivalView; /** Who ended it: the rival, or the player in a match (`gaveUp`) or between two (`stopped`). */ readonly end: 'lost' | 'gaveUp' | 'stopped'; /** What all its matches paid. */ readonly gold: number; readonly xp: number; /** The part of it from gold and XP cards. */ readonly cards: { readonly gold: number; readonly xp: number }; /** The best before this run. */ readonly before: number; readonly best: number; readonly newBest: boolean; readonly score: string; readonly picks: readonly RunBonusId[] };

/** The course of the run, in its own chunk. */
export interface BonusRunCourse {
  view(): RunView;
  /** A new run, from its first match. */
  start(): void;
  /** Stores the choice; the next rival waits for `play`. */
  take(id: RunChoice): void;
  /** Starts the match that is due. */
  play(): void;
  /** The match that runs now, for the strip beside the court. */
  match(): { step: number; picks: readonly RunBonusId[] };
}
/** A run that goes on, for the home and the play screen: `choose` while a bonus waits, `step` the match after it. */
export interface RunNow { readonly wins: number; readonly step: number; readonly choose: boolean }
export interface BonusRunPorts {
  /** Loads the course; the screen waits for it. */
  load(): Promise<void>;
  course?: BonusRunCourse;
  /** The run that goes on; read without the course. */
  now(): RunNow | null;
  /** Opens the card. */
  open(): void;
  /** A match of a run is on the court: it has no result board of its own. */
  playing(): boolean;
}
