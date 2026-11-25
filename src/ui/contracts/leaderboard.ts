import type { LeaderboardReply } from '@wobble/shared/protocol';

/** The public leaderboard as the leaderboard screen and the profile header show it. */
export interface LeaderboardView {
  /** `off`: no account API configured; `signin`: guest or the session was refused; `loading`: a read is in flight; `error`: the last read failed. */
  readonly status: 'off' | 'signin' | 'loading' | 'ready' | 'error';
  readonly reply: LeaderboardReply | null;
}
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
}
