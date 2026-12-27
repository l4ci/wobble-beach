import type { LeaderboardReply, RankedMode } from '@wobble/shared/protocol';

/** The public leaderboard as the leaderboard screen and the profile header show it. */
export interface LeaderboardView {
  /**
   * `off`: no account API configured; `loading`: a read is in flight; `error`: the last read failed. A guest's board is `ready`
   * with the own state `guest` (#2322).
   */
  readonly status: 'off' | 'loading' | 'ready' | 'error';
  readonly reply: LeaderboardReply | null;
}
/** The board the screen shows (#1699): Global, or one of the regional boards the reply carries. */
export type LeaderboardScope = 'global' | 'continent' | 'country';
/** Where the open leaderboard screen is: `closed` ends its reload, `covered` (the menu is closed over it) skips one. */
export type LeaderboardScreenState = 'shown' | 'covered' | 'closed';
export interface LeaderboardUi {
  view(): LeaderboardView;
  /** Reads the board. `background`: an automatic reload that keeps the shown board while in flight and on failure. */
  refresh(opts?: { background?: boolean }): Promise<void>;
  /**
   * The Play menu was shown (#2588): reads the player's own place for the Ranked tile. Signed-in with an account service and online only;
   * at most one read per 30 s, no timer; a failed read keeps the last place. The leaderboard and profile paths (`refresh`) are untouched.
   */
  refreshPlace(): void;
  /** A ranked match changed the rating: the next `refreshPlace` reads even inside the 30 s window, once. */
  rankedEnded(): void;
  /**
   * The screen opened: reads the board and reloads it in the background while the screen is shown and the page visible (#1438).
   * `screen` is read on every reload; a screen that reports `closed` ends the reload as `close()` does.
   */
  open(screen: () => LeaderboardScreenState): void;
  /** The screen closed: ends the reload. */
  close(): void;
  /** The selected board; `global` whenever the shown reply carries no board of the selected scope (#1699 AC-10). */
  scope(): LeaderboardScope;
  /** Selects a board; a scope the shown reply does not carry selects Global. */
  select(scope: LeaderboardScope): void;
  /**
   * The ranked mode of the board to show (#2926): the chosen one, else the mode played last. The reply on screen may still be the other
   * mode's (`reply.mode`) while the read is in flight. A reply without `modes` knows Classic only.
   */
  mode(): RankedMode;
  /** Chooses the mode and reads its board; the selected region stays if the new board has it. */
  selectMode(mode: RankedMode): Promise<void>;
  /** The ranked mode this device played last, null before the first match. */
  lastMode(): RankedMode | null;
}
