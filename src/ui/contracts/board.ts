/** The signed-in account's public leaderboard entry as the settings screen shows it. */
export interface BoardView {
  /** `off`: guest or the account collection is not in place yet (nothing is shown); `loading`: first read pending; `error`: the last request failed. */
  readonly status: 'off' | 'loading' | 'ready' | 'error';
  /** The server-owned "Hide me" flag; read from server replies only. */
  readonly hidden: boolean;
  /** The profile the board shows (the chosen one, else the active one); null when off or there is no profile. */
  readonly boardProfileId: string | null;
  /** A hidden/profile write is in flight. */
  readonly saving: boolean;
}
export interface BoardUi {
  view(): BoardView;
  /** Rejects on failure; the previous value stays in the view. */
  setHidden(hidden: boolean): Promise<void>;
  choose(profileId: string): Promise<void>;
}
