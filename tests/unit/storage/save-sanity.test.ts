import { describe, expect, it } from 'vitest';
import { decodeStats } from '../../../src/storage/stats-codec';
import { statsViolations, dropLockedItems, growthStep } from '../../../src/storage/save-sanity';
import { SAVE_COUNTER_MAX, SAVE_GOLD_MAX, SYNC_FIRST_GOLD_MAX, SYNC_FIRST_XP_MAX, SAVE_REWARD_STREAK_MAX, SAVE_XP_MAX, SYNC_GOLD_PER_DAY_MAX, SYNC_XP_PER_DAY_MAX } from '../../../src/config/save-limits';
import { newProfileStats } from '../../../src/profile/model';

const DAY = 86_400_000;

describe('stats clamping (client codec)', () => {
  it('clamps gold to goldEarned on load; absent goldEarned counts as 0', () => {
    expect(decodeStats(JSON.stringify({ gold: 9e9, goldEarned: 500 })).gold).toBe(500);
    expect(decodeStats(JSON.stringify({ gold: 150_000, goldEarned: 40 })).gold).toBe(40);
    expect(decodeStats(JSON.stringify({ gold: 4000 })).gold).toBe(0);
    expect(decodeStats(JSON.stringify({ gold: 300, goldEarned: 900 })).gold).toBe(300);
  });
  it('bounds gold and goldEarned absolutely', () => {
    const st = decodeStats(JSON.stringify({ gold: 9e30, goldEarned: 9e30 }));
    expect([st.gold, st.goldEarned]).toEqual([SAVE_GOLD_MAX, SAVE_GOLD_MAX]);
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
    expect(statsViolations({ ...newProfileStats(), gold: 150_000, goldEarned: 5 })).toEqual(['gold']);
    expect(statsViolations({ ...newProfileStats(), gold: 1 })).toEqual(['gold']); // goldEarned absent = 0
    expect(statsViolations({ ...newProfileStats(), gold: 5, goldEarned: 5 })).toEqual([]);
    expect(statsViolations({ ...newProfileStats(), xp: SAVE_XP_MAX + 1 })).toEqual(['xp']);
    expect(statsViolations({ ...newProfileStats(), games: SAVE_COUNTER_MAX + 1 })).toEqual(['games']);
    expect(statsViolations({ ...newProfileStats(), rewardStreak: SAVE_REWARD_STREAK_MAX + 1 })).toEqual(['rewardStreak']);
  });
});

describe('dropLockedItems', () => {
  it.each([[10, 'cap:gold'], [15, 'wizard:gold'], [20, 'crown:gold']] as const)('2324 retains an old level-%i hat and still rejects it below its original level', (level, id) => {
    expect(dropLockedItems([id], 100 * (level - 1) ** 2)).toEqual([id]);
    expect(dropLockedItems([id], 100 * (level - 1) ** 2 - 1)).toEqual([]);
  });

  it('drops level items above the level derived from xp and keeps the rest', () => {
    expect(dropLockedItems(['headband:gold', 'crown:gold', 'cap:red'], 1600)).toEqual(['headband:gold', 'cap:red']); // level 5 starts at 1600 xp
    expect(dropLockedItems(['headband:gold'], 1599)).toEqual([]);
  });
});

describe('growthStep', () => {
  const st = (o: object) => ({ ...newProfileStats(), ...o });
  const base = { at: 0, gold: 100, xp: 100, earned: 100 };
  it('applies absolute ceilings without a baseline and starts one', () => {
    expect(growthStep(null, st({ gold: SYNC_FIRST_GOLD_MAX, xp: SYNC_FIRST_XP_MAX, goldEarned: 7 }), 5)).toEqual({ at: 5, gold: SYNC_FIRST_GOLD_MAX, xp: SYNC_FIRST_XP_MAX, earned: 7 });
    expect(growthStep(null, st({ gold: SYNC_FIRST_GOLD_MAX + 1 }), 5)).toBeNull();
    expect(growthStep(null, st({ xp: SYNC_FIRST_XP_MAX + 1 }), 5)).toBeNull();
  });
  it('allows the daily limit from the baseline (at least one day) and scales with elapsed days', () => {
    expect(growthStep(base, st({ gold: 100 + SYNC_GOLD_PER_DAY_MAX, goldEarned: 100 + SYNC_GOLD_PER_DAY_MAX, xp: 100 + SYNC_XP_PER_DAY_MAX }), 1000)).not.toBeNull();
    expect(growthStep(base, st({ xp: 100 + 3 * SYNC_XP_PER_DAY_MAX }), 3 * DAY)).not.toBeNull();
    expect(growthStep(base, st({ xp: 101 + SYNC_XP_PER_DAY_MAX }), 1000)).toBeNull();
  });
  it('lets gold rise only as far as goldEarned rose', () => {
    expect(growthStep(base, st({ gold: 600, goldEarned: 100 }), DAY)).toBeNull();
    expect(growthStep(base, st({ gold: 600, goldEarned: 600 }), DAY)).not.toBeNull();
    expect(growthStep({ ...base, gold: 150_000 }, st({ gold: 149_000, goldEarned: 100 }), DAY)).not.toBeNull();
  });
  it('keeps the baseline fixed inside a day, so many small pushes cannot exceed the daily limit', () => {
    let b: ReturnType<typeof growthStep> = base, xp = 100, accepted = 0;
    for (let i = 1; i <= 100; i++) {
      xp += 5_000;
      const next = growthStep(b, st({ xp, gold: 100, goldEarned: 100 }), i * 60_000); // one push a minute
      if (next) { b = next; accepted++; } else xp -= 5_000;
    }
    expect(xp - 100).toBeLessThanOrEqual(SYNC_XP_PER_DAY_MAX);
    expect(accepted).toBe(10);
  });
  it('moves the baseline once a day has passed and ratchets it down on drops', () => {
    expect(growthStep(base, st({ xp: 5000, gold: 100, goldEarned: 100 }), DAY)).toMatchObject({ at: DAY, xp: 5000 });
    expect(growthStep(base, st({ xp: 50, gold: 10, goldEarned: 100 }), 1000)).toEqual({ at: 0, gold: 10, xp: 50, earned: 100 });
  });
});

import { gateLevelItems, toDocs, validateCurrentDoc, validateDoc } from '../../../src/storage/sync-docs';
import { normalizeCurrentCollection } from '../../../src/storage/account-protocol';
import { docKey } from '../../../src/storage/doc-keys';

describe('wire boundary', () => {
  const stats = (o: object) => ({ key: docKey.stats('p1'), body: { ...newProfileStats(), ...o }, updatedAt: 5 });
  const profile = (inventory: string[]) => ({ key: docKey.profile('p1'), body: { id: 'p1', name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory }, updatedAt: 5 });
  it('validateCurrentDoc rejects implausible stats while validateDoc clamps them', () => {
    expect(validateCurrentDoc(stats({ gold: SAVE_GOLD_MAX + 1 }))).toBeNull();
    expect(validateCurrentDoc(stats({ xp: SAVE_XP_MAX + 1 }))).toBeNull();
    expect(validateCurrentDoc(stats({ gold: 10, goldEarned: 50, xp: 10 }))).not.toBeNull();
    expect((validateDoc(stats({ xp: SAVE_XP_MAX + 1 }) as never)!.body as { xp: number }).xp).toBe(SAVE_XP_MAX);
  });
  it('1406 the server path keeps claimed achievement tiers and normalises damaged ones', () => {
    const ok = validateCurrentDoc(stats({ gold: 70, goldEarned: 70, achClaims: { games: 2, sun: 1 } }));
    expect((ok!.body as { achClaims?: Record<string, number> }).achClaims).toEqual({ games: 2, sun: 1 });
    const damaged = validateCurrentDoc(stats({ achClaims: { games: -3, wins: 'x' } }));
    expect(damaged).not.toBeNull();
    expect((damaged!.body as { achClaims?: unknown }).achClaims).toBeUndefined();
  });
  it('gateLevelItems drops locked items next to a stats document and unequips them', () => {
    const [p] = gateLevelItems([profile(['crown:gold']) as never, stats({ xp: 0 }) as never]);
    expect((p!.body as { inventory: string[] }).inventory).not.toContain('crown:gold');
  });
  it('gateLevelItems leaves a profile alone without a sibling stats document', () => {
    const doc = profile(['crown:gold']) as never;
    expect(gateLevelItems([doc])[0]).toBe(doc);
  });
  it('gateLevelItems takes the XP of an absent stats document from knownXp', () => {
    const [p] = gateLevelItems([profile(['crown:gold']) as never], new Map([['p1', 0]]));
    expect((p!.body as { inventory: string[] }).inventory).not.toContain('crown:gold');
  });
  it.each([[10, 'cap:gold'], [15, 'wizard:gold'], [20, 'crown:gold']] as const)('2324 normalizing a level-%i collection preserves the old hat and its equipment', (level, id) => {
    const p = profile([id]); p.body.skin = { id: 'bumps', parts: [id] };
    const collection = normalizeCurrentCollection([p, stats({ xp: 100 * (level - 1) ** 2 })])!;
    const saved = collection.find(d => d.key === docKey.profile('p1'))!.body as { inventory: string[]; skin: { parts: string[] } };
    expect(saved.inventory).toContain(id);
    expect(saved.skin.parts).toEqual([id]);
  });
  it('collections drop locked items', () => {
    const c = normalizeCurrentCollection([profile(['crown:gold']), stats({ xp: 0 })]);
    expect(JSON.stringify(c)).not.toContain('crown:gold');
  });
  it('toDocs uploads without locked items', () => {
    const local = { 'bv.identities': JSON.stringify([{ ...profile(['crown:gold']).body }]), ['bv.stats.p1']: JSON.stringify({ ...newProfileStats(), xp: 0 }) };
    const p = toDocs(local, 1).find(d => d.key === docKey.profile('p1'));
    expect((p!.body as { inventory: string[] }).inventory).not.toContain('crown:gold');
    expect((p!.body as { inventory: string[] }).inventory.length).toBeGreaterThan(0);
  });
});
