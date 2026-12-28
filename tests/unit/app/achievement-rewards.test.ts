import { joinReported } from '../../../src/profile/server-achievements';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';
import { createAchievementRewards, type AchievementRewardSource } from '../../../src/app/achievement-rewards';
import { createAccountRequests } from '../../../src/app/account-request';
import { ROUTES } from '@wobble/shared/protocol';

const paidWins: AchievementRewardTiers = { tiers: { wins: 1 }, payableTiers: { wins: 4 } };
const none: AchievementRewardTiers = { tiers: {}, payableTiers: {} };
afterEach(() => { vi.useRealTimers(); });
const settle = async (): Promise<void> => { for (let i = 0; i < 3; i++) await Promise.resolve(); };
function pending() {
  let resolve!: (tiers: AchievementRewardTiers | null) => void, reject!: (e: Error) => void;
  const promise = new Promise<AchievementRewardTiers | null>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
/** An in-memory server: account, economy mode and the replies are set by each test. */
function owner(read: AchievementRewardSource['read']) {
  const env = { account: 'a' as string | null, mode: 'live' as 'local' | 'live' | 'offline' };
  const rewards = createAchievementRewards({ scope: () => env.account, mode: () => env.mode, read });
  const changed = vi.fn();
  rewards.subscribe(changed);
  return { env, rewards, changed };
}

describe('1950 achievement reward tiers owner', () => {
  it('2440 waits after an unknown read, including refresh and reset attempts', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => null), o = owner(read);
    o.rewards.load('p'); await settle();
    for (let second = 1; second < 60; second++) {
      await vi.advanceTimersByTimeAsync(1000);
      o.rewards.load('p', second % 2 ? 'reset' : 'refresh'); await settle();
    }
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    o.rewards.load('p'); await settle();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('2440 backs off a stubbed 429 before allowing another read', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 429 }));
    const api = createAccountRequests({ origin: '/api', fetch, identity: () => ({ csrfToken: 'csrf' }), deviceToken: () => 'device' });
    const o = owner(async profileId => {
      const res = await api.send(ROUTES.achievementRewards, { params: { profileId } });
      return res.kind === 'ok' ? paidWins : null;
    });
    o.rewards.load('p'); await vi.advanceTimersByTimeAsync(0);
    for (let second = 1; second < 60; second++) {
      await vi.advanceTimersByTimeAsync(1000);
      o.rewards.load('p', 'refresh'); await vi.advanceTimersByTimeAsync(0);
    }
    console.info(`2440 stubbed 429 attempts before 60s: ${fetch.mock.calls.length}`);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    o.rewards.load('p'); await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('has no server tiers for a local economy and never reads', () => {
    const read = vi.fn(async () => paidWins), o = owner(read);
    o.env.mode = 'local';
    o.rewards.load('p', 'refresh');
    expect(o.rewards.tiers('p')).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('shows unknown tiers until the reply lands, then tells its listeners', async () => {
    const reply = pending(), o = owner(() => reply.promise);
    o.rewards.load('p');
    expect(o.rewards.tiers('p')).toBeNull();
    reply.resolve(paidWins); await settle();
    expect(o.rewards.tiers('p')).toEqual(joinReported(paidWins));
    expect(o.changed).toHaveBeenCalledTimes(1);
  });

  it('keeps one read in flight and reads a missing reply only once', async () => {
    const reply = pending(), read = vi.fn(() => reply.promise), o = owner(read);
    o.rewards.load('p'); o.rewards.load('p', 'refresh'); o.rewards.load('p');
    expect(read).toHaveBeenCalledTimes(1);
    reply.resolve(null); await settle();
    o.rewards.load('p');
    expect(read).toHaveBeenCalledTimes(1);
    expect(o.rewards.tiers('p')).toBeNull();
  });

  it('replaces a reply on refresh and keeps showing the old one meanwhile', async () => {
    vi.useFakeTimers();
    let next = paidWins;
    const o = owner(async () => next);
    o.rewards.load('p'); await settle();
    next = none;
    o.rewards.load('p', 'refresh'); await settle();
    expect(o.rewards.tiers('p')).toEqual(joinReported(paidWins));
    await vi.advanceTimersByTimeAsync(60_000);
    o.rewards.load('p', 'refresh');
    expect(o.rewards.tiers('p')).toEqual(joinReported(paidWins));
    await settle();
    expect(o.rewards.tiers('p')).toEqual(joinReported(none));
  });

  it('forgets the reply on reset and drops the read it replaced', async () => {
    const first = pending(), second = pending();
    let reads = 0;
    const o = owner(() => ++reads === 1 ? first.promise : second.promise);
    o.rewards.load('p');
    o.rewards.load('p', 'reset');
    expect(reads).toBe(2);
    second.resolve(none); await settle();
    first.resolve(paidWins); await settle();
    expect(o.rewards.tiers('p')).toEqual(joinReported(none));
    expect(o.changed).toHaveBeenCalledTimes(1);
  });

  it('reads again after a rejected read once the wait ends', async () => {
    vi.useFakeTimers();
    const first = pending(), read = vi.fn(() => read.mock.calls.length === 1 ? first.promise : Promise.resolve(paidWins)), o = owner(read);
    o.rewards.load('p');
    first.reject(new Error('reward transport failed')); await settle();
    expect(o.rewards.tiers('p')).toBeNull();
    expect(o.changed).not.toHaveBeenCalled();
    o.rewards.load('p'); await settle();
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    o.rewards.load('p'); await settle();
    expect(read).toHaveBeenCalledTimes(2);
    expect(o.rewards.tiers('p')).toEqual(joinReported(paidWins));
  });

  it('reads the server tiers once the economy turns live', async () => {
    const read = vi.fn(async () => paidWins), o = owner(read);
    o.env.mode = 'local';
    o.rewards.load('p');
    o.env.mode = 'live';
    expect(o.rewards.tiers('p')).toBeNull();
    o.rewards.load('p'); await settle();
    expect(read).toHaveBeenCalledTimes(1);
    expect(o.rewards.tiers('p')).toEqual(joinReported(paidWins));
  });

  for (const change of ['account', 'profile', 'local'] as const) {
    it(`discards a late reply after switching ${change}`, async () => {
      const old = pending(), current = pending();
      let reads = 0;
      const o = owner(() => ++reads === 1 ? old.promise : current.promise);
      o.rewards.load('p');
      let id = 'p';
      if (change === 'account') o.env.account = 'b';
      if (change === 'profile') id = 'other';
      if (change === 'local') o.env.mode = 'local';
      expect(o.rewards.tiers(id)).toBe(change === 'local' ? undefined : null);
      o.rewards.load(id);
      current.resolve(none); await settle();
      old.resolve(paidWins); await settle();
      expect(o.rewards.tiers(id)).toEqual(change === 'local' ? undefined : joinReported(none));
    });
  }
});
