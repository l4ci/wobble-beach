import { describe, expect, it } from 'vitest';
import { decodeStats } from '../../../src/storage/stats-codec';
import { statsViolations, dropLockedItems, growthViolations } from '../../../src/storage/save-sanity';
import { SAVE_COUNTER_MAX, SAVE_LEGACY_GOLD_ALLOWANCE, SAVE_REWARD_STREAK_MAX, SAVE_XP_MAX, SYNC_GOLD_PER_DAY_MAX, SYNC_XP_PER_DAY_MAX } from '../../../src/config/save-limits';
import { newProfileStats } from '../../../src/profile/model';

const DAY = 86_400_000;

describe('stats clamping (client codec)', () => {
  it('clamps gold to goldEarned plus the legacy allowance', () => {
    expect(decodeStats(JSON.stringify({ gold: 9e9, goldEarned: 500 })).gold).toBe(500 + SAVE_LEGACY_GOLD_ALLOWANCE);
  });
  it('keeps legacy gold while goldEarned is absent and honest gold below goldEarned', () => {
    expect(decodeStats(JSON.stringify({ gold: 4000 })).gold).toBe(4000);
    expect(decodeStats(JSON.stringify({ gold: 300, goldEarned: 900 })).gold).toBe(300);
  });
  it('bounds xp, counters, reward streak and reward level', () => {
    const st = decodeStats(JSON.stringify({ xp: 9e12, games: 9e12, secret: { owl: 9e12 }, botWins: [9e12, 1, 1], rewardStreak: 9e12, rewardLevel: 9e12, goldEarned: 9e30 }));
    expect([st.xp, st.games, st.secret.owl, st.botWins[0], st.rewardStreak, st.rewardLevel]).toEqual([SAVE_XP_MAX, SAVE_COUNTER_MAX, SAVE_COUNTER_MAX, SAVE_COUNTER_MAX, SAVE_REWARD_STREAK_MAX, SAVE_REWARD_STREAK_MAX]);
  });
});

describe('statsViolations (strict wire check)', () => {
  it('is empty for honest stats', () => {
    expect(statsViolations({ ...newProfileStats(), gold: 100, goldEarned: 500, xp: 1000 })).toEqual([]);
  });
  it('names each broken bound', () => {
    expect(statsViolations({ ...newProfileStats(), gold: 1e6, goldEarned: 5 })).toEqual(['gold']);
    expect(statsViolations({ ...newProfileStats(), xp: SAVE_XP_MAX + 1 })).toEqual(['xp']);
    expect(statsViolations({ ...newProfileStats(), games: SAVE_COUNTER_MAX + 1 })).toEqual(['games']);
    expect(statsViolations({ ...newProfileStats(), rewardStreak: SAVE_REWARD_STREAK_MAX + 1 })).toEqual(['rewardStreak']);
  });
});

describe('dropLockedItems', () => {
  it('drops level items above the level derived from xp and keeps the rest', () => {
    expect(dropLockedItems(['headband:gold', 'crown:gold', 'cap:red'], 1600)).toEqual(['headband:gold', 'cap:red']); // level 5 starts at 1600 xp
    expect(dropLockedItems(['headband:gold'], 1599)).toEqual([]);
  });
});

describe('growthViolations', () => {
  const prev = { ...newProfileStats(), gold: 100, xp: 100 };
  it('allows growth within the per-day limit and counts at least one day', () => {
    expect(growthViolations(prev, { ...prev, gold: 100 + SYNC_GOLD_PER_DAY_MAX, xp: 100 + SYNC_XP_PER_DAY_MAX }, 0)).toEqual([]);
  });
  it('scales the limit with elapsed days', () => {
    expect(growthViolations(prev, { ...prev, gold: 100 + 3 * SYNC_GOLD_PER_DAY_MAX }, 3 * DAY)).toEqual([]);
  });
  it('flags gold and xp growth beyond it', () => {
    expect(growthViolations(prev, { ...prev, gold: 101 + SYNC_GOLD_PER_DAY_MAX, xp: 101 + SYNC_XP_PER_DAY_MAX }, DAY)).toEqual(['gold', 'xp']);
  });
  it('ignores drops', () => { expect(growthViolations({ ...prev, gold: 9e6 }, prev, DAY)).toEqual([]); });
});

import { gateLevelItems, toDocs, validateCurrentDoc, validateDoc } from '../../../src/storage/sync-docs';
import { normalizeCurrentCollection } from '../../../src/storage/account-protocol';
import { docKey } from '../../../src/storage/doc-keys';

describe('wire boundary', () => {
  const stats = (o: object) => ({ key: docKey.stats('p1'), body: { ...newProfileStats(), ...o }, updatedAt: 5 });
  const profile = (inventory: string[]) => ({ key: docKey.profile('p1'), body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory }, updatedAt: 5 });
  it('validateCurrentDoc rejects implausible stats while validateDoc clamps them', () => {
    expect(validateCurrentDoc(stats({ gold: 1e7, goldEarned: 5 }))).toBeNull();
    expect(validateCurrentDoc(stats({ xp: SAVE_XP_MAX + 1 }))).toBeNull();
    expect(validateCurrentDoc(stats({ gold: 10, goldEarned: 50, xp: 10 }))).not.toBeNull();
    expect((validateDoc(stats({ xp: SAVE_XP_MAX + 1 }) as never)!.body as { xp: number }).xp).toBe(SAVE_XP_MAX);
  });
  it('gateLevelItems drops locked items next to a stats document and unequips them', () => {
    const [p] = gateLevelItems([profile(['crown:gold']) as never, stats({ xp: 0 }) as never]);
    expect((p!.body as { inventory: string[] }).inventory).not.toContain('crown:gold');
  });
  it('gateLevelItems leaves a profile alone without a sibling stats document', () => {
    const doc = profile(['crown:gold']) as never;
    expect(gateLevelItems([doc])[0]).toBe(doc);
  });
  it('collections drop locked items', () => {
    const c = normalizeCurrentCollection([profile(['crown:gold']), stats({ xp: 0 })]);
    expect(JSON.stringify(c)).not.toContain('crown:gold');
  });
  it('toDocs uploads without locked items', () => {
    const local = { 'bv.identities': JSON.stringify([{ ...profile(['crown:gold']).body }]), ['bv.stats.p1']: JSON.stringify({ ...newProfileStats(), xp: 0 }) };
    expect(JSON.stringify(toDocs(local, 1))).not.toContain('crown:gold');
  });
});
