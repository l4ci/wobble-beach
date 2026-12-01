import type { ReferralsReply } from '@wobble/shared/protocol';

/** Invite friends (#1703) as the profile's invite tab shows it: the account's code, link and invited players. */
export interface ReferralView {
  /** `loading`: a read is in flight; `error`: the last read failed. A shown reply stays while a later read runs or fails. */
  readonly status: 'loading' | 'ready' | 'error';
  readonly reply: ReferralsReply | null;
}
export interface ReferralUi {
  view(): ReferralView;
  /** Reads the code, link and rows again; never rejects. */
  refresh(): Promise<void>;
}
