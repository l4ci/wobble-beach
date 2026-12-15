import { describe, expect, it } from 'vitest';
import { createEconomyService } from '../../../src/app/economy-service';
import { createEconomyPort } from '../../../src/app/economy-port';
import { createAchievementRewards } from '../../../src/app/achievement-rewards';
import type { AccountRequests } from '../../../src/app/account-request';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { Profile, ProfileStats } from '../../../src/config/types';
import { ACH } from '../../../src/data/achievements';
import { achTier, openClaimCount } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';

// #2520 AC-3: a device whose account root holds an account scope, with no confirmed session (the boot read failed), pays,
// claims and sells nothing locally: the mode is `offline`. A guest device (no account scope) stays `local`.

const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};
const noRequests = { send: () => { throw new Error('no request expected'); } } as unknown as AccountRequests;
const GAMES = ACH.find(a => a.id === 'games')!;
// The menu badge's reading (main-menu.ts renderAchClaims): undefined tiers count locally, null waits for the server.
const badge = (d: ReturnType<typeof device>): number => {
  const reply = d.rewards.tiers('p1');
  return openClaimCount(d.st, undefined, reply === undefined ? undefined : reply?.tiers ?? null);
};

function device(accountBound: boolean) {
  const svc = createEconomyService({
    kv: memory(), api: noRequests, online: () => true, newRequestId: () => 'req', session: () => null,
    changed() {}, pending: () => 0, accountBound: () => accountBound,
  });
  const saved: string[] = [];
  const st: ProfileStats = { ...newProfileStats(), gold: 100, xp: 50 };
  // Enough games for the first tier of `games`: one open claim when the client owns the numbers.
  st.games = 50;
  const p = { id: 'p1', inventory: [] as string[] } as unknown as Profile;
  const { port, connect } = createEconomyPort({
    stats: () => st, saveProfile() { saved.push('profile'); }, saveStats() { saved.push('stats'); },
    claimQuest: async () => 30,
  });
  connect(svc);
  const rewards = createAchievementRewards({ scope: () => null, mode: id => svc.mode(id), read: async () => null });
  return { svc, port, st, p, saved, rewards };
}

describe('economy of a device with an unconfirmed account (#2520 AC-3)', () => {
  it('account scope, no session: offline, no local payout, claim, purchase or career gold; the claim badge shows 0', async () => {
    const d = device(true);
    expect(achTier(GAMES, d.st)).toBeGreaterThan(0);
    expect(d.svc.mode('p1')).toBe('offline');
    // The offline indicator reads this (#2520 maintainer decision): it shows while the session is not confirmed.
    expect(d.svc.unconfirmed()).toBe(true);
    expect(d.svc.offline()).toBe(false);
    expect(d.port.awardsLocally('p1')).toBe(false);
    expect(d.port.careerGoldOnServer()).toBe(true);
    d.port.settle(d.p, d.st, () => { d.st.gold += 40; d.st.xp += 20; });
    expect(d.st).toMatchObject({ gold: 100, xp: 50 });
    expect(await d.port.buyItem(d.p, 'cap:rot')).toEqual({ kind: 'offline' });
    expect(await d.port.claimTier(d.p, GAMES.id)).toEqual({ kind: 'offline' });
    expect(d.st.gold).toBe(100);
    expect(d.st.achClaims ?? {}).toEqual({});
    expect(d.p.inventory).toEqual([]);
    expect(d.saved).toEqual([]);
    expect(badge(d)).toBe(0);
  });

  it('guest device (no account scope): local, as before', async () => {
    const d = device(false);
    expect(d.svc.mode('p1')).toBe('local');
    expect(d.svc.unconfirmed()).toBe(false);
    expect(d.port.awardsLocally('p1')).toBe(true);
    expect(d.port.careerGoldOnServer()).toBe(false);
    d.port.settle(d.p, d.st, () => { d.st.gold += 40; });
    expect(d.st.gold).toBe(140);
    expect(badge(d)).toBe(1);
  });
});
