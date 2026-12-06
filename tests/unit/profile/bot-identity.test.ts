import { describe, expect, it } from 'vitest';
import { ITEMS, itemById, normSkinRef } from '../../../src/data/items';
import { randomName } from '../../../src/data/names';
import { createBotIdentity, type BotIdentity } from '../../../src/profile/bot-identity';
import { seededRng } from '../../../src/sim/rng';

const EXTRA_SLOTS = ['hair', 'head-top', 'eye-line', 'mouth', 'neck', 'body'];

function expectValid(identity: BotIdentity): void {
  expect(identity.name.trim().length).toBeGreaterThan(0);
  expect(identity.name.length).toBeLessThanOrEqual(18);
  expect(itemById(identity.skin.id)?.slot).toBe('headShape');
  const parts = identity.skin.parts.map(id => itemById(id));
  expect(parts.every(Boolean)).toBe(true);
  const slots = parts.map(part => part?.slot);
  expect(slots.filter(slot => slot === 'eyes')).toHaveLength(1);
  expect([3, 4]).toContain(parts.length);
  expect(new Set(slots).size).toBe(slots.length);
  expect(slots.filter(slot => slot !== 'eyes').every(slot => EXTRA_SLOTS.includes(slot!))).toBe(true);
  // hair and head shape exclude each other
  if (slots.includes('hair')) expect(identity.skin.id).toBe('bumps');
  expect(normSkinRef(identity.skin)).toEqual(identity.skin);
}

describe('createBotIdentity', () => {
  it('creates known items in distinct slots with eyes and two or three extras across many seeds', () => {
    const heads = new Set<string>(), extras = new Set<number>(), slots = new Set<string>();
    for (let seed = 0; seed < 512; seed++) {
      const identity = createBotIdentity(seededRng(seed));
      expectValid(identity);
      heads.add(identity.skin.id);
      extras.add(identity.skin.parts.length - 1);
      for (const id of identity.skin.parts) slots.add(itemById(id)!.slot);
    }
    expect(heads.size).toBe(ITEMS.filter(item => item.slot === 'headShape').length);
    expect([...extras].sort()).toEqual([2, 3]);
    expect(EXTRA_SLOTS.every(slot => slots.has(slot))).toBe(true);
  });

  it.each([0, 1 - Number.EPSILON])('handles constant edge draws %s without retry loops or invalid items', draw => {
    let draws = 0;
    const identity = createBotIdentity({ next: () => {
      expect(++draws).toBeLessThan(32);
      return draw;
    } });
    expectValid(identity);
    expect(identity.name).toBe(randomName(() => draw));
  });

  it('reproduces the whole identity from the same seed and keeps the existing raw name generator', () => {
    const identities = new Set<string>();
    for (let seed = 0; seed < 32; seed++) {
      const first = createBotIdentity(seededRng(seed));
      const nameRng = seededRng(seed);
      expect(createBotIdentity(seededRng(seed))).toEqual(first);
      expect(first.name).toBe(randomName(() => nameRng.next()));
      identities.add(JSON.stringify(first));
    }
    expect(identities.size).toBeGreaterThan(1);
  });

  it('returns independent skin arrays without changing the catalog', () => {
    const catalog = structuredClone(ITEMS);
    const first = createBotIdentity(seededRng(42));
    const expected = structuredClone(first);
    const second = createBotIdentity(seededRng(42));
    expect(first.skin).not.toBe(second.skin);
    expect(first.skin.parts).not.toBe(second.skin.parts);
    first.skin.parts.splice(0, first.skin.parts.length, 'invalid');
    first.skin.id = 'invalid';
    expect(second).toEqual(expected);
    expect(createBotIdentity(seededRng(42))).toEqual(expected);
    expect(ITEMS).toEqual(catalog);
  });
});
