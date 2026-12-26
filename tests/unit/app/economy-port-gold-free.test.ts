import { describe, expect, it, vi } from 'vitest';
import { createEconomyPort, type ServerEconomy } from '../../../src/app/economy-port';
import type { CommandResult, EconomyCommand } from '../../../src/app/economy-service';
import type { Profile, ProfileStats } from '../../../src/config/types';
import { ACH } from '../../../src/data/achievements';
import { achTier, achTierGold } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';

// #1617: a tier that pays no gold is claimed like a paid one. No regular achievement has a gold-free tier today (only the
// wholly unpaid `goldearned`), so this file prices the tiers of every achievement as paid, free, paid, free.
vi.mock('../../../src/data/economy', async orig => ({ ...(await orig<typeof import('../../../src/data/economy')>()), ACH_TIER_GOLD: [20, 0, 100, 0] }));

const GAMES = ACH.find(a => a.id === 'games')!;

/** A live server for achievement claims: books a paid tier once and refuses a gold-free one, as the claim route does (400 `unpaid`). */
function fakeServer() {
  const sent: EconomyCommand[] = [], claimed = new Set<number>();
  let gold = 0;
  const svc: ServerEconomy = {
    mode: () => 'live', account: () => null, signedIn: () => true,
    view: () => ({ gold, xp: 0, owned: [], goldEarned: 0, rewardStreak: 0, rewardLevel: 1, economyVersion: 0 } as never),
    visit: async () => undefined,
    quests: () => undefined,
    async command(cmd): Promise<CommandResult> {
      sent.push(cmd);
      if (cmd.kind !== 'achievement') return { kind: 'failed' };
      const g = achTierGold(GAMES, cmd.tier);
      if (g <= 0) return { kind: 'refused', error: 'unpaid' };
      if (claimed.has(cmd.tier)) return { kind: 'refused', error: 'claimed' };
      claimed.add(cmd.tier); gold += g;
      return { kind: 'ok', reply: { requestId: `r${sent.length}`, profileId: cmd.profileId, id: cmd.id, tier: cmd.tier, gold: g } };
    },
  };
  return { svc, sent, gold: () => gold };
}

function rig(kind: 'local' | 'server', games: number, achClaims?: Record<string, number>) {
  const p = { id: 'p1', name: 'Claimer', inventory: [] } as unknown as Profile;
  const st: ProfileStats = { ...newProfileStats(), games, ...(achClaims ? { achClaims } : {}) };
  const { port, connect } = createEconomyPort({ stats: () => st, saveProfile: vi.fn(), saveStats: vi.fn(), claimQuest: vi.fn() });
  const server = kind === 'server' ? fakeServer() : null;
  if (server) connect(server.svc);
  return { port, p, st, server };
}

describe('the tier prices of this file', () => {
  it('pay gold on tiers 1 and 3 only', () => {
    expect([1, 2, 3, 4].map(t => achTierGold(GAMES, t))).toEqual([20, 0, 100, 0]);
  });
});

describe.each(['local', 'server'] as const)('a claim with gold-free tiers, %s adapter', kind => {
  it('records every reached tier as claimed, the trailing gold-free one too (AC-1, AC-3)', async () => {
    const r = rig(kind, 1000);
    expect(achTier(GAMES, r.st)).toBe(4);
    expect(await r.port.claimTier(r.p, 'games')).toMatchObject({ kind: 'claimed', gold: 120 });
    expect(r.st.achClaims?.games).toBe(4);
  });

  it('with only gold-free tiers open, asks nothing and records nothing, as a local claim', async () => {
    const r = rig(kind, 1000, { games: 3 });
    expect(await r.port.claimTier(r.p, 'games')).toEqual({ kind: 'none' });
    expect(r.st.achClaims?.games).toBe(3);
    expect(r.server?.sent ?? []).toEqual([]);
  });
});

describe('a live claim with gold-free tiers', () => {
  it('sends a command for the paid tiers only (AC-2)', async () => {
    const r = rig('server', 1000);
    await r.port.claimTier(r.p, 'games');
    expect(r.server!.sent.map(c => (c.kind === 'achievement' ? c.tier : 0))).toEqual([1, 3]);
    expect(r.server!.gold()).toBe(120);
  });

  it('a stopped paid tier keeps the gold-free tier before it claimed and nothing after it', async () => {
    const r = rig('server', 1000);
    const send = r.server!.svc.command;
    r.server!.svc.command = async cmd => (cmd.kind === 'achievement' && cmd.tier === 3 ? { kind: 'failed' } : send(cmd));
    expect(await r.port.claimTier(r.p, 'games')).toMatchObject({ kind: 'claimed', gold: 20, stopped: { kind: 'failed' } });
    expect(r.st.achClaims?.games).toBe(2);
  });
});
