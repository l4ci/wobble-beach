import type { ReferralsReply } from '@wobble/shared/protocol';

/** Invite friends (#1703) as the profile's invite tab shows it: the account's code, link and invited players. */
export interface ReferralView {
  /** `loading`: a read is in flight; `error`: the last read failed. A shown reply stays while a later read runs or fails. */
  readonly status: 'loading' | 'ready' | 'error';
  readonly reply: ReferralsReply | null;
}
export interface ReferralUi {
  /** `false`: this build offers no invitations, so the invite gate stays closed (UI-library cases without a referral service). Unset in the game. */
  readonly offered?: false;
  view(): ReferralView;
  /** Reads the code, link and rows again (or joins the read in flight); never rejects. */
  refresh(): Promise<void>;
  /**
   * Reads only when nothing is loaded or the reply is older than `REFERRALS_FRESH_MS`, never within `REFERRALS_RETRY_PAUSE_MS` of
   * a failed read, and joins the read in flight (#2524); never rejects.
   */
  freshen(): Promise<void>;
}
