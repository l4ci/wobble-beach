import type { BoardVisibility } from '@wobble/shared/protocol';

/** The signed-in account's public leaderboard entry as the settings screen shows it. */
export interface BoardView {
  /** `off`: guest or the account collection is not in place yet (nothing is shown); `loading`: first read pending; `error`: the last request failed. */
  readonly status: 'off' | 'loading' | 'ready' | 'error';
  /** Who sees the profile (#2325 T3): server-owned, read from server replies only; `public` while off or before the first read. */
  readonly visibility: BoardVisibility;
  /** The profile the board shows (the chosen one, else the active one); null when off or there is no profile. */
  readonly boardProfileId: string | null;
  /** A visibility/profile write is in flight. */
  readonly saving: boolean;
  /** While the server locks a change of the board country (#1699): the time (epoch ms) from which the next one is accepted; else null. */
  readonly countryChangeAt: number | null;
}
/** What `choose` rejects with when the server refused a country change inside the lock: the date of the next possible change. */
export interface BoardCountryLockedRejection { readonly countryChangeAt: number }
export interface BoardUi {
  view(): BoardView;
  /** Rejects on failure; the previous value stays in the view. */
  setVisibility(visibility: BoardVisibility): Promise<void>;
  /** Rejects on failure, with a `BoardCountryLockedRejection` when the chosen profile's country is locked (#1699). */
  choose(profileId: string): Promise<void>;
  /** The account's public profile id (#2365) while `profileId` is the confirmed board profile, else null: the own card's share link (#2325 T4). */
  publicIdOf(profileId: string): string | null;
}
