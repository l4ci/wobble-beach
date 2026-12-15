import { describe, expect, it } from 'vitest';
import {
  isAchievementClaimRequest, isQuestClaimRequest, isShopPurchaseRequest, isShopSetPurchaseRequest, type Check,
} from '@wobble/shared/protocol';

// The field rules of the four shop request bodies (#2475), checked on the guards themselves; the route tests keep one refusal each.
const cases = <T extends object>(guard: Check<T>, valid: T, good: Partial<Record<keyof T, unknown[]>>, bad: Partial<Record<keyof T, unknown[]>>) => {
  it('accepts the valid body', () => expect(guard(valid)).toBe(true));
  for (const [key, values] of Object.entries(good) as [string, unknown[]][]) {
    it.each(values.map(v => [v]))(`accepts ${key} %j`, v => expect(guard({ ...valid, [key]: v })).toBe(true));
  }
  for (const [key, values] of Object.entries(bad) as [string, unknown[]][]) {
    it.each(values.map(v => [v]))(`refuses ${key} %j`, v => expect(guard({ ...valid, [key]: v })).toBe(false));
  }
  it.each(Object.keys(valid).map(k => [k]))('refuses the body without %s', key => {
    const { [key as keyof T]: _gone, ...rest } = valid;
    expect(guard(rest)).toBe(false);
  });
  it('refuses an extra field', () => expect(guard({ ...valid, extra: 1 })).toBe(false));
  it.each([[null], [[]], ['x'], [1]])('refuses %j', v => expect(guard(v)).toBe(false));
};

const ids = { good: ['a', 'A-z_09', 'x'.repeat(64)], bad: ['', 'x'.repeat(65), 'p/1', 'a b', 1, null] };
const quoteVersion = { good: [0, 1_000_000], bad: [-1, 1_000_001, 1.5, '1', null] };

describe('isShopPurchaseRequest', () => cases(isShopPurchaseRequest,
  { profileId: 'p1', itemId: 'hut', quoteVersion: 3, requestId: 'q1' },
  { profileId: ids.good, requestId: ids.good, itemId: ['grün', 'hat:2', 'x'.repeat(48)], quoteVersion: quoteVersion.good },
  { profileId: ids.bad, requestId: ids.bad, itemId: ['a b', '_hat', 'x'.repeat(49), ''], quoteVersion: quoteVersion.bad }));

describe('isShopSetPurchaseRequest', () => cases(isShopSetPurchaseRequest,
  { profileId: 'p1', setId: 'knight', quoteVersion: 3, requestId: 'q1' },
  { profileId: ids.good, requestId: ids.good, setId: ['a', 'snow_man-2', 'x'.repeat(32)], quoteVersion: quoteVersion.good },
  { profileId: ids.bad, requestId: ids.bad, setId: ['Santa', 'x'.repeat(33), '', 'a:b'], quoteVersion: quoteVersion.bad }));

describe('isAchievementClaimRequest', () => cases(isAchievementClaimRequest,
  { profileId: 'p1', id: 'wins', tier: 2, requestId: 'q1' },
  { profileId: ids.good, requestId: ids.good, id: ['a', 'x'.repeat(32), 'win5'], tier: [1, 100] },
  { profileId: ids.bad, requestId: ids.bad, id: ['Wins', 'x'.repeat(33), '', 'a-b'], tier: [0, 101, 1.5, '2'] }));

describe('isQuestClaimRequest', () => cases(isQuestClaimRequest,
  { profileId: 'p1', questId: 'p1:daily:2026-12-14:A', requestId: 'q1' },
  { profileId: ids.good, requestId: ids.good, questId: ['p1:weekly:2026-12-14:Z'] },
  { profileId: ids.bad, requestId: ids.bad, questId: ['p1:monthly:2026-12-14:A', 'p1:daily:2026-12-14:a', 'p/1:daily:2026-12-14:A', ''] }));
