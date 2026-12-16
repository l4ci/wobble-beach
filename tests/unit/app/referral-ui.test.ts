import { describe, expect, it, vi } from 'vitest';
import type { ReferralsReply } from '@wobble/shared/protocol';
import { createReferralUi, REFERRALS_FRESH_MS, REFERRALS_RETRY_PAUSE_MS } from '../../../src/app/referral';

const reply = (unseen: number): ReferralsReply => ({ code: 'ABCDEFGH', link: 'https://wobble-beach.gg/?ref=ABCDEFGH', unseen, rows: [] });

function fixture(read: () => Promise<ReferralsReply | null>, shown = true) {
  const seen = vi.fn(async () => true), reward = vi.fn(), changed = vi.fn();
  const ui = createReferralUi({ referrals: { read, seen }, changed, shown: () => shown, reward, now: () => 0 });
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

describe('2524 one read at a time, fresh age and pause', () => {
  /** A service whose `changed` re-renders the empty Friends tab, which asks it to freshen (as the wiring does). */
  function wired(read: () => Promise<ReferralsReply | null>) {
    const clock = { t: 1_000_000 };
    const reads = vi.fn(read);
    const ui = createReferralUi({ referrals: { read: reads, seen: async () => true }, shown: () => true, reward() {}, now: () => clock.t,
      changed: () => { void ui.freshen?.(); } });
    return { ui, reads, clock };
  }
  it('one Retry click with nothing loaded costs exactly one read', async () => {
    const w = wired(async () => reply(0));
    await w.ui.refresh();
    expect(w.reads).toHaveBeenCalledTimes(1);
  });
  it('a visit and a Retry at the same moment share one read', async () => {
    const w = wired(async () => reply(0));
    await Promise.all([w.ui.visit(), w.ui.refresh()]);
    expect(w.reads).toHaveBeenCalledTimes(1);
  });
  it('10 freshens with a fresh reply: no read, the view stays ready', async () => {
    let first = true;
    const w = wired(() => first ? (first = false, Promise.resolve(reply(0))) : new Promise<ReferralsReply | null>(() => {}));
    await w.ui.refresh();
    for (let i = 0; i < 10; i++) { w.clock.t += 1000; await w.ui.freshen(); }
    expect(w.reads).toHaveBeenCalledTimes(1);
    expect(w.ui.view().status).toBe('ready');
  });
  it(`a reply older than ${REFERRALS_FRESH_MS / 60_000} minutes is read again`, async () => {
    const w = wired(async () => reply(0));
    await w.ui.refresh();
    w.clock.t += REFERRALS_FRESH_MS - 1;
    await w.ui.freshen();
    expect(w.reads).toHaveBeenCalledTimes(1);
    w.clock.t += 1;
    await w.ui.freshen();
    expect(w.reads).toHaveBeenCalledTimes(2);
  });
  it(`after a failed read freshen waits ${REFERRALS_RETRY_PAUSE_MS / 1000} s; Retry reads at once`, async () => {
    const w = wired(async () => null);
    await w.ui.refresh();
    expect(w.reads).toHaveBeenCalledTimes(1);
    w.clock.t += REFERRALS_RETRY_PAUSE_MS - 1;
    for (let i = 0; i < 5; i++) await w.ui.freshen();
    expect(w.reads).toHaveBeenCalledTimes(1);
    await w.ui.refresh();
    expect(w.reads).toHaveBeenCalledTimes(2);
    w.clock.t += REFERRALS_RETRY_PAUSE_MS;
    await w.ui.freshen();
    expect(w.reads).toHaveBeenCalledTimes(3);
  });
});
