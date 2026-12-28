import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { FREE_ITEMS, ITEMS, WARDROBE_PAID_TOTAL, cosmeticById, wardrobeOwned } from '../../../src/data/items';
import { COLOR_NAMES } from '../../../src/data/colors';
import { SEASON_IDS } from '../../../src/data/seasons';
import { achTier, claimAchievement } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { applyAward } from '../../../src/profile/economy';
import { buy, buyStatus } from '../../../src/profile/shop';
import { settleGame, type Outcome } from '../../../src/profile/settle';
import { shopItems } from '../../../src/profile/shop';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';
import { BALL_ITEMS, DEFAULT_BALL } from '../../../src/data/balls';
import type { Profile } from '../../../src/config/types';
import type { MatchStats } from '../../../src/sim/types';

const def = (id: string) => ACH.find(a => a.id === id)!;
/** Owned counts with only paid cosmetics; no complete set. */
const w = (wardrobe: number) => ({ wardrobe, sets: 0 });
const ST: MatchStats = { longest: 4, rally: 4, smashes: [2, 1], faults: [0, 1], touches: [9, 7] };
const BASE = { gold: 100, xp: 100 };
const game = (mode: 'online' | 'bot', winner: 0 | 1): Outcome => ({ kind: 'game', name: 'Ann', side: 0, base: BASE, full: true,
  result: { winner, score: [15, 10], points: [15, 10], sets: [1, 0], stats: ST, maxDeficit: [0, 0], playSeconds: 60, level: 1, mode, turbo: false, setsMode: 1 } });
const profile = (inventory: string[]): Profile => ({ id: 'p', name: 'T', color: 'Blau', device: 'auto', ball: DEFAULT_BALL, ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory });

describe('online wins', () => {
  it('tiers 1 / 10 / 50 / 200', () => {
    expect(def('onlinewins').tiers.map(([n]) => n)).toEqual([1, 10, 50, 200]);
  });
  it('counts online game wins, AFK wins and forfeit wins, but not losses or local wins', () => {
    const st = newProfileStats();
    settleGame(st, game('online', 0), { hour: 12, inventory: [] });
    settleGame(st, game('online', 1), { hour: 12, inventory: [] });
    settleGame(st, game('bot', 0), { hour: 12, inventory: [] });
    expect(st.onlineWins).toBe(1);
    settleGame(st, { kind: 'forfeit', name: 'Ann', side: 0, winner: 0, full: true }, { hour: 12, inventory: [] });
    settleGame(st, { kind: 'forfeit', name: 'Ann', side: 0, winner: 1, full: true }, { hour: 12, inventory: [] });
    settleGame(st, { kind: 'afk', name: 'Ann', side: 0, winner: 0, points: [8, 3], stats: ST, playSeconds: 30, base: BASE, receiptId: 'r1', full: true }, { hour: 12, inventory: [] });
    expect(st.onlineWins).toBe(3);
    expect(st.wins).toBe(4);   // every online win counted here is also a win in the stats
  });
  it('the first online win toasts tier one', () => {
    const st = newProfileStats();
    const { unlocks } = settleGame(st, game('online', 0), { hour: 12, inventory: [] });
    expect(unlocks.some(u => u.id === 'onlinewins' && u.tier === 1)).toBe(true);
  });
});

describe('gold earned', () => {
  it('tiers 500 / 5000 / 25000 / 100000', () => {
    expect(def('goldearned').tiers.map(([n]) => n)).toEqual([500, 5000, 25000, 100000]);
  });
  it('rises with every award and never falls when gold is spent', () => {
    const st = newProfileStats();
    applyAward(st, { gold: 300, xp: 0 }); applyAward(st, { gold: 250, xp: 0 });
    st.gold = 0;   // spent
    expect(def('goldearned').val(st)).toBe(550);
    expect(achTier(def('goldearned'), st)).toBe(1);
  });
  it('a purchase leaves the earned total alone', () => {
    const st = newProfileStats(); applyAward(st, { gold: 500, xp: 0 });
    const p = profile([...FREE_ITEMS]);
    const item = shopItems().find(i => buyStatus(p, st, i.id).kind === 'buyable')!;
    buy(p, st, item.id);
    expect(st.gold).toBeLessThan(500); expect(def('goldearned').val(st)).toBe(500);
  });
  it('the gold of the achievement itself does not count toward its next tier (#2937)', () => {
    const st = newProfileStats(); applyAward(st, { gold: 500, xp: 0 });
    expect(claimAchievement(st, 'goldearned')).toBe(20);
    expect(st).toMatchObject({ gold: 520, goldEarned: 520 });   // the lifetime total itself keeps every payment
    expect(def('goldearned').val(st)).toBe(500);
  });
  it('a settled game adds its award and first-win bonus, boost included', () => {
    const st = newProfileStats();
    const { award, view } = settleGame(st, game('online', 0), { hour: 12, inventory: [] });
    expect(view!.firstWinGold).toBe(100);
    expect(st.goldEarned).toBe(award!.gold + (view!.levelGold ?? 0) + 100);   // level-up and first-win gold count as earned too
  });
  it('old stats without the field start at 0, and encode unchanged until used', () => {
    const raw = JSON.stringify({ ...newProfileStats() });
    const st = decodeStats(raw);
    expect(st).not.toHaveProperty('goldEarned'); expect(st).not.toHaveProperty('onlineWins');
    expect(encodeStats(st)).toBe(raw);
    expect(def('goldearned').val(st)).toBe(0); expect(def('onlinewins').val(st)).toBe(0);
  });
  it('the codec keeps valid counters and drops damaged ones', () => {
    const st = decodeStats(JSON.stringify({ goldEarned: 12.7, onlineWins: 3 }));
    expect(st.goldEarned).toBe(12); expect(st.onlineWins).toBe(3);
    const bad = decodeStats(JSON.stringify({ goldEarned: 'x', onlineWins: -1 }));
    expect(bad).not.toHaveProperty('goldEarned'); expect(bad).not.toHaveProperty('onlineWins');
  });
});

describe('wardrobe collector', () => {
  it.each(SEASON_IDS)('excludes future %s cosmetics and balls without mutating ownership', season => {
    const cap = ITEMS.find(item => item.id === 'cap')!, permanent = ITEMS.find(item => item.id === 'headband')!;
    const ball = BALL_ITEMS.find(item => item.id === 'ball:white')!;
    const catalog = [{ ...cap, season }, { ...ball, season }, permanent];
    const inventory = [...FREE_ITEMS, cap.id, ball.id, permanent.id, permanent.id], before = [...inventory];
    expect(wardrobeOwned(inventory, catalog)).toBe(1);
    expect(inventory).toEqual(before);
  });
  it('ignores seasonal ownership and reaches every tier with permanent items alone', () => {
    const catalog = [...ITEMS, ...BALL_ITEMS, ...COLOR_NAMES.map(color => cosmeticById(`color:${color}`)!)];
    const permanent = catalog.filter(item => !FREE_ITEMS.includes(item.id) && !('season' in item && item.season !== undefined)).map(item => item.id);
    const seasonal = catalog.filter(item => 'season' in item && item.season !== undefined).map(item => item.id);
    expect(seasonal).toContain('ball:present');
    expect(wardrobeOwned(seasonal)).toBe(0);
    expect(wardrobeOwned([...permanent, ...seasonal, ...seasonal])).toBe(permanent.length);
    expect(WARDROBE_PAID_TOTAL).toBe(permanent.length);
    expect(def('wardrobe').tiers.every(([threshold]) => threshold <= permanent.length)).toBe(true);
    expect(achTier(def('wardrobe'), newProfileStats(), w(wardrobeOwned(permanent)))).toBe(4);
  });
  it('ends at the whole paid catalogue and the earlier tiers are 5 / 15 / 30', () => {
    const tiers = def('wardrobe').tiers.map(([n]) => n);
    expect(tiers.slice(0, 3)).toEqual([5, 15, 30]);
    expect(tiers[3]).toBe(WARDROBE_PAID_TOTAL);
    expect(WARDROBE_PAID_TOTAL).toBeGreaterThan(30);
  });
  it('starter items do not count; unknown and duplicate ids do not either', () => {
    expect(wardrobeOwned([...FREE_ITEMS])).toBe(0);
    expect(wardrobeOwned([...FREE_ITEMS, 'nonsense', 'nonsense'])).toBe(0);
    const paid = shopItems().slice(0, 5).map(i => i.id);
    expect(wardrobeOwned([...FREE_ITEMS, ...paid, paid[0]])).toBe(5);
  });
  it('a profile owning enough items has the tier on first load, no persisted counter needed', () => {
    const paid = shopItems().slice(0, 5).map(i => i.id);
    const st = newProfileStats(), owned = w(wardrobeOwned([...FREE_ITEMS, ...paid]));
    expect(achTier(def('wardrobe'), st, owned)).toBe(1);
    expect(achTier(def('wardrobe'), st, w(wardrobeOwned([...FREE_ITEMS, ...paid.slice(0, 4)])))).toBe(0);
    expect(achTier(def('wardrobe'), st, w(WARDROBE_PAID_TOTAL))).toBe(4);
  });
  it('ball variants count', () => {
    const ball = BALL_ITEMS.find(b => b.id !== DEFAULT_BALL)!;
    expect(wardrobeOwned([...FREE_ITEMS, ball.id])).toBe(1);
  });
});

describe('texts', () => {
  it.each(['onlinewins', 'goldearned', 'wardrobe'])('%s has a name and four tier titles', async (id) => {
    const a = def(id);
    expect(a.tiers).toHaveLength(4);
    expect(a.name).not.toMatch(/^ach\./);
    for (const [, title] of a.tiers) expect(title).not.toMatch(/^ach\./);
  });
});
