import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEconomyPort, type EconomyPort, type ServerEconomy } from '../../../src/app/economy-port';
import type { CommandResult, EconomyCommand, EconomyMode } from '../../../src/app/economy-service';
import type { Profile, ProfileStats } from '../../../src/config/types';
import { ACH } from '../../../src/data/achievements';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { cosmeticById } from '../../../src/data/items';
import { achTier, achTierGold, claimGoldBetween } from '../../../src/profile/achievements';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import { newProfileStats } from '../../../src/profile/model';
import { itemSeasons } from '../../../src/app/seasons';
import { carryEdits, holdSave } from '../../../src/profile/window-edits';

// #1600: one buy/claim suite for both adapters of the economy port. The local adapter runs on the profile layer; the server
// adapter on a fake server economy that books like the ledger (gold, items, claimed tiers, quests) and answers like the routes.

const CAP = 'cap:rot', ELF = cosmeticSetById('elf')!, QUEST_GOLD = 30;
const GAMES = ACH.find(a => a.id === 'games')!;

/** An in-memory server economy of one profile: books what the routes book and refuses what they refuse. */
function fakeServer(start: { gold: number; owned?: string[]; xp?: number }) {
  const book = { gold: start.gold, owned: [...(start.owned ?? [])], claimed: new Set<string>(), quests: new Set<string>() };
  let mode: EconomyMode = 'live';
  const sent: EconomyCommand[] = [];
  const refused = (error: string): CommandResult => ({ kind: 'refused', error });
  const svc: ServerEconomy = {
    mode: () => mode, signedIn: () => true, account: () => null,
    view: () => (mode === 'local' ? null : { gold: book.gold, xp: start.xp ?? 0, owned: [...book.owned], goldEarned: 0, rewardStreak: 0, rewardLevel: 1, economyVersion: 0 } as never),
    visit: async () => undefined,
    quests: () => undefined,
    async command(cmd) {
      sent.push(cmd);
      if (mode === 'offline') return { kind: 'offline' };
      const requestId = `req${sent.length}`, profileId = cmd.profileId;
      if (cmd.kind === 'shop') {
        const price = cosmeticById(cmd.itemId)!.price;
        if (book.owned.includes(cmd.itemId)) return refused('owned');
        if (book.gold < price) return refused('short');
        book.gold -= price; book.owned.push(cmd.itemId);
        return { kind: 'ok', reply: { requestId, profileId, itemId: cmd.itemId, price } };
      }
      if (cmd.kind === 'set') {
        const o = setOffer(book.owned, cosmeticSetById(cmd.setId)!, itemSeasons());
        if (o.complete) return refused('owned');
        if (book.gold < o.price) return refused('short');
        book.gold -= o.price; book.owned.push(...o.missing);
        return { kind: 'ok', reply: { requestId, profileId, setId: cmd.setId, items: [...o.missing], price: o.price } };
      }
      if (cmd.kind === 'achievement') {
        const key = `${cmd.id}:${cmd.tier}`;
        if (book.claimed.has(key)) return refused('claimed');
        const gold = achTierGold(ACH.find(a => a.id === cmd.id)!, cmd.tier);
        book.claimed.add(key); book.gold += gold;
        return { kind: 'ok', reply: { requestId, profileId, id: cmd.id, tier: cmd.tier, gold } };
      }
      if (book.quests.has(cmd.questId)) return refused('claimed');
      book.quests.add(cmd.questId); book.gold += QUEST_GOLD;
      return { kind: 'ok', reply: { requestId, profileId, questId: cmd.questId, gold: QUEST_GOLD } };
    },
  };
  return { svc, book, sent, setMode: (m: EconomyMode) => { mode = m; } };
}

interface Rig {
  port: EconomyPort;
  p: Profile;
  st: ProfileStats;
  /** The gold of whoever owns the numbers: the stored stats (local) or the server's book (live). */
  gold(): number;
  claimQuest: ReturnType<typeof vi.fn>;
}

/** A port on one profile with `gold` and `owned` items held where the adapter keeps them. */
function rig(kind: 'local' | 'server', start: { gold: number; owned?: string[]; stats?: Partial<ProfileStats>; xp?: number }): Rig & { server: ReturnType<typeof fakeServer> | null } {
  const p = { id: 'p1', name: 'Shopper', inventory: kind === 'local' ? [...(start.owned ?? [])] : [] } as unknown as Profile;
  const st: ProfileStats = { ...newProfileStats(), ...start.stats, gold: kind === 'local' ? start.gold : 500 };
  const claimQuest = vi.fn(async (_id: string, _i: string, o?: { unpaid?: boolean }) => (o?.unpaid ? 0 : QUEST_GOLD));
  const { port, connect } = createEconomyPort({ stats: () => st, saveProfile: vi.fn(), saveStats: vi.fn(), claimQuest });
  const server = kind === 'server' ? fakeServer(start) : null;
  if (server) connect(server.svc);
  return { port, p, st, claimQuest, server, gold: () => (server ? server.book.gold : st.gold) };
}

describe('2937 a live claim follows the server', () => {
  const tiersOf = (st: Partial<ProfileStats>) => rig('server', { gold: 0, stats: st });
  it('claims every tier the server measured, also past this device\'s own count', async () => {
    const r = tiersOf({ longestRally: 5 });
    expect(await r.port.claimTier(r.p, 'rally', 2)).toMatchObject({ kind: 'claimed', gold: 70 });
  });
  it('claims no measured tier the server did not reach', async () => {
    const r = tiersOf({ longestRally: 60 });
    expect(await r.port.claimTier(r.p, 'rally', 0)).toEqual({ kind: 'none' });
    expect(r.server!.sent).toEqual([]);
  });
  it('claims a reported tier only once this device reached it', async () => {
    const r = tiersOf({ secret: { reactions: 100 } });
    expect(await r.port.claimTier(r.p, 'reactions', 4)).toMatchObject({ kind: 'claimed', gold: 20 });
  });
  it('keeps the gold-earned tier it just claimed, before and after the next save reply', async () => {
    const r = tiersOf({ goldEarned: 505 }), a = ACH.find(x => x.id === 'goldearned')!;
    expect(achTier(a, r.st)).toBe(1);
    expect(await r.port.claimTier(r.p, 'goldearned', 1)).toMatchObject({ kind: 'claimed', gold: 20 });
    expect(r.st).toMatchObject({ goldEarned: 525, achOwnGold: 20 });
    expect(achTier(a, r.st)).toBe(1);
    r.st.goldEarned = 505;   // a save reply from before the claim
    expect(achTier(a, r.st), 'expected a paid tier to stay reached').toBe(1);
  });
  it('takes nothing off a profile when another one of the account was paid', async () => {
    const r = tiersOf({ goldEarned: 505 }), a = ACH.find(x => x.id === 'goldearned')!;
    r.server!.book.claimed.add('goldearned:1');
    await r.port.claimTier(r.p, 'goldearned', 1);
    expect(r.st.achClaims).toEqual({ goldearned: 1 });
    expect(r.st.goldEarned).toBe(505);
    expect(r.st.achOwnGold).toBeUndefined();
    expect(achTier(a, r.st)).toBe(1);
  });
  it('names the table gold for a local profile and the server\'s for a live one', () => {
    const unlock = { id: 'sun', tier: 1, gold: 25 };
    expect(rig('local', { gold: 0 }).port.unlockGold('p1', unlock)).toBe(25);
    expect(rig('server', { gold: 0 }).port.unlockGold('p1', unlock)).toBe(0);
  });
});

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 14, 12)); });   // elf parts are Christmas items
afterEach(() => { vi.useRealTimers(); });

describe.each(['local', 'server'] as const)('economy port, %s adapter', kind => {
  it('buys an item: the price is paid once and the item is in the inventory', async () => {
    const r = rig(kind, { gold: 100 });
    expect(await r.port.buyItem(r.p, CAP)).toMatchObject({ kind: 'bought' });
    expect(r.p.inventory).toContain(CAP);
    expect(r.gold()).toBe(100 - cosmeticById(CAP)!.price);
  });

  it('an owned item is refused as owned before anything is paid', async () => {
    const r = rig(kind, { gold: 100, owned: [CAP] });
    expect(await r.port.buyItem(r.p, CAP)).toMatchObject({ kind: 'refused', status: { kind: 'owned' } });
    expect(r.p.inventory, 'expected the owned item in the inventory (a server item is mirrored)').toContain(CAP);
    expect(r.gold()).toBe(100);
  });

  it('too little gold is refused as short, naming the missing gold, without a request', async () => {
    const r = rig(kind, { gold: 10 });
    expect(await r.port.buyItem(r.p, CAP)).toMatchObject({ kind: 'refused', status: { kind: 'short', missing: cosmeticById(CAP)!.price - 10 } });
    expect(r.p.inventory).not.toContain(CAP);
    expect(r.server?.sent ?? []).toEqual([]);
  });

  it('buys a set: the set price once, every part in the inventory', async () => {
    const r = rig(kind, { gold: 5000 });
    const price = setOffer([], ELF, itemSeasons()).price;
    expect(await r.port.buySet(r.p, ELF)).toMatchObject({ kind: 'bought' });
    expect(r.p.inventory).toEqual(expect.arrayContaining([...ELF.items]));
    expect(r.gold()).toBe(5000 - price);
  });

  it('a complete set is refused as owned', async () => {
    const r = rig(kind, { gold: 5000, owned: [...ELF.items] });
    expect(await r.port.buySet(r.p, ELF)).toMatchObject({ kind: 'refused', status: { kind: 'owned' } });
    expect(r.gold()).toBe(5000);
  });

  it('claims every open tier of an achievement once and records them as claimed', async () => {
    const r = rig(kind, { gold: 0, stats: { games: 50 } });
    const tiers = achTier(GAMES, r.st), gold = claimGoldBetween('games', 0, tiers);
    expect(tiers).toBeGreaterThan(1);
    expect(await r.port.claimTier(r.p, 'games')).toMatchObject({ kind: 'claimed', gold });
    expect(r.st.achClaims?.games).toBe(tiers);
    expect(r.gold()).toBe(gold);
    const again = await r.port.claimTier(r.p, 'games');
    expect(again.kind === 'claimed' ? again.gold : 0, 'expected nothing paid twice').toBe(0);
    expect(r.gold()).toBe(gold);
  });

  it('claims a quest once: the claim is stored and resolves the quest gold', async () => {
    const r = rig(kind, { gold: 0 });
    const out = await r.port.claimQuest(r.p, r.p.id, 'q1');
    expect(out.kind).toBe('claim');
    expect(await (out as Extract<typeof out, { kind: 'claim' }>).claim()).toBe(QUEST_GOLD);
    expect(r.claimQuest).toHaveBeenCalledTimes(1);
    expect(r.claimQuest.mock.calls[0]!.slice(0, 2)).toEqual([r.p.id, 'q1']);
  });

  it(`${kind === 'local' ? 'pays' : 'never pays'} awards on this device`, () => {
    const r = rig(kind, { gold: 0 });
    expect(r.port.awardsLocally(r.p.id)).toBe(kind === 'local');
    expect(r.port.mode(r.p.id)).toBe(kind === 'local' ? 'local' : 'live');
  });
});

describe('economy port, server adapter only', () => {
  it('local commands stay synchronous; a live one is answered later', () => {
    const local = rig('local', { gold: 100 }), live = rig('server', { gold: 100 });
    expect(local.port.buyItem(local.p, CAP)).not.toBeInstanceOf(Promise);
    expect(live.port.buyItem(live.p, CAP)).toBeInstanceOf(Promise);
  });

  it('a live purchase leaves the stored gold alone; the claimed quest is stored as unpaid', async () => {
    const r = rig('server', { gold: 100 });
    await r.port.buyItem(r.p, CAP);
    expect(r.st.gold).toBe(500);
    const out = await r.port.claimQuest(r.p, r.p.id, 'q1');
    if (out.kind === 'claim') await out.claim();
    expect(r.claimQuest).toHaveBeenCalledWith(r.p.id, 'q1', { unpaid: true, booked: expect.any(Number) });
  });

  it('the server refuses what it owns already: not booked, and its items are mirrored', async () => {
    const r = rig('server', { gold: 100 });
    r.server!.book.owned.push(CAP);   // booked elsewhere; the cached view is behind
    const view = r.server!.svc.view;
    r.server!.svc.view = () => ({ ...view('p1')!, owned: [] });
    const out = await r.port.buyItem(r.p, CAP);
    expect(out).toMatchObject({ kind: 'not-booked', result: { kind: 'refused', error: 'owned' } });
    expect(r.p.inventory).toContain(CAP);
  });

  it('a tier the server does not book stops the claim; the tiers before it stay claimed', async () => {
    const r = rig('server', { gold: 0, stats: { games: 50 } });
    const send = r.server!.svc.command;
    r.server!.svc.command = async cmd => (cmd.kind === 'achievement' && cmd.tier === 2 ? { kind: 'failed' } : send(cmd));
    expect(await r.port.claimTier(r.p, 'games')).toMatchObject({ kind: 'claimed', gold: achTierGold(GAMES, 1), stopped: { kind: 'failed' } });
    expect(r.st.achClaims?.games).toBe(1);
  });

  it('offline, and while the first read is pending: nothing is sent or paid, and no award is local', async () => {
    const r = rig('server', { gold: 100, stats: { games: 50 } });
    r.server!.setMode('offline');
    expect(r.port.buyItem(r.p, CAP)).toEqual({ kind: 'offline' });
    expect(r.port.buySet(r.p, ELF)).toEqual({ kind: 'offline' });
    expect(r.port.claimTier(r.p, 'games')).toEqual({ kind: 'offline' });
    expect(r.port.claimQuest(r.p, r.p.id, 'q1')).toEqual({ kind: 'offline' });
    expect(r.port.awardsLocally(r.p.id)).toBe(false);
    expect(r.server!.sent).toEqual([]);
    expect(r.claimQuest).not.toHaveBeenCalled();
  });

  it('a quest of a profile that is not on this device is claimed locally', async () => {
    const r = rig('server', { gold: 0 });
    const out = await r.port.claimQuest(null, 'elsewhere', 'q1');
    expect(out.kind).toBe('claim');
    expect(r.server!.sent).toEqual([]);
  });

  it('without a connected server every profile is local', () => {
    const { port } = createEconomyPort({ stats: () => newProfileStats(), saveProfile: vi.fn(), saveStats: vi.fn(), claimQuest: vi.fn() });
    expect(port.mode('p1')).toBe('local');
    expect(port.awardsLocally('p1')).toBe(true);
    expect(port.view('p1')).toBeNull();
    expect(port.quests('p1')).toBeUndefined();
  });
});


describe('live purchase XP source', () => {
  it('refuses using server XP even when local XP has reached the gate', async () => {
    const r = rig('server', { gold: 5000, xp: 8099, stats: { xp: 84100 } });
    expect(await r.port.buyItem(r.p, 'cap:lila')).toMatchObject({ kind: 'refused', status: { kind: 'level', level: 10 } });
    expect(r.server!.sent).toEqual([]);
  });
  it('permits using server XP even when local XP is below the gate', async () => {
    const r = rig('server', { gold: 5000, xp: 8100, stats: { xp: 0 } });
    expect(await r.port.buyItem(r.p, 'cap:lila')).toMatchObject({ kind: 'bought' });
    expect(r.server!.sent).toHaveLength(1);
    expect(r.st.xp).toBe(0);
  });
});

// #2660: a purchase made while an incoming account save loads. The server adapter books on the server and only mirrors the
// item, so the stored stats do not change and the item goes on top of the loaded save. The local adapter pays from the
// stored gold; that purchase is left out and the loaded gold stays.
describe.each(['local', 'server'] as const)('purchase in the load window of an incoming account save, %s adapter', kind => {
  it(kind === 'server' ? 'carries the booked item and leaves the gold alone' : 'leaves out the item and the payment', async () => {
    const r = rig(kind, { gold: 100 });
    Object.assign(r.p, { color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', device: 'auto', skin: { id: 'bumps', parts: [] } });
    const mine = { profiles: [r.p], activeId: r.p.id, stats: { [r.p.id]: r.st } };
    const base = holdSave(mine), theirs = holdSave(mine);
    theirs.stats[r.p.id]!.gold = 80;   // the incoming save differs from what this device held
    expect(await r.port.buyItem(r.p, CAP)).toMatchObject({ kind: 'bought' });
    const edits = carryEdits(base, mine, theirs);
    expect(theirs.stats[r.p.id]!.gold).toBe(80);
    expect(edits.stats).toEqual([]);
    expect(theirs.profiles[0]!.inventory.includes(CAP)).toBe(kind === 'server');
    expect(edits.profiles).toBe(kind === 'server');
  });
});
