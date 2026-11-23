import type { LeaderboardReply } from '@wobble/shared/protocol';

/** The public leaderboard as the leaderboard screen and the profile header show it. */
export interface LeaderboardView {
  /** `off`: no account API configured; `signin`: guest or the session was refused; `loading`: a read is in flight; `error`: the last read failed. */
  readonly status: 'off' | 'signin' | 'loading' | 'ready' | 'error';
  readonly reply: LeaderboardReply | null;
}
export interface LeaderboardUi {
  view(): LeaderboardView;
  refresh(): Promise<void>;
}
