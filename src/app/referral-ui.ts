import type { ReferralsReply } from '@wobble/shared/protocol';
import type { ReferralUi, ReferralView } from '../ui/contracts/referral';

export interface ReferralUiDeps {
  /** `app/referral.ts` `createReferrals`: read the invitations, mark the paid ones seen. */
  referrals: { read(): Promise<ReferralsReply | null>; seen(): Promise<boolean> };
  /** The view changed: the open invite tab repaints. */
  changed(): void;
  /** The reward toast may show (#1703): not in Purist. */
  shown(): boolean;
  /** Shows the reward toast for `unseen` paid invitations. */
  reward(unseen: number): void;
}

export interface ReferralUiService extends ReferralUi {
  /** A signed-in visit: reads the invitations and, outside Purist, announces paid ones not seen yet and marks them seen. */
  visit(): Promise<void>;
  /** The account changed: the shown invitations go, and reads of the previous account are dropped. */
  reset(): void;
}

/**
 * Invite friends (#1703), app side: the invite tab's view and the reward toast at the next visit. In Purist the toast waits:
 * the payouts stay unseen, so the next visit outside Purist announces them.
 */
export function createReferralUi(d: ReferralUiDeps): ReferralUiService {
  let view: ReferralView = { status: 'loading', reply: null };
  let generation = 0;
  const set = (next: ReferralView): void => { view = next; d.changed(); };
  /** One read; `undefined` when the account changed meanwhile (the reply belongs to the previous account). */
  async function read(): Promise<ReferralsReply | null | undefined> {
    const at = generation;
    set({ status: 'loading', reply: view.reply });
    const reply = await d.referrals.read();
    if (at !== generation) return undefined;
    set(reply ? { status: 'ready', reply } : { status: 'error', reply: view.reply });
    return reply;
  }
  return {
    view: () => view,
    async refresh() { await read(); },
    async visit() {
      const reply = await read();
      if (!reply || reply.unseen === 0 || !d.shown()) return;
      d.reward(reply.unseen);
      await d.referrals.seen();
    },
    reset() { generation++; set({ status: 'loading', reply: null }); },
  };
}
