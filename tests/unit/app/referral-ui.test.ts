import { describe, expect, it, vi } from 'vitest';
import type { ReferralsReply } from '@wobble/shared/protocol';
import { createReferralUi } from '../../../src/app/referral-ui';

const reply = (unseen: number): ReferralsReply => ({ code: 'ABCDEFGH', link: 'https://wobble-beach.gg/?ref=ABCDEFGH', unseen, rows: [] });

function fixture(read: () => Promise<ReferralsReply | null>, shown = true) {
  const seen = vi.fn(async () => true), reward = vi.fn(), changed = vi.fn();
  const ui = createReferralUi({ referrals: { read, seen }, changed, shown: () => shown, reward });
  return { ui, seen, reward, changed };
}

describe('createReferralUi', () => {
  it('starts loading and shows the read reply', async () => {
    const f = fixture(async () => reply(0));
    expect(f.ui.view()).toEqual({ status: 'loading', reply: null });
    await f.ui.refresh();
    expect(f.ui.view()).toEqual({ status: 'ready', reply: reply(0) });
    expect(f.changed).toHaveBeenCalled();
  });

  it('keeps the shown reply on a failed read and says error', async () => {
    let next: ReferralsReply | null = reply(0);
    const f = fixture(async () => next);
    await f.ui.refresh();
    next = null;
    await f.ui.refresh();
    expect(f.ui.view()).toEqual({ status: 'error', reply: reply(0) });
  });

  it('announces unseen payouts at a visit once and marks them seen', async () => {
    const f = fixture(async () => reply(2));
    await f.ui.visit();
    expect(f.reward).toHaveBeenCalledWith(2);
    expect(f.seen).toHaveBeenCalledTimes(1);
  });

  it('says nothing without unseen payouts', async () => {
    const f = fixture(async () => reply(0));
    await f.ui.visit();
    expect(f.reward).not.toHaveBeenCalled();
    expect(f.seen).not.toHaveBeenCalled();
  });

  it('keeps the payouts unseen in Purist, so a later visit outside Purist announces them', async () => {
    const f = fixture(async () => reply(1), false);
    await f.ui.visit();
    expect(f.reward).not.toHaveBeenCalled();
    expect(f.seen).not.toHaveBeenCalled();
  });

  it('drops a read of the previous account after a reset', async () => {
    let resolve!: (r: ReferralsReply) => void;
    const f = fixture(() => new Promise(r => { resolve = r; }));
    const visit = f.ui.visit();
    f.ui.reset();
    resolve(reply(3));
    await visit;
    expect(f.ui.view()).toEqual({ status: 'loading', reply: null });
    expect(f.reward).not.toHaveBeenCalled();
  });
});
