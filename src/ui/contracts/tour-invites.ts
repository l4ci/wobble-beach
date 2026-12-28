import type { ProfileLook, TourInviteReason } from '@wobble/shared/protocol';
import type { CupSettings } from './online-tournament';

/** A friend the host can see in the list; one who is offline is not in it. */
export interface TourInviteFriend { readonly publicId: string; readonly name: string; readonly look: ProfileLook | null; readonly state: 'online' | 'match'; /** Asked for this room. */ readonly invited: boolean }
export interface TourOfferView { readonly name: string; readonly taken: number; readonly settings: CupSettings }

/** Friends invited to a tournament between devices (#2892). Eligibility and lifecycle are owned by the app service. */
export interface TourInvitesUi {
  /** This player hosts a room with a free place, and the server knows invitations. */
  canInvite(): boolean;
  friends(): readonly TourInviteFriend[];
  /** Why the last invitation did not arrive; null once the next one is sent. */
  problem(): { readonly name: string; readonly reason: TourInviteReason } | null;
  /** The host opens the list. */
  opened(): void;
  invite(publicId: string): void;
  /** The invitation this player has to answer. */
  offer(): TourOfferView | null;
  accept(): void;
  decline(): void;
}
