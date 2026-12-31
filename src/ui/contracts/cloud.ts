import type { AccountUi } from './account';
import type { AdminUi } from './admin';
import type { AlertsUi } from './alerts';
import type { BoardUi } from './board';
import type { EconomyPorts } from './economy';
import type { FriendsUi } from './friends';
import type { LeaderboardUi } from './leaderboard';
import type { RatingPorts } from './online';
import type { PublicProfilesUi } from './public-profile';
import type { ReferralUi } from './referral';

/** Add friend on the online end board (#2326): the opponent's public id the server confirmed for the match. */
export interface FriendOfferUi {
  publicId(): string | null;
  send(publicId: string): ReturnType<FriendsUi['send']>;
}

/**
 * Every port that exists only with the account service. `UiContext.cloud` is null only in fixtures and tests (the wiring always sets it): screens guard once
 * (`ctx.cloud`) instead of once per port. A port inside is always usable; what a guest or a signed-out player sees
 * is the port's own view state (`off`, `enabled: false`, no session).
 */
export interface CloudPorts {
  account: AccountUi;
  /** Messages to a closed game (#3210); absent without an account server. */
  alerts?: AlertsUi;
  /** The signed-in account's public leaderboard entry (settings controls). */
  board: BoardUi;
  /** The public leaderboard (leaderboard screen, rank in the profile header). */
  leaderboard: LeaderboardUi;
  /** The public profile read of the player screen (#2325), no account needed. */
  publicProfiles: PublicProfilesUi;
  /** The signed-in account's friends and requests (#2326). */
  friends: FriendsUi;
  friendOffer: FriendOfferUi;
  /** Invite friends (#1703): on the Friends screen. */
  referrals: ReferralUi;
  /** The own rating on the Ranked search. */
  rating: RatingPorts;
  admin: AdminUi;
  /** The server's gold and XP of the active profile while its economy is live, and the gold of results not booked yet; absent while no account API exists. */
  economy?: EconomyPorts;
}
