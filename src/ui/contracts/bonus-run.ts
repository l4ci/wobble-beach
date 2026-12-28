import type { RunBonusId } from '../../config/run-bonuses';
import type { ColorName } from '../../data/colors';
import type { SkinRef } from '../../config/types';

export interface RunRivalView { readonly name: string; readonly skin: SkinRef; readonly color: ColorName }
/** What the Bonus Run screen (#2976) shows now. `score` has the player first. */
export type RunView =
  /** No run yet; the first ten rivals of the next one. */
  | { readonly kind: 'start'; readonly rivals: readonly RunRivalView[]; /** Most wins in one run so far. */ readonly best: number }
  | { readonly kind: 'cards'; readonly beaten: string; readonly score: string; readonly next: string; readonly offer: readonly RunBonusId[]; readonly picks: readonly RunBonusId[] }
  /** A match is due: left before it counted, or played again with the Second Chance (`again`). */
  | { readonly kind: 'due'; readonly again: string | null; readonly next: RunRivalView; readonly picks: readonly RunBonusId[] }
  | { readonly kind: 'result'; readonly wins: number; readonly beaten: readonly RunRivalView[]; readonly last: RunRivalView; readonly gaveUp: boolean; readonly best: number; readonly newBest: boolean; readonly score: string; readonly picks: readonly RunBonusId[] };

/** How the match of the run was left; the player's points first. */
export interface RunMatchEnd { readonly end: 'won' | 'lost' | 'gaveUp' | 'left'; readonly score: readonly [number, number] }

/** The course of the run, in its own chunk. */
export interface BonusRunCourse {
  view(): RunView;
  /** A new run, from its first match. */
  start(): void;
  take(id: RunBonusId): void;
  /** Starts the match that is due. */
  play(): void;
  /** The match that runs now, for the strip beside the court. */
  match(): { step: number; picks: readonly RunBonusId[] };
  /** The match was left. True when the next one starts at once, because no bonus is left to choose. */
  left(end: RunMatchEnd): boolean;
}
export interface BonusRunPorts {
  /** Loads the course; the screen waits for it. */
  load(): Promise<void>;
  course?: BonusRunCourse;
  /** A match of a run is on the court: it has no result board of its own. */
  playing(): boolean;
}
