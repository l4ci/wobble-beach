import type { RunNow } from './bonus-run';

/** What the "match in progress" notice shows (#2407). `expired`: the time ran out; taking the result ends the match as a give-up. */
export interface OpenMatchView {
  state: 'open' | 'expired';
  opponent: string;
  /** Sets and points at the stored tick, the player's side first. */
  sets: readonly [number, number];
  score: readonly [number, number];
  /** When the player can no longer continue (ms since the epoch). */
  expiresAt: number;
  /** Which match of a Bonus Run it is (#2976); absent for any other match. */
  run?: number;
}

/**
 * An online match of a page that was closed or crashed (#2964), the player's side first. `away`: the other player still waits;
 * `joining`: this page looks for them; `over`: the time is over.
 */
export type OnlineReturnState = { opponent: string; sets: readonly [number, number]; score: readonly [number, number]; /** It belongs to a tournament between devices. */ cup?: boolean } & (
  | { state: 'away'; seconds: number; /** Leaving now counts as a loss. */ counts: boolean }
  | { state: 'joining' }
  | { state: 'over'; /** How it ended for this player; `unknown`: nobody can say it here. */ end: 'lost' | 'won' | 'void' | 'unknown' });

/** `sure`: what giving up means. */
export interface OnlineReturnTexts { title: string; line: string; go: string; sure?: string }
export type OnlineReturnView = OnlineReturnState & { texts: OnlineReturnTexts };
/** `dismiss` gives the match up, or puts the card of an ended one away. */
export interface OnlineReturnUi { view(): OnlineReturnView | null; go(): void; dismiss(): void }

/** The open bot match of the shown profile: the app owns the store, the clock and the rebuild. */
export interface OpenMatchPorts {
  /** Null while the shown profile has no open match. */
  view(): OpenMatchView | null;
  now(): number;
  /** Continues the match on the pause screen; for an expired one it ends it as a give-up and shows the result. */
  continue(): void;
  /** Ends the match as a give-up with the score it had (the notice asked for a confirmation first). */
  giveUp(): void;
  /** The Bonus Run that goes on (#2976); the card shows it while no match is open. `stop` ends it (the notice asked first). */
  run?: { view(): RunNow | null; go(): void; stop(): void };
  /** The online match of a closed page; it comes before a bot match. */
  online?(): OnlineReturnUi | null;
}
