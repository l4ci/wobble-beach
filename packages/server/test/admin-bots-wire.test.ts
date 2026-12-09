import { expect, it } from 'vitest';
import { isAdminBots } from '@wobble/shared/protocol';

const day = { day: '2026-11-03', personality: 'classic', level: 0, matches: 10, playerWins: 5 };
const bots = (days: unknown[] = [day], minMatches = 10) => ({ window: 'utc-days', minMatches, days });
it('2159 accepts safe bot aggregates and rejects malformed rows without throwing', () => {
  expect(isAdminBots(bots())).toBe(true);
  expect(isAdminBots(bots([]))).toBe(true);
  for (const bad of [null, [], bots([null]), bots([false]), bots([day, day]), bots([], 0), bots([], Infinity),
    bots([{ ...day, day: '2026-02-30' }]), bots([{ ...day, day: '2026-11-3' }]), bots([{ ...day, level: 3 }]),
    bots([{ ...day, personality: 'unknown' }]), bots([{ ...day, matches: Number.MAX_SAFE_INTEGER + 1 }]),
    bots([{ ...day, matches: 0 }]), bots([{ ...day, playerWins: 11 }]), bots([{ ...day, playerWins: -1 }])]) {
    expect(isAdminBots(bad), JSON.stringify(bad)).toBe(false);
  }
});
