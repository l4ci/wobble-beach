import { expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';

it('validates reached tiers and the separate future paid-tier ceiling', () => {
  const good = { live: true, tiers: { wins: 0, rally: 2 }, payableTiers: { wins: 4, rally: 2 } };
  const check = ROUTES.achievementRewards.res;
  expect(check(good)).toBe(true);
  for (const payableTiers of [undefined, null, [], { wins: -1 }, { wins: 1.5 }, { wins: 101 }, { wins: '4' }, { 'bad-id': 4 }, Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`id${i}`, 1]))]) {
    expect(check({ ...good, payableTiers }), JSON.stringify(payableTiers)).toBe(false);
  }
  // #2937: three more maps, absent from an older server.
  expect(check({ ...good, reported: { sun: 1 }, counts: { goldearned: 1_000_000 }, claimed: { rally: 1 } })).toBe(true);
  for (const bad of [{ reported: { sun: 101 } }, { counts: { rally: -1 } }, { counts: { rally: 1.5 } }, { counts: [] }, { claimed: null }]) expect(check({ ...good, ...bad }), JSON.stringify(bad)).toBe(false);
  expect(check({ live: false })).toBe(true);
  expect(check({ live: false, payableTiers: {} })).toBe(false);
});
