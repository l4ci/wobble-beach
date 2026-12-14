import { describe, expect, it } from 'vitest';
import { CATALOGUE_VERSION, COSMETIC_SETS } from '@wobble/shared/match';
import { decide, decideSet, type PurchaseInput, type PurchaseState, type SetPurchaseInput } from '../src/shop';

const input: PurchaseInput = { profileId: 'p1', itemId: 'spiky', quoteVersion: CATALOGUE_VERSION, requestId: 'r1', at: Date.UTC(2026, 9, 28, 12) };
const state = (xp: number): PurchaseState & { prior: null } => ({ prior: null, holdsProfile: true, owned: false, balance: { gold: 5000, xp, goldEarned: 5000, rewardStreak: 0, rewardLevel: 1 } });
const setInput: SetPurchaseInput = { ...input, setId: 'knight' };

describe('server rarity purchase gates', () => {
  it.each([
    ['cap:lila', 10, 8100], ['spiky', 20, 36100], ['pirate:lila', 30, 84100],
  ] as const)('%s requires level %i including the last XP below its threshold', (itemId, level, xp) => {
    expect(decide({ ...input, itemId }, state(xp - 1))).toEqual({ kind: 'level', level });
    expect(decide({ ...input, itemId }, state(xp))).toMatchObject({ kind: 'ok' });
  });
  it('null balance means level 1; level precedes insufficient gold', () => {
    expect(decide(input, { ...state(0), balance: null })).toEqual({ kind: 'level', level: 20 });
    expect(decide(input, { ...state(36100), balance: null })).toEqual({ kind: 'level', level: 20 });
    const poor = state(36100); poor.balance!.gold = 0;
    expect(decide(input, poor)).toEqual({ kind: 'short', missing: 240 });
  });
  it('owned and prior bookings are preserved below the new gate', () => {
    expect(decide(input, { ...state(0), owned: true })).toEqual({ kind: 'owned' });
    const purchase = { ...input, price: 240, bookedAt: 1 };
    expect(decide(input, { ...state(0), prior: purchase })).toEqual({ kind: 'ok', purchase });
  });
  it('seasonal Pearl parts have no gate; season refusal still precedes gold', () => {
    expect(decide({ ...input, itemId: 'vampirecape' }, state(0))).toMatchObject({ kind: 'ok' });
    expect(decide({ ...input, itemId: 'vampirecape', at: Date.UTC(2026, 6, 1) }, state(0))).toEqual({ kind: 'out-of-season' });
    expect(decide({ ...input, itemId: 'color:Gold' }, state(0))).toMatchObject({ kind: 'ok' });
  });
  it('a set requires its rarest permanent part even when that part is already owned', () => {
    expect(decideSet(setInput, { ...state(84099), owned: ['knightarmor'] })).toEqual({ kind: 'level', level: 30 });
    expect(decideSet(setInput, { ...state(84100), owned: ['knightarmor'] })).toMatchObject({ kind: 'ok' });
    expect(decideSet(setInput, { ...state(0), owned: COSMETIC_SETS.find(s => s.id === 'knight')!.items })).toEqual({ kind: 'owned' });
  });
  it('a mixed seasonal set gates only permanent parts', () => {
    // Ski combines seasonal Starfish clothes with permanent Shell goggles.
    const mixed = { ...setInput, setId: 'ski', at: Date.UTC(2026, 11, 20, 12) };
    expect(decideSet(mixed, { ...state(8099), owned: [] })).toEqual({ kind: 'level', level: 10 });
    expect(decideSet(mixed, { ...state(8100), owned: [] })).toMatchObject({ kind: 'ok' });
    expect(decideSet({ ...mixed, at: input.at }, { ...state(0), owned: [] })).toEqual({ kind: 'out-of-season' });
    expect(decideSet({ ...mixed, setId: 'vampire', at: input.at }, { ...state(0), owned: [] })).toMatchObject({ kind: 'ok' });
  });
  it('a previously booked set repeats below the gate', () => {
    const parts = COSMETIC_SETS.find(s => s.id === 'knight')!.items;
    const purchase = { requestId: 'r1', profileId: 'p1', setId: 'knight', items: [...parts], price: 520, bookedAt: 1 };
    expect(decideSet(setInput, { ...state(0), owned: parts, prior: purchase })).toEqual({ kind: 'ok', purchase });
  });
});
