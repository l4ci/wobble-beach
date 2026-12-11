import type { LeaderboardReply } from '@wobble/shared/protocol';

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
}
