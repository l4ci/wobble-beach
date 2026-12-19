/** What the "match in progress" notice shows (#2407). `expired`: the time ran out; taking the result ends the match as a give-up. */
export interface OpenMatchView {
  state: 'open' | 'expired';
  opponent: string;
  /** Sets and points at the stored tick, the player's side first. */
  sets: readonly [number, number];
  score: readonly [number, number];
  /** When the player can no longer continue (ms since the epoch). */
  expiresAt: number;
}

/** The open bot match of the shown profile: the app owns the store, the clock and the rebuild. */
export interface OpenMatchPorts {
  /** Null while the shown profile has no open match. */
  view(): OpenMatchView | null;
  now(): number;
  /** Continues the match on the pause screen; for an expired one it ends it as a give-up and shows the result. */
  continue(): void;
  /** Ends the match as a give-up with the score it had (the notice asked for a confirmation first). */
  giveUp(): void;
}
